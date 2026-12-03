<?php

namespace App\Modules\Order\Http\Controllers;

use App\Modules\Notification\Services\NotificationService;
use App\Modules\Order\Http\Resources\OrderResource;
use App\Modules\Order\Models\Order;
use App\Modules\Order\Models\OrderDispute;
use App\Modules\Order\Models\OrderDisputeEvent;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;
use Throwable;

class OrderDisputeController
{
    public function acceptCodDepositWalletRefund(Request $request, int $id): JsonResponse
    {
        $request->validate(['accept' => ['required', 'accepted']]);
        $order = DB::transaction(function () use ($request, $id): Order {
            $order = Order::lockForUpdate()->findOrFail($id);
            abort_unless($order->buyer_id === (int) $request->user()->id, 404);
            if ($order->payment_method !== 'cod' || $order->status !== Order::STATUS_CANCELLED || $order->delivery_status !== 'returned_to_seller' || $order->payment_status !== 'paid' || $order->cod_deposit_refunded_at) {
                throw new ConflictHttpException('Đơn chưa đủ điều kiện chọn hoàn cọc vào số dư.');
            }
            $order->update(['cod_deposit_wallet_consent_at' => now()]);

            return $order;
        }, 3);

        return response()->json(['status' => 'success', 'message' => 'Đã lưu xác nhận nhận hoàn cọc vào Ví của tôi. Quản trị viên vẫn cần xác minh và xử lý.', 'data' => new OrderResource($order)]);
    }

    public function store(Request $request, int $id, NotificationService $notifications): JsonResponse
    {
        $data = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:100'],
            'details' => ['required', 'string', 'min:10', 'max:5000'],
            'evidence_notes' => ['sometimes', 'array', 'max:5'],
            'evidence_notes.*' => ['string', 'min:3', 'max:1000'],
            'evidence_media' => ['sometimes', 'array', 'max:5'],
            'evidence_media.*' => ['file', 'mimes:jpg,jpeg,png,webp,mp4,webm,mov', 'max:10240'],
            'accept_wallet_refund' => ['sometimes', 'boolean'],
        ]);
        $storedMedia = [];
        try {
            [$dispute, $order] = DB::transaction(function () use ($request, $id, $data, &$storedMedia): array {
                $storedMedia = [];
                $order = Order::with(['buyer', 'seller'])->lockForUpdate()->findOrFail($id);
                abort_unless($order->buyer_id === (int) $request->user()->id, 404);
                if (! in_array($order->status, [Order::STATUS_SHIPPING, Order::STATUS_COMPLETED], true)
                    || $order->payment_status !== 'paid'
                    || $order->payout_status === 'credited_to_wallet'
                    || $order->seller_paid_at !== null
                    || ($order->release_eligible_at && ! $order->release_eligible_at->isFuture())
                    || $order->payout_status === 'eligible') {
                    throw new ConflictHttpException('Đơn chưa đủ điều kiện mở khiếu nại hoặc tiền đã được giải ngân.');
                }
                if ($order->disputes()->exists()) {
                    throw new ConflictHttpException('Mỗi đơn hàng chỉ được gửi khiếu nại một lần.');
                }

                foreach ($request->file('evidence_media', []) as $file) {
                    $path = $file->store('order-disputes/'.$order->id, 'local');
                    if (! $path) {
                        throw new \RuntimeException('Không thể lưu tệp bằng chứng.');
                    }
                    $storedMedia[] = [
                        'path' => $path,
                        'name' => str_replace(["\r", "\n"], '', basename($file->getClientOriginalName())),
                        'mime_type' => (string) $file->getMimeType(),
                        'size' => (int) $file->getSize(),
                    ];
                }

                $dispute = OrderDispute::create([
                    'order_id' => $order->id, 'opened_by' => $request->user()->id, 'status' => 'open',
                    'reason' => trim($data['reason']), 'details' => trim($data['details']),
                    'evidence_notes' => array_values($data['evidence_notes'] ?? []),
                    'evidence_media' => $storedMedia,
                    'buyer_wallet_refund_consent_at' => ($data['accept_wallet_refund'] ?? false) ? now() : null,
                ]);
                OrderDisputeEvent::create(['dispute_id' => $dispute->id, 'actor_id' => $request->user()->id, 'action' => 'opened', 'note' => $dispute->details]);
                if ($dispute->buyer_wallet_refund_consent_at) {
                    OrderDisputeEvent::create([
                        'dispute_id' => $dispute->id, 'actor_id' => $request->user()->id,
                        'action' => 'buyer_consented_wallet_refund',
                        'note' => 'Người mua đồng ý nhận khoản hoàn vào số dư H-Smart nếu phương án này được chấp thuận.',
                    ]);
                }
                $order->update(['payout_status' => 'held']);

                return [$dispute, $order];
            }, 3);
        } catch (Throwable $exception) {
            Storage::disk('local')->delete(array_column($storedMedia, 'path'));
            throw $exception;
        }
        $notifications->send($order->seller, $request->user(), 'order_dispute_opened', 'Có khiếu nại về đơn hàng', 'Người mua đã mở khiếu nại cho đơn #'.$order->id.'. Số tiền liên quan đang tạm giữ.', '/me/orders', ['order_id' => $order->id, 'dispute_id' => $dispute->id]);
        $notifications->send($order->buyer, null, 'order_dispute_received', 'Khiếu nại đã được ghi nhận', 'Khiếu nại cho đơn #'.$order->id.' đang chờ quản trị viên xử lý.', '/me/orders', ['order_id' => $order->id, 'dispute_id' => $dispute->id]);

        $message = $dispute->buyer_wallet_refund_consent_at
            ? 'Đã mở khiếu nại và lưu lựa chọn nhận hoàn vào ví nếu được chấp thuận; khoản tiền được tạm giữ.'
            : 'Đã mở khiếu nại; khoản tiền chờ giải ngân được tạm giữ.';

        return response()->json(['status' => 'success', 'message' => $message, 'data' => $this->resource($dispute)], 201);
    }

    public function acceptWalletRefund(Request $request, int $id): JsonResponse
    {
        $request->validate(['accept' => ['required', 'accepted']]);
        $dispute = DB::transaction(function () use ($request, $id): OrderDispute {
            $order = Order::lockForUpdate()->findOrFail($id);
            abort_unless($order->buyer_id === (int) $request->user()->id, 404);
            $dispute = $order->disputes()->whereIn('status', ['open', 'reconciliation_pending'])->lockForUpdate()->firstOrFail();
            if ($order->payout_status === 'credited_to_wallet') {
                throw new ConflictHttpException('Đơn đã giải ngân, không thể đổi phương án hoàn tiền.');
            }
            if (! $dispute->buyer_wallet_refund_consent_at) {
                $dispute->update(['buyer_wallet_refund_consent_at' => now()]);
                OrderDisputeEvent::create([
                    'dispute_id' => $dispute->id, 'actor_id' => $request->user()->id,
                    'action' => 'buyer_consented_wallet_refund',
                    'note' => 'Người mua đồng ý nhận khoản hoàn về số dư H-Smart nếu quản trị viên chọn phương án này.',
                ]);
            }

            return $dispute;
        }, 3);

        return response()->json(['status' => 'success', 'message' => 'Đã ghi nhận lựa chọn nhận hoàn tiền vào số dư H-Smart.', 'data' => $this->resource($dispute)]);
    }

    public function evidence(Request $request, int $orderId, int $disputeId, int $index)
    {
        $order = Order::findOrFail($orderId);
        abort_unless(
            $request->user()->role === 'admin'
                || in_array((int) $request->user()->id, [(int) $order->buyer_id, (int) $order->seller_id], true),
            404,
        );
        $dispute = OrderDispute::where('order_id', $order->id)->findOrFail($disputeId);
        $media = $dispute->evidence_media[$index] ?? abort(404);
        $disk = Storage::disk('local');
        abort_unless($disk->exists($media['path']), 404);

        return $disk->response($media['path'], $media['name'], [
            'Content-Type' => $media['mime_type'],
            'X-Content-Type-Options' => 'nosniff',
        ], 'inline');
    }

    public function resource(OrderDispute $dispute): array
    {
        return [
            'id' => $dispute->id, 'order_id' => $dispute->order_id, 'opened_by' => $dispute->opened_by,
            'status' => $dispute->status, 'reason' => $dispute->reason, 'details' => $dispute->details,
            'evidence_notes' => $dispute->evidence_notes, 'resolution' => $dispute->resolution,
            'evidence_media' => $this->evidenceMedia($dispute),
            'resolution_note' => $dispute->resolution_note,
            'buyer_wallet_refund_consent_at' => $dispute->buyer_wallet_refund_consent_at?->toIso8601String(),
            'created_at' => $dispute->created_at?->toIso8601String(), 'resolved_at' => $dispute->resolved_at?->toIso8601String(),
        ];
    }

    private function evidenceMedia(OrderDispute $dispute): array
    {
        return collect($dispute->evidence_media ?? [])->values()->map(fn (array $media, int $index) => [
            'name' => $media['name'], 'mime_type' => $media['mime_type'], 'size' => $media['size'],
            'url' => '/api/v1/orders/'.$dispute->order_id.'/disputes/'.$dispute->id.'/evidence/'.$index,
        ])->all();
    }
}
