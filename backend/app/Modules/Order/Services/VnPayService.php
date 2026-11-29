<?php

namespace App\Modules\Order\Services;

use App\Modules\Offer\Models\Offer;
use App\Modules\Order\Models\Order;
use App\Modules\Product\Models\Product;
use App\Modules\Wallet\Services\WalletLedger;
use DateTimeInterface;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;
use Symfony\Component\HttpKernel\Exception\ServiceUnavailableHttpException;

class VnPayService
{
    public function mockEnabled(): bool
    {
        return config('services.vnpay.mode') === 'mock' && app()->environment('testing');
    }

    public function isSandboxGateway(): bool
    {
        $paymentUrl = (string) config('services.vnpay.payment_url');

        return config('services.vnpay.mode') === 'gateway'
            && strtolower((string) parse_url($paymentUrl, PHP_URL_SCHEME)) === 'https'
            && strtolower((string) parse_url($paymentUrl, PHP_URL_HOST)) === 'sandbox.vnpayment.vn';
    }

    public function createPaymentUrl(Order $order, Request $request): string
    {
        $mock = $this->mockEnabled();
        if (config('services.vnpay.mode') === 'mock' && ! $mock) {
            throw new ServiceUnavailableHttpException(null, 'Thanh toán VNPay chưa được cấu hình hợp lệ.');
        }
        $tmnCode = config('services.vnpay.tmn_code');
        $hashSecret = config('services.vnpay.hash_secret');
        if (! $mock && (! $tmnCode || ! $hashSecret)) {
            throw new ServiceUnavailableHttpException(null, 'Thanh toán VNPay chưa được cấu hình. Vui lòng liên hệ quản trị viên.');
        }

        $order = DB::transaction(function () use ($order, $request, $mock): Order {
            $locked = Order::lockForUpdate()->findOrFail($order->id);
            abort_unless($locked->buyer_id === $request->user()->id, 404);
            if ($locked->status !== Order::STATUS_PENDING_PAYMENT || ! in_array($locked->payment_status, ['pending', 'failed'], true)) {
                throw new ConflictHttpException('Đơn hàng không còn chờ thanh toán.');
            }
            if ($locked->expires_at->isPast()) {
                throw new ConflictHttpException('Đơn hàng đã hết thời gian giữ chỗ.');
            }

            $provider = $mock ? 'vnpay_mock' : 'vnpay';
            if ($locked->payment_txn_ref !== null && $locked->payment_status === 'pending' && $locked->payment_provider !== $provider) {
                throw new ConflictHttpException('Đơn đã có yêu cầu thanh toán đang chờ xác minh qua nhà cung cấp khác. Hãy chờ kết quả hoặc để yêu cầu hết hạn trước khi thử lại.');
            }
            if ($locked->payment_txn_ref === null || $locked->payment_status === 'failed' || $locked->payment_provider !== $provider) {
                $locked->payment_txn_ref = 'HS'.$locked->id.Str::upper(Str::random(20));
                $locked->payment_transaction_no = null;
            }
            $locked->payment_provider = $provider;
            $locked->payment_amount = $locked->payment_method === 'cod' ? (int) $locked->cod_deposit_amount : (int) $locked->total_amount;
            $locked->payment_status = 'pending';
            $locked->payment_response_code = null;
            $locked->save();

            return $locked->refresh();
        });

        if ($mock) {
            $path = URL::temporarySignedRoute('payments.vnpay.mock', $order->expires_at, ['txnRef' => $order->payment_txn_ref], absolute: false);

            return rtrim(config('app.url'), '/').$path;
        }

        $returnUrl = config('services.vnpay.return_url') ?: rtrim(config('app.url'), '/').'/api/v1/payments/vnpay/return';

        return $this->createGatewayUrl((int) $order->payment_amount, (string) $order->payment_txn_ref,
            'Thanh toan don hang '.$order->id, $order->expires_at, $request, $returnUrl);
    }

    public function createGatewayUrl(int $amount, string $txnRef, string $orderInfo, DateTimeInterface $expiresAt, Request $request, string $returnUrl): string
    {
        $tmnCode = config('services.vnpay.tmn_code');
        $hashSecret = config('services.vnpay.hash_secret');
        if (! $this->isSandboxGateway() || ! $tmnCode || ! $hashSecret) {
            throw new ServiceUnavailableHttpException(null, 'Thanh toán VNPay Sandbox chưa được cấu hình đầy đủ.');
        }
        $createdAt = now()->timezone('Asia/Ho_Chi_Minh');
        $expiresAt = Carbon::instance($expiresAt)->timezone('Asia/Ho_Chi_Minh');
        $ipAddress = $request->ip() ?: '127.0.0.1';
        if (str_contains($ipAddress, ',')) {
            $ipAddress = trim(explode(',', $ipAddress)[0]);
        }

        $params = [
            'vnp_Version' => '2.1.0',
            'vnp_Command' => 'pay',
            'vnp_TmnCode' => $tmnCode,
            'vnp_Amount' => (string) ($amount * 100),
            'vnp_CurrCode' => 'VND',
            'vnp_TxnRef' => $txnRef,
            'vnp_OrderInfo' => $orderInfo,
            'vnp_OrderType' => 'other',
            'vnp_Locale' => 'vn',
            'vnp_ReturnUrl' => $returnUrl,
            'vnp_IpAddr' => $ipAddress,
            'vnp_CreateDate' => $createdAt->format('YmdHis'),
            'vnp_ExpireDate' => $expiresAt->format('YmdHis'),
        ];
        ksort($params);
        $signData = $this->canonicalSignData($params);
        $params['vnp_SecureHash'] = hash_hmac('sha512', $signData, $hashSecret);

        return rtrim(config('services.vnpay.payment_url'), '?').'?'.http_build_query($params, '', '&', PHP_QUERY_RFC1738);
    }

    public function verify(array $query): bool
    {
        $hashSecret = config('services.vnpay.hash_secret');
        $secureHash = (string) ($query['vnp_SecureHash'] ?? '');
        if (! $hashSecret || $secureHash === '') {
            return false;
        }

        $params = array_filter($query, fn ($key) => str_starts_with((string) $key, 'vnp_') && ! in_array($key, ['vnp_SecureHash', 'vnp_SecureHashType'], true), ARRAY_FILTER_USE_KEY);
        ksort($params);
        $expectedHash = hash_hmac('sha512', $this->canonicalSignData($params), $hashSecret);

        // Hexadecimal digests are case-insensitive. Keep the full HMAC check,
        // but accept either valid hex casing used by gateway integrations.
        if (! preg_match('/\A[0-9a-f]{128}\z/i', $secureHash)) {
            return false;
        }

        return hash_equals(strtolower($expectedHash), strtolower($secureHash));
    }

    /** VNPAY v2.1.0 signs URL-encoded keys and values, matching the gateway query string. */
    private function canonicalSignData(array $params): string
    {
        ksort($params);

        return collect($params)
            ->filter(fn ($value) => is_scalar($value) && (string) $value !== '')
            ->map(fn ($value, $key) => urlencode((string) $key).'='.urlencode((string) $value))
            ->implode('&');
    }

    /** @return 'success'|'newly_paid'|'failed'|'invalid' */
    public function processIpn(array $query): string
    {
        if (! $this->isSandboxGateway()) {
            return 'invalid';
        }

        if (str_starts_with((string) ($query['vnp_TxnRef'] ?? ''), 'HWS')) {
            return 'invalid';
        }

        if (! $this->verify($query)) {
            return 'invalid';
        }

        if (($query['vnp_TmnCode'] ?? null) !== config('services.vnpay.tmn_code')) {
            return 'invalid';
        }

        return $this->processVerifiedPayment($query, 'vnpay');
    }

    public function processMock(Order $order, string $outcome): string
    {
        abort_unless($this->mockEnabled(), 404);
        abort_unless(in_array($outcome, ['success', 'failed', 'cancel'], true), 422);

        return $this->processVerifiedPayment([
            'vnp_TxnRef' => $order->payment_txn_ref,
            'vnp_Amount' => $order->payment_amount * 100,
            'vnp_ResponseCode' => match ($outcome) {
                'success' => '00', 'cancel' => '24', default => '99'
            },
            'vnp_TransactionStatus' => $outcome === 'success' ? '00' : '02',
            'vnp_TransactionNo' => 'MOCK-'.$order->payment_txn_ref,
            'vnp_BankCode' => 'MOCK',
        ], 'vnpay_mock');
    }

    private function processVerifiedPayment(array $query, string $provider): string
    {
        return DB::transaction(function () use ($query, $provider): string {
            $order = Order::where('payment_txn_ref', (string) ($query['vnp_TxnRef'] ?? ''))->lockForUpdate()->first();
            if (! $order || $order->payment_provider !== $provider) {
                return 'invalid';
            }

            $amount = filter_var($query['vnp_Amount'] ?? null, FILTER_VALIDATE_INT);
            $expectedAmount = $order->payment_method === 'cod' ? (int) $order->cod_deposit_amount : (int) $order->total_amount;
            if ($amount === false || $amount !== $expectedAmount * 100 || (int) $order->payment_amount !== $expectedAmount) {
                return 'invalid';
            }

            $successful = ($query['vnp_ResponseCode'] ?? null) === '00'
                && ($query['vnp_TransactionStatus'] ?? null) === '00';

            if ($order->payment_status === 'paid') {
                return $successful ? 'success' : 'failed';
            }

            if (! $successful) {
                if ($order->status === Order::STATUS_PENDING_PAYMENT && $order->payment_status === 'pending' && $order->expires_at->isFuture()) {
                    $order->update([
                        'payment_status' => 'failed',
                        'payment_response_code' => (string) ($query['vnp_ResponseCode'] ?? '99'),
                        'payment_bank_code' => $query['vnp_BankCode'] ?? null,
                    ]);
                }

                return 'failed';
            }

            if ($order->status !== Order::STATUS_PENDING_PAYMENT || $order->expires_at->isPast() || $order->payment_status !== 'pending') {
                return 'invalid';
            }

            $product = Product::lockForUpdate()->find($order->product_id);
            if (! $product || $product->status !== Product::STATUS_RESERVED) {
                return 'invalid';
            }

            $paidAt = now();
            $order->update([
                'status' => Order::STATUS_PAID,
                'paid_at' => $paidAt,
                'payment_status' => 'paid',
                'payment_paid_at' => $paidAt,
                'payment_transaction_no' => ($query['vnp_TransactionNo'] ?? '') !== '' ? (string) $query['vnp_TransactionNo'] : null,
                'payment_response_code' => (string) ($query['vnp_ResponseCode'] ?? '00'),
                'payment_bank_code' => $query['vnp_BankCode'] ?? null,
                'payout_status' => 'awaiting_delivery',
            ]);
            if ($order->payment_method === 'cod') {
                app(WalletLedger::class)->bookCodDeposit($order, $provider);
            } else {
                app(WalletLedger::class)->bookOrderEscrow($order, $provider);
                $product->update(['status' => Product::STATUS_SOLD]);
            }
            if ($order->offer_id) {
                Offer::where('product_id', $product->id)
                    ->where('status', Offer::STATUS_PENDING)
                    ->update(['status' => Offer::STATUS_REJECTED]);
            }

            return 'newly_paid';
        });
    }
}
