<?php

namespace Tests\Feature;

use App\Modules\Order\Actions\CreateListedOrderAction;
use App\Modules\Order\Http\Controllers\OrderController;
use App\Modules\Order\Models\Order;
use App\Modules\Product\Models\Product;
use App\Modules\Product\Services\ProductSearch;
use App\Modules\User\Models\User;
use App\Modules\Wallet\Services\WalletLedger;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;
use Symfony\Component\HttpKernel\Exception\HttpException;

class ListedPriceOrderTest extends TestCase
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
        config(['database.default' => 'sqlite', 'database.connections.sqlite.database' => ':memory:', 'cache.default' => 'array']);
        DB::purge('sqlite');
        $this->artisan('migrate', ['--force' => true])->assertExitCode(0);
        config(['services.marketplace.shipping_fee' => 25000, 'services.marketplace.commission_rate' => 2]);
    }

    public function test_listed_price_checkout_snapshots_fee_and_retries_idempotently(): void
    {
        $buyer = User::create(['username' => 'buyer', 'email' => 'buyer@example.test', 'password_hash' => 'unused']);
        $seller = User::create(['username' => 'seller', 'email' => 'seller@example.test', 'password_hash' => 'unused']);
        $product = Product::create(['seller_id' => $seller->id, 'title' => 'Bàn học', 'price' => 1_000_000, 'condition' => 'good', 'status' => 'active']);

        $action = app(CreateListedOrderAction::class);
        $order = $action->execute($buyer->id, $product->id, 1_000_000, 'checkout-test-key-0001', ['recipient_name' => 'B', 'phone' => '0900000000', 'address' => 'Đường thử nghiệm'], 'vnpay');
        $retry = $action->execute($buyer->id, $product->id, 1_000_000, 'checkout-test-key-0001', ['recipient_name' => 'B', 'phone' => '0900000000', 'address' => 'Đường thử nghiệm'], 'vnpay');

        $this->assertSame($order->id, $retry->id);
        $this->assertSame('listed_price', $order->purchase_type);
        $this->assertSame(1_025_000, $order->fee_base);
        $this->assertSame(20_500, $order->platform_fee);
        $this->assertSame(2, $order->commission_rate);
        $this->assertSame('reserved', $product->refresh()->status);
        $this->assertSame(1, Order::where('idempotency_key', 'checkout-test-key-0001')->count());
    }

    public function test_buyer_can_pay_listed_order_from_available_wallet_balance(): void
    {
        $buyer = User::create(['username' => 'wallet-buyer', 'email' => 'wallet-buyer@example.test', 'password_hash' => 'unused']);
        $seller = User::create(['username' => 'wallet-seller', 'email' => 'wallet-seller@example.test', 'password_hash' => 'unused']);
        $product = Product::create(['seller_id' => $seller->id, 'title' => 'Bàn trả bằng ví', 'price' => 1_000_000, 'condition' => 'good', 'status' => 'active']);
        $ledger = app(WalletLedger::class);
        $ledger->post($buyer->id, 'TEST_WALLET_TOPUP_'.$buyer->id, 'test_wallet_topup', [
            ['user_id' => $buyer->id, 'account_code' => 'available', 'amount' => 2_000_000],
            ['user_id' => null, 'account_code' => 'test_clearing', 'amount' => -2_000_000],
        ]);

        $order = app(CreateListedOrderAction::class)->execute(
            $buyer->id, $product->id, 1_000_000, 'checkout-wallet-key-0001',
            ['recipient_name' => 'Buyer', 'phone' => '0900000000', 'address' => 'Wallet test address'], 'wallet',
        );

        $this->assertSame(Order::STATUS_PAID, $order->status);
        $this->assertSame('paid', $order->payment_status);
        $this->assertSame('wallet', $order->payment_method);
        $this->assertSame(975_000, $ledger->balance($buyer->id)['available']);
        $this->assertSame(979_500, $ledger->balance($seller->id)['pending_release']);
        $this->assertSame(Product::STATUS_SOLD, $product->fresh()->status);
    }

    public function test_pickup_checkout_snapshots_zero_delivery_fee_and_rejects_cod(): void
    {
        $buyer = User::create(['username' => 'pickup-buyer', 'email' => 'pickup-buyer@example.test', 'password_hash' => 'unused']);
        $seller = User::create(['username' => 'pickup-seller', 'email' => 'pickup-seller@example.test', 'password_hash' => 'unused']);
        $product = Product::create([
            'seller_id' => $seller->id, 'title' => 'Bàn nhận tại chỗ', 'price' => 500_000,
            'condition' => 'good', 'status' => Product::STATUS_ACTIVE, 'handover_method' => 'both',
        ]);
        $request = Request::create('/api/v1/orders/quote', 'GET', ['product_id' => $product->id, 'handover_method' => 'pickup']);
        $request->setUserResolver(fn () => $buyer);
        $quote = app(OrderController::class)->quote($request)->getData(true)['data'];

        $this->assertSame(['delivery', 'pickup'], $quote['allowed_handover_methods']);
        $this->assertSame(0, $quote['shipping_fee']);
        $address = ['recipient_name' => 'Buyer', 'phone' => '0900000000', 'address' => ''];
        $pricing = [
            'handover_method' => 'pickup',
            'shipping_fee' => $quote['shipping_fee'],
            'cod_deposit_percent' => $quote['cod_deposit_percent'],
        ];
        $action = app(CreateListedOrderAction::class);
        try {
            $action->execute($buyer->id, $product->id, 500_000, 'pickup-rejected-cod', $address, 'cod', null, $pricing);
            $this->fail('A pickup order must not use COD.');
        } catch (HttpException $exception) {
            $this->assertSame(422, $exception->getStatusCode());
        }
        $this->assertFalse(Order::where('product_id', $product->id)->exists());

        $order = $action->execute($buyer->id, $product->id, 500_000, 'pickup-valid-order', $address, 'vnpay', null, $pricing);

        $this->assertSame('pickup', $order->handover_method);
        $this->assertSame(0, $order->shipping_fee);
        $this->assertSame(500_000, $order->total_amount);
        $this->assertSame(10_000, $order->platform_fee);

        $this->expectException(ConflictHttpException::class);
        $action->execute($buyer->id, $product->id, 500_000, 'pickup-valid-order', $address, 'vnpay', null, [
            ...$pricing, 'handover_method' => 'delivery',
        ]);
    }

    public function test_wallet_checkout_rejects_insufficient_balance_without_creating_order(): void
    {
        $buyer = User::create(['username' => 'low-wallet-buyer', 'email' => 'low-wallet-buyer@example.test', 'password_hash' => 'unused']);
        $seller = User::create(['username' => 'low-wallet-seller', 'email' => 'low-wallet-seller@example.test', 'password_hash' => 'unused']);
        $product = Product::create(['seller_id' => $seller->id, 'title' => 'Bàn thiếu tiền', 'price' => 1_000_000, 'condition' => 'good', 'status' => 'active']);

        try {
            app(CreateListedOrderAction::class)->execute(
                $buyer->id, $product->id, 1_000_000, 'checkout-wallet-low-0001',
                ['recipient_name' => 'Buyer', 'phone' => '0900000000', 'address' => 'Wallet test address'], 'wallet',
            );
            $this->fail('Wallet checkout succeeded with no available funds.');
        } catch (ConflictHttpException $exception) {
            $this->assertStringContainsString('Số dư', $exception->getMessage());
        }

        $this->assertSame(0, Order::where('product_id', $product->id)->count());
        $this->assertSame(Product::STATUS_ACTIVE, $product->fresh()->status);
    }

    public function test_reusing_idempotency_key_with_changed_payload_is_rejected(): void
    {
        $buyer = User::create(['username' => 'buyer', 'email' => 'buyer@example.test', 'password_hash' => 'unused']);
        $seller = User::create(['username' => 'seller', 'email' => 'seller@example.test', 'password_hash' => 'unused']);
        $product = Product::create(['seller_id' => $seller->id, 'title' => 'Máy ảnh', 'price' => 500_000, 'condition' => 'good', 'status' => 'active']);
        $action = app(CreateListedOrderAction::class);
        $address = ['recipient_name' => 'Buyer', 'phone' => '0900000000', 'address' => 'Address one'];
        $order = $action->execute($buyer->id, $product->id, 500_000, 'checkout-payload-key-0001', $address, 'vnpay');

        try {
            $action->execute($buyer->id, $product->id, 499_000, 'checkout-payload-key-0001', [
                'recipient_name' => 'Buyer', 'phone' => '0900000000', 'address' => 'Address two',
            ], 'cod');
            $this->fail('Changed payload reused an existing idempotency key');
        } catch (ConflictHttpException $exception) {
            $this->assertSame(409, $exception->getStatusCode());
        }

        $this->assertSame(1, Order::where('idempotency_key', 'checkout-payload-key-0001')->count());
        $this->assertSame('vnpay', $order->refresh()->payment_method);
        $this->assertSame($address, $order->shipping_address_snapshot);
    }

    public function test_idempotent_replay_ignores_json_object_key_order(): void
    {
        $buyer = User::create(['username' => 'buyer', 'email' => 'buyer@example.test', 'password_hash' => 'unused']);
        $seller = User::create(['username' => 'seller', 'email' => 'seller@example.test', 'password_hash' => 'unused']);
        $product = Product::create(['seller_id' => $seller->id, 'title' => 'Bàn học', 'price' => 100_000, 'condition' => 'good', 'status' => 'active']);
        $action = app(CreateListedOrderAction::class);
        $action->execute($buyer->id, $product->id, 100_000, 'checkout-key-order-independent', [
            'recipient_name' => 'Buyer', 'phone' => '0900000000', 'address' => 'Test',
        ], 'vnpay');

        $retry = $action->execute($buyer->id, $product->id, 100_000, 'checkout-key-order-independent', [
            'phone' => '0900000000', 'address' => 'Test', 'recipient_name' => 'Buyer',
        ], 'vnpay');

        $this->assertSame(1, Order::where('idempotency_key', 'checkout-key-order-independent')->count());
        $this->assertSame('reserved', $product->fresh()->status);
        $this->assertSame(100_000, $retry->product_amount);
    }

    public function test_changed_price_and_self_purchase_are_rejected(): void
    {
        $buyer = User::create(['username' => 'buyer', 'email' => 'buyer@example.test', 'password_hash' => 'unused']);
        $seller = User::create(['username' => 'seller', 'email' => 'seller@example.test', 'password_hash' => 'unused']);
        $product = Product::create(['seller_id' => $seller->id, 'title' => 'Máy tính', 'price' => 500000, 'condition' => 'good', 'status' => 'active']);
        $action = app(CreateListedOrderAction::class);
        try {
            $action->execute($buyer->id, $product->id, 400000, 'checkout-price-key-0001', [], 'vnpay');
            $this->fail('Changed price was accepted');
        } catch (ConflictHttpException $exception) {
            $this->assertStringContainsString('thay đổi', $exception->getMessage());
        }
        try {
            $action->execute($seller->id, $product->id, 500000, 'checkout-self-key-0001', [], 'vnpay');
            $this->fail('Self-purchase was accepted');
        } catch (ConflictHttpException $exception) {
            $this->assertStringContainsString('chính mình', $exception->getMessage());
        }
    }

    public function test_reserved_product_cannot_be_bought_by_a_second_buyer(): void
    {
        $firstBuyer = User::create(['username' => 'buyer-one', 'email' => 'buyer-one@example.test', 'password_hash' => 'unused']);
        $secondBuyer = User::create(['username' => 'buyer-two', 'email' => 'buyer-two@example.test', 'password_hash' => 'unused']);
        $seller = User::create(['username' => 'seller', 'email' => 'seller@example.test', 'password_hash' => 'unused']);
        $product = Product::create(['seller_id' => $seller->id, 'title' => 'Máy ảnh dùng thử', 'price' => 750000, 'condition' => 'good', 'status' => Product::STATUS_ACTIVE]);
        $action = app(CreateListedOrderAction::class);

        $action->execute($firstBuyer->id, $product->id, 750000, 'checkout-buyer-one-0001', [], 'vnpay');

        try {
            $action->execute($secondBuyer->id, $product->id, 750000, 'checkout-buyer-two-0001', [], 'vnpay');
            $this->fail('A second buyer reserved an already-held product.');
        } catch (ConflictHttpException $exception) {
            $this->assertStringContainsString('không còn khả dụng', $exception->getMessage());
            $this->assertSame(1, Order::where('product_id', $product->id)->count());
        }
    }

    public function test_shared_product_search_only_returns_active_products_matching_filters(): void
    {
        $seller = User::create(['username' => 'seller', 'email' => 'seller@example.test', 'password_hash' => 'unused']);
        $active = Product::create(['seller_id' => $seller->id, 'title' => 'Nồi cơm điện tốt', 'price' => 450000, 'condition' => 'good', 'status' => 'active']);
        Product::create(['seller_id' => $seller->id, 'title' => 'Nồi cơm điện nháp', 'price' => 350000, 'condition' => 'good', 'status' => 'pending_review']);
        Product::create(['seller_id' => $seller->id, 'title' => 'Nồi cơm điện đắt', 'price' => 850000, 'condition' => 'good', 'status' => 'active']);

        $results = app(ProductSearch::class)->query(['max_price' => 500000, 'condition' => 'good'], 'nồi cơm điện')->get();
        $this->assertSame([$active->id], $results->pluck('id')->all());
    }

    public function test_product_quote_accepts_one_purchase_source_and_rejects_both(): void
    {
        $buyer = User::create(['username' => 'quote-buyer', 'email' => 'quote-buyer@example.test', 'password_hash' => 'unused']);
        $seller = User::create(['username' => 'quote-seller', 'email' => 'quote-seller@example.test', 'password_hash' => 'unused']);
        $product = Product::create(['seller_id' => $seller->id, 'title' => 'Máy ảnh báo giá', 'price' => 500000, 'condition' => 'good', 'status' => Product::STATUS_ACTIVE]);
        $request = Request::create('/api/v1/orders/quote', 'GET', ['product_id' => $product->id]);
        $request->setUserResolver(fn () => $buyer);

        $quote = app(OrderController::class)->quote($request)->getData(true);
        $this->assertSame('success', $quote['status']);
        $this->assertSame(500000, $quote['data']['product_amount']);

        $ambiguous = Request::create('/api/v1/orders/quote', 'GET', ['product_id' => $product->id, 'offer_id' => 999]);
        $ambiguous->setUserResolver(fn () => $buyer);
        $this->expectException(ValidationException::class);
        app(OrderController::class)->quote($ambiguous);
    }
}
