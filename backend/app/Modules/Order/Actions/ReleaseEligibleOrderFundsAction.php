<?php

namespace App\Modules\Order\Actions;

use App\Modules\Notification\Services\NotificationService;
use App\Modules\Order\Models\Order;
use App\Modules\Wallet\Services\WalletLedger;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

class ReleaseEligibleOrderFundsAction
{
    public function execute(WalletLedger $ledger, NotificationService $notifications): int
    {
        $ids = Order::query()->where('payment_status', 'paid')
            ->whereIn('payout_status', ['eligible', 'awaiting_dispute_window', 'awaiting_carrier_settlement'])
            ->whereNotNull('release_eligible_at')->where('release_eligible_at', '<=', now())
            ->orderBy('id')->limit(500)->pluck('id');
        $released = 0;

        foreach ($ids as $id) {
            $order = DB::transaction(function () use ($id, $ledger): ?Order {
                $order = Order::with(['buyer', 'seller'])->lockForUpdate()->find($id);
                if (! $order || $order->payment_status !== 'paid'
                    || in_array($order->payout_status, ['credited_to_wallet', 'refunded_to_wallet', 'refunded', 'reconciliation_required'], true)
                    || ! $order->release_eligible_at || $order->release_eligible_at->isFuture()
                    || $order->disputes()->whereIn('status', ['open', 'reconciliation_pending'])->exists()) {
                    return null;
                }
                if ($order->payment_method === 'cod' && $order->cod_remaining_collection_type !== 'direct' && ! $order->carrier_settled_at) {
                    return null;
                }
                if (! in_array($order->payout_status, ['eligible', 'awaiting_dispute_window', 'awaiting_carrier_settlement'], true)) {
                    return null;
                }

                try {
                    $ledger->releaseOrderToWallet($order);
                } catch (ConflictHttpException $exception) {
                    $order->update(['payout_status' => 'reconciliation_required']);
                    Log::warning('Automatic seller payout needs reconciliation.', [
                        'order_id' => $order->id,
                        'reason' => $exception->getMessage(),
                    ]);

                    return null;
                }

                $now = now();
                $order->update([
                    'payout_status' => 'credited_to_wallet',
                    'seller_paid_at' => $now,
                    'wallet_credited_at' => $now,
                ]);

                return $order->fresh(['buyer', 'seller']);
            }, 3);

            if (! $order) {
                continue;
            }

            $amount = $order->payment_method === 'cod' && (int) $order->cod_deposit_amount > 0
                ? (int) $order->cod_deposit_amount - (int) $order->platform_fee
                : (int) $order->product_amount - (int) $order->platform_fee;
            $message = 'Tiền bán hàng thuần '.number_format(max(0, $amount), 0, ',', '.').'đ của đơn #'.$order->id.' đã tự động được ghi có vào ví sau thời hạn bảo vệ và đối soát.';
            $notifications->send($order->seller, null, 'order_proceeds_released', 'Tiền đơn hàng đã vào ví', $message, '/me/wallet', ['order_id' => $order->id]);
            $notifications->send($order->buyer, null, 'order_proceeds_released', 'Đơn hàng đã quyết toán', 'Đơn #'.$order->id.' đã được quyết toán sau khi kết thúc thời hạn bảo vệ.', '/me/orders', ['order_id' => $order->id]);
            $released++;
        }

        return $released;
    }
}
