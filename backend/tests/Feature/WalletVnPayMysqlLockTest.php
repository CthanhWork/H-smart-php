<?php

namespace Tests\Feature;

use App\Modules\Order\Models\Order;
use App\Modules\Order\Models\OrderDispute;
use App\Modules\Product\Models\Product;
use App\Modules\User\Models\User;
use App\Modules\Wallet\Models\WalletEntry;
use App\Modules\Wallet\Models\WalletVnPayDeposit;
use App\Modules\Wallet\Models\WithdrawalRequest;
use App\Modules\Wallet\Services\WalletLedger;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\Process\Process;

class WalletVnPayMysqlLockTest extends TestCase
{
    public function createApplication()
    {
        $app = require __DIR__.'/../../bootstrap/app.php';
        $app->make(Kernel::class)->bootstrap();

        return $app;
    }

    public function test_mysql_row_lock_serializes_two_concurrent_signed_callbacks(): void
    {
        if (DB::connection()->getDriverName() !== 'mysql') {
            $this->markTestSkipped('Run with DB_CONNECTION=mysql to exercise MySQL row locks.');
        }

        config([
            'services.vnpay.mode' => 'gateway', 'services.vnpay.tmn_code' => 'MYSQLTEST',
            'services.vnpay.hash_secret' => 'mysql-lock-test-secret',
        ]);
        $suffix = Str::lower(Str::random(12));
        $user = User::create(['username' => 'vnpay_'.$suffix, 'email' => $suffix.'@example.test', 'password_hash' => 'unused']);
        $deposit = WalletVnPayDeposit::create([
            'user_id' => $user->id, 'reference' => 'HWS'.$suffix,
            'idempotency_key' => 'mysql-topup-'.$suffix, 'amount' => 100_000,
            'provider' => 'vnpay', 'mode' => 'sandbox', 'status' => 'pending', 'expires_at' => now()->addMinutes(5),
        ]);

        try {
            $query = [
                'vnp_Amount' => '10000000', 'vnp_BankCode' => 'TESTBANK', 'vnp_CurrCode' => 'VND',
                'vnp_ResponseCode' => '00', 'vnp_TmnCode' => 'MYSQLTEST', 'vnp_TransactionNo' => 'TXN-'.$suffix,
                'vnp_TransactionStatus' => '00', 'vnp_TxnRef' => $deposit->reference,
            ];
            ksort($query);
            $query['vnp_SecureHash'] = hash_hmac('sha512', collect($query)->map(fn ($value, $key) => urlencode((string) $key).'='.urlencode((string) $value))->implode('&'), 'mysql-lock-test-secret');
            $payload = base64_encode(json_encode([
                'query' => $query, 'tmn_code' => 'MYSQLTEST', 'hash_secret' => 'mysql-lock-test-secret',
                'database_default' => config('database.default'),
                'database_connection' => config('database.connections.'.config('database.default')),
            ], JSON_THROW_ON_ERROR));
            $workerPath = __DIR__.'/../Fixtures/wallet_vnpay_callback_worker.php';
            $first = new Process([PHP_BINARY, $workerPath, $payload]);
            $second = new Process([PHP_BINARY, $workerPath, $payload]);
            $first->start();
            $second->start();
            $first->wait();
            $second->wait();

            $this->assertTrue($first->isSuccessful(), $first->getErrorOutput().' '.$first->getOutput());
            $this->assertTrue($second->isSuccessful(), $second->getErrorOutput().' '.$second->getOutput());
            $this->assertEqualsCanonicalizing(['newly_paid', 'success'], [$first->getOutput(), $second->getOutput()]);
            $this->assertSame(100_000, app(WalletLedger::class)->balance((int) $user->id)['available']);
            $this->assertSame(1, DB::table('wallet_transactions')->where('reference', 'VNPAY_WALLET_'.$deposit->reference)->count());
            $this->assertSame(2, WalletEntry::query()->where('wallet_transaction_id', $deposit->fresh()->wallet_transaction_id)->count());
        } finally {
            $transactionId = $deposit->fresh()?->wallet_transaction_id;
            if ($transactionId) {
                DB::table('wallet_entries')->where('wallet_transaction_id', $transactionId)->delete();
                DB::table('wallet_transactions')->where('id', $transactionId)->delete();
            }
            $deposit->delete();
            DB::table('wallet_accounts')->where('user_id', $user->id)->delete();
            $user->delete();
        }
    }

    public function test_mysql_dispute_and_release_scheduler_race_keeps_order_held(): void
    {
        if (DB::connection()->getDriverName() !== 'mysql') {
            $this->markTestSkipped('Run with DB_CONNECTION=mysql to exercise MySQL row locks.');
        }

        $suffix = Str::lower(Str::random(12));
        $admin = User::create(['username' => 'admin_'.$suffix, 'email' => $suffix.'-admin@example.test', 'password_hash' => 'unused', 'role' => 'admin']);
        $buyer = User::create(['username' => 'buyer_'.$suffix, 'email' => $suffix.'-buyer@example.test', 'password_hash' => 'unused']);
        $seller = User::create(['username' => 'seller_'.$suffix, 'email' => $suffix.'-seller@example.test', 'password_hash' => 'unused']);
        $product = Product::create(['seller_id' => $seller->id, 'title' => 'MySQL dispute race', 'price' => 100_000, 'condition' => 'good', 'status' => 'sold']);
        $order = Order::create([
            'buyer_id' => $buyer->id, 'seller_id' => $seller->id, 'product_id' => $product->id,
            'product_amount' => 100_000, 'fee_base' => 100_000, 'platform_fee' => 2_000,
            'commission_rate' => 2, 'total_amount' => 100_000, 'status' => 'completed',
            'payment_status' => 'paid', 'payment_method' => 'vnpay', 'payment_provider' => 'vnpay_mock',
            'payment_amount' => 100_000, 'payment_paid_at' => now(), 'paid_at' => now(),
            'delivered_at' => now()->subHours(49), 'completed_at' => now(), 'release_eligible_at' => now(),
            'payout_status' => 'eligible', 'shipping_address_snapshot' => ['recipient_name' => 'B', 'phone' => '0900000000', 'address' => 'Test'],
            'expires_at' => now()->addDay(),
        ]);
        $dispute = OrderDispute::create([
            'order_id' => $order->id, 'opened_by' => $buyer->id, 'status' => 'open',
            'buyer_wallet_refund_consent_at' => now(),
            'reason' => 'Khiếu nại QA', 'details' => 'Kiểm tra khóa cạnh tranh MySQL.',
        ]);
        app(WalletLedger::class)->bookOrderEscrow($order, 'vnpay_mock');
        $payload = base64_encode(json_encode([
            'mode' => 'race', 'database_default' => config('database.default'),
            'database_connection' => config('database.connections.'.config('database.default')),
            'admin_id' => $admin->id, 'dispute_id' => $dispute->id,
        ], JSON_THROW_ON_ERROR));

        try {
            $workerPath = __DIR__.'/../Fixtures/wallet_vnpay_callback_worker.php';
            $release = new Process([PHP_BINARY, $workerPath, $payload, 'release']);
            $resolve = new Process([PHP_BINARY, $workerPath, $payload, 'resolve']);
            $release->start();
            $resolve->start();
            $release->wait();
            $resolve->wait();

            $this->assertTrue($release->isSuccessful(), $release->getErrorOutput().' '.$release->getOutput());
            $this->assertTrue($resolve->isSuccessful(), $resolve->getErrorOutput().' '.$resolve->getOutput());
            $this->assertSame('0', trim($release->getOutput()));
            $this->assertSame('resolved', trim($resolve->getOutput()));
            $this->assertSame('refunded_to_wallet', $order->fresh()->payout_status);
            $this->assertSame('resolved', $dispute->fresh()->status);
            $this->assertSame(0, app(WalletLedger::class)->balance((int) $seller->id)['available']);
            $this->assertSame(0, app(WalletLedger::class)->balance((int) $seller->id)['pending_release']);
            $this->assertSame(100_000, app(WalletLedger::class)->balance((int) $buyer->id)['available']);
            $this->assertSame(0, DB::table('wallet_transactions')->where('reference', 'ORDER_RELEASE_'.$order->id)->count());
            $this->assertSame(1, DB::table('wallet_transactions')->where('reference', 'ORDER_REFUND_WALLET_'.$order->id)->count());
        } finally {
            $transactionIds = DB::table('wallet_transactions')->where('source_type', 'order')->where('source_id', $order->id)->pluck('id');
            DB::table('wallet_entries')->whereIn('wallet_transaction_id', $transactionIds)->delete();
            DB::table('wallet_transactions')->whereIn('id', $transactionIds)->delete();
            DB::table('notifications')->whereIn('recipient_id', [$buyer->id, $seller->id])->delete();
            DB::table('admin_audit_logs')->where('subject_type', 'order_dispute')->where('subject_id', $dispute->id)->delete();
            DB::table('order_dispute_events')->where('dispute_id', $dispute->id)->delete();
            DB::table('order_status_history')->where('order_id', $order->id)->delete();
            $dispute->delete();
            $order->delete();
            $product->delete();
            DB::table('wallet_accounts')->whereIn('user_id', [$admin->id, $buyer->id, $seller->id])->delete();
            User::whereIn('id', [$admin->id, $buyer->id, $seller->id])->delete();
        }
    }

    public function test_mysql_two_admins_can_confirm_one_withdrawal_only_once(): void
    {
        if (DB::connection()->getDriverName() !== 'mysql') {
            $this->markTestSkipped('Run with DB_CONNECTION=mysql to exercise MySQL row locks.');
        }

        $suffix = Str::lower(Str::random(12));
        $adminOne = User::create(['username' => 'payout_admin_1_'.$suffix, 'email' => $suffix.'-admin1@example.test', 'password_hash' => 'unused', 'role' => 'admin']);
        $adminTwo = User::create(['username' => 'payout_admin_2_'.$suffix, 'email' => $suffix.'-admin2@example.test', 'password_hash' => 'unused', 'role' => 'admin']);
        $seller = User::create(['username' => 'payout_seller_'.$suffix, 'email' => $suffix.'-seller@example.test', 'password_hash' => 'unused']);
        $ledger = app(WalletLedger::class);
        $ledger->post($seller->id, 'mysql-withdrawal-fund-'.$suffix, 'test_credit', [
            ['user_id' => $seller->id, 'account_code' => 'available', 'amount' => 120_000],
            ['user_id' => null, 'account_code' => 'test_clearing', 'amount' => -120_000],
        ]);
        $withdrawal = WithdrawalRequest::create([
            'user_id' => $seller->id, 'amount' => 80_000,
            'bank_details_ciphertext' => Crypt::encryptString(json_encode([
                'bank_name' => 'Ngân hàng kiểm thử', 'account_holder' => 'Seller thử nghiệm', 'account_number' => '12345678901',
            ], JSON_THROW_ON_ERROR)),
            'status' => 'processing', 'reference' => 'WITHDRAW_MYSQL_'.$suffix,
            'idempotency_key' => 'mysql-withdrawal-'.$suffix,
        ]);
        $ledger->post($seller->id, 'MYSQL_WITHDRAW_HOLD_'.$suffix, 'withdrawal_hold', [
            ['user_id' => $seller->id, 'account_code' => 'available', 'amount' => -80_000],
            ['user_id' => $seller->id, 'account_code' => 'withdrawal_hold', 'amount' => 80_000],
        ], 'withdrawal_request', $withdrawal->id, ['amount' => 80_000]);
        $workerPath = __DIR__.'/../Fixtures/wallet_vnpay_callback_worker.php';

        try {
            $workers = collect([$adminOne, $adminTwo])->map(function (User $admin) use ($workerPath, $withdrawal): Process {
                $payload = base64_encode(json_encode([
                    'mode' => 'withdrawal_outcome', 'withdrawal_id' => $withdrawal->id, 'admin_id' => $admin->id,
                    'database_default' => config('database.default'),
                    'database_connection' => config('database.connections.'.config('database.default')),
                ], JSON_THROW_ON_ERROR));

                return new Process([PHP_BINARY, $workerPath, $payload]);
            });
            foreach ($workers as $worker) {
                $worker->start();
            }
            foreach ($workers as $worker) {
                $worker->wait();
            }

            foreach ($workers as $worker) {
                $this->assertTrue($worker->isSuccessful(), $worker->getErrorOutput().' '.$worker->getOutput());
            }
            $this->assertEqualsCanonicalizing(['succeeded', 'conflict'], $workers->map(fn (Process $worker) => trim($worker->getOutput()))->all());
            $this->assertSame('succeeded', $withdrawal->fresh()->status);
            $this->assertSame(40_000, $ledger->balance((int) $seller->id)['available']);
            $this->assertSame(0, $ledger->balance((int) $seller->id)['withdrawal_hold']);
            $transaction = DB::table('wallet_transactions')->where('reference', 'WITHDRAW_PAID_'.$withdrawal->id)->first();
            $this->assertNotNull($transaction);
            $this->assertSame(2, DB::table('wallet_entries')->where('wallet_transaction_id', $transaction->id)->count());
            $this->assertSame(1, DB::table('admin_audit_logs')->where('subject_type', 'withdrawal_request')->where('subject_id', $withdrawal->id)->where('action', 'withdrawal_outcome_succeeded')->count());
        } finally {
            DB::table('admin_audit_logs')->where('subject_type', 'withdrawal_request')->where('subject_id', $withdrawal->id)->delete();
            $transactionIds = DB::table('wallet_entries')->where('user_id', $seller->id)->pluck('wallet_transaction_id')->unique();
            DB::table('wallet_entries')->whereIn('wallet_transaction_id', $transactionIds)->delete();
            DB::table('wallet_transactions')->whereIn('id', $transactionIds)->delete();
            $withdrawal->delete();
            DB::table('wallet_accounts')->where('user_id', $seller->id)->delete();
            User::whereIn('id', [$adminOne->id, $adminTwo->id, $seller->id])->delete();
        }
    }
}
