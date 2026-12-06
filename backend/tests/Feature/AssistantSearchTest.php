<?php

namespace Tests\Feature;

use App\Modules\Product\Models\Category;
use App\Modules\Product\Models\Product;
use App\Modules\Product\Services\ProductSearch;
use App\Modules\User\Models\User;

class AssistantSearchTest extends AssistantOwnershipTest
{
    public function test_table_search_excludes_desk_lamps_and_description_matches(): void
    {
        $seller = User::create(['username' => 'search-seller', 'email' => 'search@example.test', 'password_hash' => 'unused']);
        $tables = Category::firstOrCreate(['name' => 'Bàn học và bàn làm việc'], ['slug' => 'ban-hoc']);
        $lamps = Category::firstOrCreate(['name' => 'Đèn bàn và đèn đứng'], ['slug' => 'den-ban']);
        $table = Product::create(['seller_id' => $seller->id, 'category_id' => $tables->id, 'title' => 'Bàn học gỗ', 'price' => 400000, 'condition' => 'good', 'status' => 'active']);
        Product::create(['seller_id' => $seller->id, 'category_id' => $lamps->id, 'title' => 'Đèn bàn học', 'description' => 'Đặt trên bàn học', 'price' => 100000, 'condition' => 'good', 'status' => 'active']);
        Product::create(['seller_id' => $seller->id, 'category_id' => $lamps->id, 'title' => 'Đèn đứng phòng khách', 'price' => 100000, 'condition' => 'good', 'status' => 'active']);
        $search = app(ProductSearch::class);
        $this->assertSame([$table->id], $search->query(['precise' => true], 'Bàn')->pluck('products.id')->all());
        $this->assertSame([$table->id], $search->query(['precise' => true], 'ban')->pluck('products.id')->all());
        $this->assertCount(0, $search->query(['precise' => true, 'max_price' => 300000], 'Bàn')->get());
        $this->assertCount(1, $search->query(['precise' => true], 'Đèn bàn')->get());
    }
}
