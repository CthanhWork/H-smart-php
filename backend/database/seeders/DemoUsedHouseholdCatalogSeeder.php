<?php

namespace Database\Seeders;

use App\Modules\Product\Models\Category;
use App\Modules\Product\Models\Product;
use App\Modules\Product\Models\ProductImage;
use App\Modules\User\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use RuntimeException;

class DemoUsedHouseholdCatalogSeeder extends Seeder
{
    private const SELLER_COUNT = 20;

    public function run(): void
    {
        if (app()->environment('production') && env('HSMART_IMPORT_CATALOG') !== '1') {
            return;
        }

        $catalog = json_decode(File::get(database_path('seeders/data/household_demo_catalog.json')), true, flags: JSON_THROW_ON_ERROR);
        $manifestPath = database_path('seeders/assets/manifest.json');
        if (! File::exists($manifestPath)) {
            throw new RuntimeException('Thiếu thư viện ảnh tham khảo. Hãy tạo thư viện ảnh trước khi chạy seeder.');
        }
        $manifest = json_decode(File::get($manifestPath), true, flags: JSON_THROW_ON_ERROR);
        if (count($catalog['categories']) !== 20 || count($manifest['categories'] ?? []) !== 20) {
            throw new RuntimeException('Bộ dữ liệu phải có đúng 20 danh mục.');
        }
        $imageHashes = [];
        foreach ($catalog['categories'] as $category) {
            if (count($manifest['categories'][$category['slug']] ?? []) !== self::SELLER_COUNT) {
                throw new RuntimeException('Danh mục '.$category['slug'].' chưa có đủ 20 ảnh.');
            }
            $knownFiles = array_column($manifest['categories'][$category['slug']], 'file');
            if (empty($category['reviewed_photos']) || array_diff($category['reviewed_photos'], $knownFiles) !== []) {
                throw new RuntimeException('Danh mục '.$category['slug'].' thiếu ảnh đã rà soát.');
            }
            foreach ($manifest['categories'][$category['slug']] as $image) {
                $imageHashes[] = $image['sha256'] ?? '';
            }
        }
        if (count(array_unique($imageHashes)) !== self::SELLER_COUNT * count($catalog['categories'])) {
            throw new RuntimeException('Ảnh phải khác nhau trên toàn bộ 20 danh mục.');
        }

        $password = $this->demoPassword();
        $accountRows = [['username', 'email', 'password']];
        $sellers = [];
        $legacySeller = User::where('email', 'seller@hsmart.local')->first();

        // Hide only generated legacy sample rows left by the previous catalog seeder.
        // Keep every unrelated seller and listing intact.
        Product::where('title', 'not like', '[DEMO-%')
            ->whereIn('seller_id', User::query()->where(function ($query): void {
                $query->where('email', 'like', 'demo-seller-%@hsmart.test')
                    ->orWhere('email', 'seller@hsmart.local');
            })->select('id'))
            ->whereIn('category_id', Category::query()->whereIn('slug', ['do-dien-gia-dung', 'do-nha-bep', 'noi-that', 'tu-lanh', 'giuong-ngu'])->select('id'))
            ->whereIn('status', [Product::STATUS_ACTIVE, Product::STATUS_PENDING_REVIEW, Product::STATUS_DRAFT])
            ->update(['status' => Product::STATUS_HIDDEN, 'updated_at' => now()]);

        for ($sellerIndex = 0; $sellerIndex < self::SELLER_COUNT; $sellerIndex++) {
            $number = $sellerIndex + 1;
            $email = sprintf('demo-seller-%02d@hsmart.test', $number);
            $username = sprintf('do-cu-demo-%02d', $number);
            $seller = User::where('email', $email)->first();

            // Reuse the repository's dedicated local sample seller, if present, so
            // upgrading an existing development database still has 20 sellers.
            if (! $seller && $sellerIndex === 0 && $legacySeller) {
                $legacySeller->email = $email;
                $legacySeller->save();
                $seller = $legacySeller;
            }

            $seller ??= new User;
            $seller->fill([
                'username' => $username,
                'email' => $email,
                'password_hash' => Hash::make($password),
                'role' => 'member',
                'status' => 'active',
                'full_name' => sprintf('Cửa hàng đồ cũ %02d', $number),
                'phone_number' => sprintf('090000%04d', $number),
                'shipping_address' => 'Quận '.(1 + ($sellerIndex % 12)).', TP. Hồ Chí Minh',
            ])->save();
            $sellers[] = $seller;
            $accountRows[] = [$username, $email, $password];
        }

        $accountFile = storage_path('app/private/demo-household-accounts.csv');
        File::ensureDirectoryExists(dirname($accountFile), 0700);
        $csv = fopen($accountFile, 'wb');
        foreach ($accountRows as $row) {
            fputcsv($csv, $row);
        }
        fclose($csv);
        @chmod($accountFile, 0600);

        // Retire only the old, dedicated local sample seller's previous listings.
        // The account itself has been repurposed as seller #01 above.
        if ($legacySeller) {
            Product::where('seller_id', $legacySeller->id)
                ->where('title', 'not like', '[DEMO-%')
                ->whereIn('status', [Product::STATUS_ACTIVE, Product::STATUS_PENDING_REVIEW, Product::STATUS_DRAFT])
                ->update(['status' => Product::STATUS_HIDDEN, 'updated_at' => now()]);
        }

        $categories = [];
        foreach ($catalog['categories'] as $categoryData) {
            $category = Category::updateOrCreate(['slug' => $categoryData['slug']], ['name' => $categoryData['name']]);
            $categories[] = [$category, $categoryData];
        }

        $expectedPairs = [];
        foreach ($categories as $categoryIndex => [, $categoryData]) {
            foreach ($sellers as $sellerIndex => $seller) {
                $model = $categoryData['models'][$sellerIndex % count($categoryData['models'])];
                $expectedPairs[$seller->id.'|'.$model] = true;
                $expectedPairs[$seller->id.'|'.$categoryData['name'].' đã qua sử dụng'] = true;
            }
        }
        $existingProducts = Product::whereIn('seller_id', collect($sellers)->pluck('id'))
            ->whereIn('status', [Product::STATUS_ACTIVE, Product::STATUS_PENDING_REVIEW, Product::STATUS_DRAFT])
            ->orderBy('id')->get();
        $seenPairs = [];
        foreach ($existingProducts as $existingProduct) {
            $pair = $existingProduct->seller_id.'|'.$existingProduct->title;
            if (! isset($expectedPairs[$pair]) || isset($seenPairs[$pair])) {
                $existingProduct->update(['status' => Product::STATUS_HIDDEN]);
                continue;
            }
            $seenPairs[$pair] = true;
        }

        $publicDisk = Storage::disk('public');
        foreach ($categories as $categoryIndex => [$category, $categoryData]) {
            $images = collect($manifest['categories'][$categoryData['slug']])->keyBy('file');
            $reviewedPhotos = $categoryData['reviewed_photos'];
            foreach ($sellers as $sellerIndex => $seller) {
                $image = $images[$reviewedPhotos[$sellerIndex % count($reviewedPhotos)]];
                $sourcePath = database_path('seeders/assets/'.$image['file']);
                if (! File::exists($sourcePath) || hash_file('sha256', $sourcePath) !== $image['sha256']) {
                    throw new RuntimeException('Ảnh demo thiếu hoặc sai checksum: '.$image['file']);
                }

                $publicPath = 'used-household/'.$image['file'];
                if (! $publicDisk->exists($publicPath)) {
                    $stream = fopen($sourcePath, 'rb');
                    $publicDisk->put($publicPath, $stream);
                    if (is_resource($stream)) fclose($stream);
                }

                $model = $categoryData['models'][$sellerIndex % count($categoryData['models'])];
                $title = $categoryData['name'].' đã qua sử dụng';
                $priceSpan = $categoryData['max_price'] - $categoryData['min_price'] + 1;
                $price = (int) (round(($categoryData['min_price'] + (($sellerIndex * 137137 + $categoryIndex * 83111) % $priceSpan)) / 10000) * 10000);
                $condition = ['good', 'fair', 'like_new'][($sellerIndex + $categoryIndex) % 3];
                $negotiable = ($sellerIndex + $categoryIndex) % 2 === 0;
                $product = Product::where('seller_id', $seller->id)
                    ->whereIn('title', [$title, $model])->orderBy('id')->first()
                    ?? new Product(['seller_id' => $seller->id]);
                if (in_array($product->status, [Product::STATUS_RESERVED, Product::STATUS_SOLD], true)) {
                    continue;
                }
                $product->fill([
                    'title' => $title,
                    'category_id' => $category->id,
                    'description' => sprintf(
                        "%s. %s Thông số, phụ kiện và tình trạng cần được xác nhận khi xem hàng. %s\n\nẢnh minh họa: %s · %s · %s · %s",
                        $title,
                        $categoryData['description'],
                        $catalog['listing_notice'],
                        $image['title'], $image['creator'], $image['landing_url'], $image['license_url'],
                    ),
                    'price' => $price,
                    'condition' => $condition,
                    'negotiable' => $negotiable,
                    'min_price' => $negotiable ? (int) floor($price * 0.9) : null,
                    'province' => 'TP. Hồ Chí Minh',
                    'district' => 'Quận '.(1 + (($sellerIndex + $categoryIndex) % 12)),
                ]);
                $product->status = Product::STATUS_ACTIVE;
                $product->save();

                ProductImage::updateOrCreate(
                    ['product_id' => $product->id, 'sort_order' => 0],
                    ['url' => $publicDisk->url($publicPath)],
                );
            }
        }
    }

    private function demoPassword(): string
    {
        $configured = trim((string) env('DEMO_HOUSEHOLD_PASSWORD', ''));
        if ($configured !== '') {
            return $configured;
        }

        $accountFile = storage_path('app/private/demo-household-accounts.csv');
        if (File::exists($accountFile)) {
            $handle = fopen($accountFile, 'rb');
            fgetcsv($handle); // Header
            $firstAccount = fgetcsv($handle);
            fclose($handle);
            if (is_array($firstAccount) && isset($firstAccount[2]) && $firstAccount[2] !== '') {
                return (string) $firstAccount[2];
            }
        }

        return Str::random(36);
    }
}
