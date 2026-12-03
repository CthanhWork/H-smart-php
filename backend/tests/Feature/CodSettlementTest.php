<?php

namespace Tests\Feature;

use App\Modules\Admin\Http\Controllers\AdminCodController;
use App\Modules\Admin\Services\AdminAuditLogger;
use App\Modules\Notification\Services\NotificationService;
use App\Modules\Offer\Models\Offer;
use App\Modules\Order\Actions\AdvanceOrderAction;
use App\Modules\Order\Actions\CreateOrderAction;
use App\Modules\Order\Actions\ReleaseEligibleOrderFundsAction;
use App\Modules\Order\Http\Controllers\OrderController;
use App\Modules\Order\Models\Order;
use App\Modules\Product\Models\Product;
use App\Modules\User\Models\User;
use App\Modules\Wallet\Services\WalletLedger;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

class CodSettlementTest extends TestCase
{
    public function createApplication()
    {
        $app = require __DIR__.'/../../bootstrap/app.php';
        $app->make(Kernel::class)->bootstrap();

        return $app;
    }

    protected function setUp(): void
    {
        parent::setUp();
        $this->app->instance('env', 'testing');
        config([
            'database.default' => 'sqlite',
            'database.connections.sqlite.database' => ':memory:',
            'session.driver' => 'array',
            'cache.default' => 'array',
        ]);
        DB::purge('sqlite');
        $this->artisan('migrate', ['--force' => true])->assertExitCode(0);
    }

    private function codOrder(int $deposit = 50000): array
    {
        $buyer = User::create(['username' => 'cod-buyer', 'email' => 'cod-buyer@example.test', 'password_hash' => 'unused']);
        $seller = User::create(['username' => 'cod-seller', 'email' => 'cod-seller@example.test', 'password_hash' => 'unused']);
        $product = Product::create(['seller_id' => $seller->id, 'title' => 'COD product', 'price' => 200000, 'condition' => 'good', 'status' => 'reserved']);
        $order = Order::create([
            'buyer_id' => $buyer->id, 'seller_id' => $seller->id, 'product_id' => $product->id,
            'product_amount' => 200000, 'shipping_fee' => 25000, 'platform_fee' => 10000,
            'commission_rate' => 5, 'total_amount' => 225000, 'status' => Order::STATUS_SHIPPING,
            'shipping_address_snapshot' => [], 'expires_at' => now()->addMinutes(15),
            'payment_status' => $deposit > 0 ? 'paid' : 'pending', 'payment_amount' => $deposit, 'payment_provider' => 'vnpay_mock', 'payment_method' => 'cod',
            'cod_deposit_percent' => $deposit > 0 ? 25 : 0, 'cod_deposit_amount' => $deposit, 'cod_remaining_amount' => 200000 - $deposit,
            'delivery_status' => 'in_transit',
        ]);
        if ($deposit > 0) app(WalletLedger::class)->bookCodDeposit($order, 'vnpay_mock');

        return [$order, $product, $seller];
    }

    private function adminAction(int $orderId, string $action, ?string $reason = null, string $collectionType = 'carrier'): void
    {
        $admin = User::firstOrCreate(['email' => 'cod-admin@example.test'], [
            'username' => 'cod-admin', 'password_hash' => 'unused', 'role' => 'admin',
        ]);
        $request = Request::create('/api/v1/admin/orders/'.$orderId.'/cod', 'POST', array_filter([
            'action' => $action,
            'reason' => $reason,
            'evidence' => in_array($action, ['delivered', 'carrier_settled'], true) ? 'Bằng chứng kiểm thử đã đối soát' : null,
            'collection_type' => $action === 'delivered' ? $collectionType : null,
        ], fn ($value) => $value !== null));
        $request->setUserResolver(fn () => $admin);
        app(AdminCodController::class)->update(
            $request,
            $orderId,
            app(WalletLedger::class),
            app(AdminAuditLogger::class),
            app(NotificationService::class),
        );
    }

    public function test_cod_collection_settlement_and_seller_payout_are_single_use(): void
    {
        [$order, , $seller] = $this->codOrder();
        $product = Product::findOrFail($order->product_id);
        $this->adminAction($order->id, 'delivered');
        $this->assertSame(Order::STATUS_COMPLETED, $order->fresh()->status);
        $this->assertSame('paid', $order->fresh()->payment_status);
        $this->assertNotNull($order->fresh()->cod_collected_at);
        $this->assertSame('sold', $product->fresh()->status);
        try {
            $this->adminAction($order->id, 'delivered');
            $this->fail('COD collection should be rejected after it has been recorded.');
        } catch (ConflictHttpException) {
        }

        $this->adminAction($order->id, 'carrier_settled');
        Carbon::setTestNow($order->fresh()->release_eligible_at);
        $release = app(ReleaseEligibleOrderFundsAction::class);
        $this->assertSame(1, $release->execute(app(WalletLedger::class), app(NotificationService::class)));
        $this->assertNotNull($order->fresh()->carrier_settled_at);
        $this->assertNotNull($order->fresh()->seller_paid_at);
        $this->assertSame(40000, app(WalletLedger::class)->balance((int) $seller->id)['available'], 'Only the net deposit enters the wallet; the direct COD remainder is not credited.');
        $this->assertSame(0, app(WalletLedger::class)->balance((int) $seller->id)['pending_release']);
        $this->assertSame(0, $release->execute(app(WalletLedger::class), app(NotificationService::class)));
        Carbon::setTestNow();
    }

    public function test_buyer_cod_receipt_does_not_claim_cod_collection_and_admin_can_record_collection_afterward(): void
    {
        [$order, , $seller] = $this->codOrder();
        $buyer = User::findOrFail($order->buyer_id);
        $confirmed = app(AdvanceOrderAction::class)->execute($order->id, $buyer->id, 'complete');
        $this->assertSame(Order::STATUS_COMPLETED, $confirmed->status);
        $this->assertNotNull($confirmed->buyer_confirmed_at);
        $this->assertNull($confirmed->cod_collected_at);
        $this->assertSame('awaiting_carrier_settlement', $confirmed->payout_status);
        $this->assertSame(0, app(WalletLedger::class)->balance((int) $seller->id)['available']);

        $this->adminAction($order->id, 'delivered', collectionType: 'direct');
        $this->assertNotNull($order->fresh()->cod_collected_at);
        $this->assertSame('direct', $order->fresh()->cod_remaining_collection_type);
        $this->assertSame(40_000, app(WalletLedger::class)->balance((int) $seller->id)['pending_release']);
    }

    public function test_cod_receipt_endpoint_returns_success_and_records_notification(): void
    {
        [$order, , $seller] = $this->codOrder();
        $buyer = User::findOrFail($order->buyer_id);
        $request = Request::create('/api/v1/orders/'.$order->id.'/complete', 'POST');
        $request->setUserResolver(fn () => $buyer);

        $response = app(OrderController::class)->complete(
            $request,
            (int) $order->id,
            app(AdvanceOrderAction::class),
            app(NotificationService::class),
        );

        $this->assertSame(200, $response->getStatusCode());
        $this->assertSame(Order::STATUS_COMPLETED, $order->fresh()->status);
        $this->assertNotNull($order->fresh()->buyer_confirmed_at);
        $this->assertNull($order->fresh()->cod_collected_at);
        $this->assertSame(1, DB::table('notifications')->where('recipient_id', $seller->id)->where('type', 'order_completed')->count());
    }

    public function test_buyer_confirmation_does_not_make_carrier_cod_eligible_before_48_hours(): void
    {
        [$order, , $seller] = $this->codOrder();
        $buyer = User::findOrFail($order->buyer_id);
        app(AdvanceOrderAction::class)->execute($order->id, $buyer->id, 'complete');
        $this->adminAction($order->id, 'delivered', collectionType: 'carrier');
        $this->adminAction($order->id, 'carrier_settled');

        $this->assertSame('awaiting_dispute_window', $order->fresh()->payout_status);
        Carbon::setTestNow($order->fresh()->release_eligible_at->copy()->subSecond());
        $this->assertSame(0, app(ReleaseEligibleOrderFundsAction::class)->execute(app(WalletLedger::class), app(NotificationService::class)));
        $this->assertSame(0, app(WalletLedger::class)->balance((int) $seller->id)['available']);
        $this->assertNull($order->fresh()->seller_paid_at);

        Carbon::setTestNow($order->fresh()->release_eligible_at);
        $this->assertSame(1, app(ReleaseEligibleOrderFundsAction::class)->execute(app(WalletLedger::class), app(NotificationService::class)));
        $this->assertSame(40_000, app(WalletLedger::class)->balance((int) $seller->id)['available']);

        Carbon::setTestNow();
    }

    public function test_overdue_cod_without_carrier_settlement_stays_on_hold_without_error(): void
    {
        [$order, , $seller] = $this->codOrder();
        $order->update([
            'status' => Order::STATUS_COMPLETED,
            'release_eligible_at' => now()->subMinute(),
            'payout_status' => 'awaiting_carrier_settlement',
            'cod_remaining_collection_type' => 'carrier',
        ]);

        $this->assertSame(0, app(\App\Modules\Order\Actions\ReleaseEligibleOrderFundsAction::class)->execute(
            app(WalletLedger::class), app(NotificationService::class),
        ));
        $this->assertSame('awaiting_carrier_settlement', $order->fresh()->payout_status);
        $this->assertNull($order->fresh()->wallet_credited_at);
        $this->assertSame(0, app(WalletLedger::class)->balance((int) $seller->id)['available']);
    }

    public function test_direct_cod_without_deposit_does_not_create_a_fake_wallet_payout(): void
    {
        [$order, , $seller] = $this->codOrder(deposit: 0);
        $this->adminAction($order->id, 'delivered', collectionType: 'direct');
        Carbon::setTestNow($order->fresh()->release_eligible_at);

        $this->assertSame('not_applicable', $order->fresh()->payout_status);
        $this->assertSame(0, app(ReleaseEligibleOrderFundsAction::class)->execute(app(WalletLedger::class), app(NotificationService::class)));
        $this->assertSame(0, app(WalletLedger::class)->balance((int) $seller->id)['available']);
        $this->assertSame(0, DB::table('wallet_transactions')->where('reference', 'ORDER_RELEASE_'.$order->id)->count());
        Carbon::setTestNow();
    }

    public function test_order_creation_snapshots_commission_and_shipping_for_cod(): void
    {
        config(['services.marketplace.commission_rate' => 5, 'services.marketplace.shipping_fee' => 25000]);
        $buyer = User::create(['username' => 'quote-buyer', 'email' => 'quote-buyer@example.test', 'password_hash' => 'unused']);
        $seller = User::create(['username' => 'quote-seller', 'email' => 'quote-seller@example.test', 'password_hash' => 'unused']);
        $product = Product::create(['seller_id' => $seller->id, 'title' => 'Quoted product', 'price' => 250000, 'condition' => 'good', 'status' => 'active']);
        $offer = Offer::create([
            'product_id' => $product->id, 'buyer_id' => $buyer->id, 'seller_id' => $seller->id,
            'offer_price' => 200000, 'status' => Offer::STATUS_ACCEPTED, 'expires_at' => now()->addHour(),
        ]);

        $order = app(CreateOrderAction::class)->execute($buyer->id, $offer->id, [
            'recipient_name' => 'COD Buyer', 'phone' => '0900000000', 'address' => 'Test address',
        ], 'cod');

        $this->assertSame(11250, $order->platform_fee);
        $this->assertSame(5, $order->commission_rate);
        $this->assertSame(25000, $order->shipping_fee);
        $this->assertSame(225000, $order->total_amount);
        $this->assertSame('cod', $order->payment_provider);
        $this->assertSame(50000, $order->cod_deposit_amount);
        $this->assertSame(150000, $order->cod_remaining_amount);
        $this->assertSame('awaiting_shipment', $order->delivery_status);
        $order->update(['status' => Order::STATUS_PAID, 'payment_status' => 'paid']); // simulate a verified deposit callback
        $confirmed = app(AdvanceOrderAction::class)->execute($order->id, $seller->id, 'confirm');
        $this->assertSame(Order::STATUS_PROCESSING, $confirmed->status);
        $shipped = app(AdvanceOrderAction::class)->execute($order->id, $seller->id, 'ship', [
            'shipping_carrier' => 'Demo carrier', 'tracking_number' => 'COD-001',
        ]);
        $this->assertSame(Order::STATUS_SHIPPING, $shipped->status);
        $this->assertSame('in_transit', $shipped->delivery_status);
    }

    public function test_failed_delivery_can_retry_or_return_and_requires_seller_confirmation_to_release_product(): void
    {
        [$order, $product, $seller] = $this->codOrder();
        $this->adminAction($order->id, 'delivery_failed', 'Không liên hệ được người nhận');
        $this->adminAction($order->id, 'retry_delivery');
        $this->assertSame('in_transit', $order->fresh()->delivery_status);

        $this->adminAction($order->id, 'delivery_failed', 'Người nhận từ chối nhận');
        $this->adminAction($order->id, 'returned');
        $this->assertSame('reserved', $product->fresh()->status);
        app(AdvanceOrderAction::class)->execute($order->id, $seller->id, 'return_received');
        $this->assertSame(Order::STATUS_CANCELLED, $order->fresh()->status);
        $this->assertSame('active', $product->fresh()->status);
    }
}
