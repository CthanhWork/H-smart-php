<?php

namespace Tests\Feature;

use App\Modules\Assistant\Http\Controllers\AssistantController;
use App\Modules\Product\Models\Category;
use App\Modules\Product\Models\Product;
use App\Modules\User\Models\User;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class AssistantPriceSuggestionTest extends TestCase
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
    }

    public function test_price_suggestion_returns_median_and_active_comparables(): void
    {
        $seller = User::create(['username' => 'price-seller', 'email' => 'price-seller@example.test', 'password_hash' => 'unused']);
        $requester = User::create(['username' => 'price-requester', 'email' => 'price-requester@example.test', 'password_hash' => 'unused']);
        $category = Category::create(['name' => 'Ghế', 'slug' => 'ghe']);

        foreach ([1_000_000, 3_000_000] as $price) {
            Product::create([
                'seller_id' => $seller->id,
                'category_id' => $category->id,
                'title' => 'Ghế gỗ phòng ăn',
                'description' => '',
                'price' => $price,
                'condition' => 'good',
                'status' => Product::STATUS_ACTIVE,
            ]);
        }

        Product::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'title' => 'Ghế nhựa thanh lý',
            'description' => '',
            'price' => 9_000_000,
            'condition' => 'fair',
            'status' => Product::STATUS_SOLD,
        ]);

        $request = Request::create('/api/v1/assistant/suggest-listing-price', 'POST', [
            'title' => 'Ghế gỗ phòng ăn', 'category_id' => $category->id, 'condition' => 'good',
        ]);
        $request->setUserResolver(fn () => $requester);

        $data = app(AssistantController::class)->suggestListingPrice($request)->getData(true)['data'];

        $this->assertSame(2_000_000, $data['suggested_price']);
        $this->assertSame(2, $data['comparable_count']);
        $this->assertSame('hsmart_active_listings', $data['source']);
        $this->assertCount(2, $data['comparables']);
    }
}
