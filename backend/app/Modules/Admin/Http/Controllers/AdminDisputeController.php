<?php

namespace App\Modules\Admin\Http\Controllers;

use App\Modules\Admin\Services\AdminAuditLogger;
use App\Modules\Notification\Services\NotificationService;
use App\Modules\Order\Models\Order;
use App\Modules\Order\Models\OrderDispute;
use App\Modules\Order\Models\OrderDisputeEvent;
use App\Modules\Wallet\Services\WalletLedger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

class AdminDisputeController
{
    public function index(Request $request): JsonResponse
    {
        $status = $request->validate(['status' => ['sometimes', 'in:open,resolved,all']])['status'] ?? 'open';
        $query = OrderDispute::query()->with(['opener:id,username,full_name,email', 'events.actor:id,username,full_name'])
            ->with('order.product.images', 'order.buyer', 'order.seller');
        if ($status === 'open') $query->whereIn('status', ['open', 'reconciliation_pending']);
        elseif ($status === 'resolved') $query->where('status', 'resolved');
        $disputes = $query->latest('id')->paginate(30);
        return response()->json(['status' => 'success', 'message' => 'Khiếu nại đơn hàng cần xử lý.', 'data' => [
            'content' => $disputes->getCollection()->map(fn (OrderDispute $dispute) => $this->resource($dispute))->values(),
            'page' => $disputes->currentPage(), 'total' => $disputes->total(), 'status_filter' => $status,
        ]]);
    }

    public function resolve(Request $request, int $id, WalletLedger $ledger, AdminAuditLogger $audit, NotificationService $notifications): JsonResponse
    {
        $data = $request->validate([
            'resolution' => ['required', 'in:release_to_seller,refund_to_buyer_wallet'],
            'note' => ['required', 'string', 'min:5', 'max:2000'],
        ]);
        [$dispute, $order] = DB::transaction(function () use ($request, $id, $data, $ledger, $audit): array {
            $disputeSnapshot = OrderDispute::findOrFail($id);
            $order = Order::lockForUpdate()->findOrFail($disputeSnapshot->order_id);
            $dispute = OrderDispute::lockForUpdate()->findOrFail($id);
            if (! in_array($dispute->status, ['open', 'reconciliation_pending'], true)) throw new ConflictHttpException('Khiếu nại này đã được xử lý.');
            if ($order->payout_status === 'credited_to_wallet' || $order->seller_paid_at !== null) throw new ConflictHttpException('Đơn đã giải ngân; không thể thay đổi quyết định xử lý tiền.');

            if ($data['resolution'] === 'release_to_seller') {
                if ($order->payment_status !== 'paid') throw new ConflictHttpException('Chưa xác nhận đã thu đủ tiền cho đơn.');
                if ($order->payment_method === 'cod' && $order->cod_remaining_collection_type !== 'direct' && ! $order->carrier_settled_at) throw new ConflictHttpException('Đơn COD chưa được đơn vị giao nhận đối soát tiền về.');
                $releaseEligibleAt = $order->release_eligible_at
                    ?? $order->delivered_at?->copy()->addHours(48)
                    ?? now()->addHours(48);
                $payoutStatus = $order->payment_method === 'cod'
                    && $order->cod_remaining_collection_type === 'direct'
                    && (int) $order->cod_deposit_amount === 0
                    ? 'not_applicable'
                    : 'awaiting_dispute_window';
                $dispute->update(['status' => 'resolved', 'resolution' => 'release_to_seller', 'resolution_note' => $data['note'], 'resolved_by' => $request->user()->id, 'resolved_at' => now()]);
                $order->update([
                    'status' => Order::STATUS_COMPLETED, 'completed_at' => $order->completed_at ?? now(),
                    'delivered_at' => $order->delivered_at ?? now(), 'release_eligible_at' => $releaseEligibleAt,
                    'payout_status' => $payoutStatus,
                ]);
            } else {
                if (! $dispute->buyer_wallet_refund_consent_at) throw new ConflictHttpException('Người mua chưa đồng ý nhận khoản hoàn vào số dư H-Smart.');
                if ($order->payment_status !== 'paid') throw new ConflictHttpException('Chưa xác nhận đã thu đủ tiền cho đơn.');
                if ($order->payment_method === 'cod' && $order->cod_remaining_collection_type !== 'direct' && ! $order->carrier_settled_at) throw new ConflictHttpException('Chưa đối soát được tiền COD; chưa thể ghi nhận hoàn tiền.');
                if ($order->payment_method === 'cod' && (int) $order->cod_deposit_amount <= 0) throw new ConflictHttpException('Đơn COD thu trực tiếp không có khoản tiền do sàn giữ để hoàn; cần đối soát thủ công.');
                $ledger->refundOrderToBuyerWallet($order, (int) $request->user()->id, $data['note']);
                $dispute->update(['status' => 'resolved', 'resolution' => 'refund_to_buyer_wallet', 'resolution_note' => $data['note'], 'resolved_by' => $request->user()->id, 'resolved_at' => now()]);
                $order->update(['payout_status' => 'refunded_to_wallet']);
            }

            OrderDisputeEvent::create([
                'dispute_id' => $dispute->id, 'actor_id' => $request->user()->id,
                'action' => $data['resolution'], 'note' => $data['note'],
                'metadata' => ['resolution' => $data['resolution']],
            ]);
            $audit->record($request->user(), 'order_dispute_'.$data['resolution'], 'order_dispute', $dispute->id,
                'Quản trị viên xử lý khiếu nại đơn hàng.', ['order_id' => $order->id, 'note' => $data['note']]);
            return [$dispute->refresh(), $order->refresh()];
        }, 3);

        $title = $data['resolution'] === 'refund_to_buyer_wallet' ? 'Đã ghi nhận hoàn tiền vào ví' : 'Khiếu nại đã được xử lý';
        $body = $data['resolution'] === 'refund_to_buyer_wallet'
            ? 'Đơn #'.$order->id.' được hoàn vào số dư H-Smart theo lựa chọn đã đồng ý của người mua.'
                : ($order->payout_status === 'not_applicable'
                    ? 'Đơn COD được thu trực tiếp ngoài H-Smart; không có khoản ký quỹ chờ ghi có vào ví.'
                    : ($order->payout_status === 'credited_to_wallet'
                ? 'Tiền của đơn #'.$order->id.' đã được ghi có vào ví người bán.'
                : 'Tiền đơn #'.$order->id.' sẽ tự vào ví người bán sau khi hết thời hạn bảo vệ và hoàn tất đối soát.'));
        $notifications->send($order->buyer, $request->user(), 'order_dispute_resolved', $title, $body, '/me/orders', ['order_id' => $order->id, 'dispute_id' => $dispute->id]);
        $notifications->send($order->seller, $request->user(), 'order_dispute_resolved', $title, $body, '/me/orders', ['order_id' => $order->id, 'dispute_id' => $dispute->id]);
        return response()->json(['status' => 'success', 'message' => $title.'. '.$body, 'data' => $this->resource($dispute)]);
    }

    private function resource(OrderDispute $dispute): array
    {
        $order = $dispute->order;
        return [
            'id' => $dispute->id, 'status' => $dispute->status, 'reason' => $dispute->reason,
            'details' => $dispute->details, 'evidence_notes' => $dispute->evidence_notes,
            'evidence_media' => collect($dispute->evidence_media ?? [])->values()->map(fn (array $media, int $index) => [
                'name' => $media['name'], 'mime_type' => $media['mime_type'], 'size' => $media['size'],
                'url' => '/api/v1/orders/'.$dispute->order_id.'/disputes/'.$dispute->id.'/evidence/'.$index,
            ])->all(),
            'resolution' => $dispute->resolution, 'resolution_note' => $dispute->resolution_note,
            'buyer_wallet_refund_consent_at' => $dispute->buyer_wallet_refund_consent_at?->toIso8601String(),
            'created_at' => $dispute->created_at?->toIso8601String(),
            'opener' => $dispute->opener ? ['id' => $dispute->opener->id, 'name' => $dispute->opener->full_name ?: $dispute->opener->username] : null,
            'events' => $dispute->events->map(fn ($event) => ['action' => $event->action, 'note' => $event->note, 'created_at' => $event->created_at?->toIso8601String()])->values(),
            'order' => $order ? [
                'id' => $order->id, 'status' => $order->status, 'payment_status' => $order->payment_status,
                'payment_provider' => $order->payment_provider, 'payout_status' => $order->payout_status,
                'payment_method' => $order->payment_method,
                'cod_remaining_collection_type' => $order->cod_remaining_collection_type,
                'cod_deposit_amount' => (int) $order->cod_deposit_amount,
                'carrier_settled_at' => $order->carrier_settled_at?->toIso8601String(),
                'product_amount' => $order->product_amount, 'shipping_fee' => $order->shipping_fee,
                'platform_fee' => $order->platform_fee, 'total_amount' => $order->total_amount,
                'buyer' => $order->buyer?->only(['id', 'username', 'full_name', 'email']),
                'seller' => $order->seller?->only(['id', 'username', 'full_name', 'email']),
                'product' => $order->product?->only(['id', 'title', 'status']),
            ] : null,
        ];
    }
}
