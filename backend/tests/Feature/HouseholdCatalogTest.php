<?php

namespace Tests\Feature;

use App\Modules\Product\Http\Controllers\CategoryController;
use App\Modules\Product\Models\Category;
use App\Modules\Product\Models\Product;
use App\Modules\User\Models\User;
use Database\Seeders\InitialProductSeeder;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Support\Facades\DB;

class HouseholdCatalogTest extends TestCase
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
        config(['database.default' => 'sqlite', 'database.connections.sqlite.database' => ':memory:']);
        DB::purge('sqlite');
        $this->artisan('migrate', ['--force' => true])->assertExitCode(0);
    }

    public function test_household_samples_replace_only_legacy_sample_listings(): void
    {
        $legacy = Category::where('slug', 'sach-va-giao-trinh')->firstOrFail();
        $seller = User::create(['username' => 'seller-hsmart', 'email' => 'seller@hsmart.local', 'password_hash' => 'unused']);
        $otherSeller = User::create(['username' => 'other-seller', 'email' => 'other@example.test', 'password_hash' => 'unused']);
        $oldSample = Product::create(['seller_id' => $seller->id, 'category_id' => $legacy->id, 'title' => 'Sách mẫu cũ', 'price' => 100000, 'condition' => 'good', 'status' => Product::STATUS_ACTIVE]);
        $userListing = Product::create(['seller_id' => $otherSeller->id, 'category_id' => $legacy->id, 'title' => 'Sách của người dùng', 'price' => 100000, 'condition' => 'good', 'status' => Product::STATUS_ACTIVE]);

        $this->seed(InitialProductSeeder::class);
        $count = Product::where('seller_id', $seller->id)->count();
        $this->seed(InitialProductSeeder::class);

        $this->assertSame(Product::STATUS_HIDDEN, $oldSample->fresh()->status);
        $this->assertSame(Product::STATUS_ACTIVE, $userListing->fresh()->status);
        $this->assertSame($count, Product::where('seller_id', $seller->id)->count());
        $this->assertTrue(Category::where('slug', 'do-nha-bep')->exists());
        $categoryIds = collect(app(CategoryController::class)->index()->getData(true)['data'])->pluck('id');
        $this->assertContains($legacy->id, $categoryIds);
    }
}
