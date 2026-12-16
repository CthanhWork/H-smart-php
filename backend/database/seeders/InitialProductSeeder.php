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

class InitialProductSeeder extends Seeder
{
    /**
     * Add local household listings with curated, licensed photographs.
     * Safe to run repeatedly: each seller/title pair is updated in place.
     */
    public function run(): void
    {
        // Sample listings are only for local development and automated tests.
        if (app()->environment('production')) {
            return;
        }

        $seller = User::firstOrCreate(
            ['email' => 'seller@hsmart.local'],
            [
                'username' => 'seller-hsmart',
                'password_hash' => Hash::make(Str::random(64)),
                'role' => 'member',
                'status' => 'active',
                'full_name' => 'Cửa hàng H-Smart',
            ],
        );

        // Hide only legacy listings owned by the dedicated local sample seller.
        // Never touch other sellers' content or remove order history.
        Product::query()
            ->where('seller_id', $seller->id)
            ->whereIn('category_id', Category::query()->whereIn('slug', [
                'dien-tu', 'sach-va-giao-trinh', 'do-dung-hoc-tap', 'thoi-trang', 'do-gia-dung', 'khac',
            ])->select('id'))
            ->whereIn('status', [Product::STATUS_ACTIVE, Product::STATUS_PENDING_REVIEW, Product::STATUS_DRAFT])
            ->update(['status' => Product::STATUS_HIDDEN, 'updated_at' => now()]);

        $categories = [];
        foreach ([
            'do-dien-gia-dung' => 'Đồ điện gia dụng',
            'do-nha-bep' => 'Đồ nhà bếp',
            'noi-that' => 'Bàn ghế và nội thất',
            'tu-lanh' => 'Tủ lạnh và thiết bị làm mát',
            'giuong-ngu' => 'Đồ phòng ngủ',
        ] as $slug => $name) {
            $category = Category::firstOrCreate(['slug' => $slug], ['name' => $name]);
            $categories[$slug] = $category->id;
        }

        $photos = collect(json_decode(File::get(database_path('seeders/assets/manifest.json')), true, flags: JSON_THROW_ON_ERROR)['categories'])
            ->collapse()->keyBy('file');
        $publicDisk = Storage::disk('public');
        $listings = [
            ['Quạt đứng 3 tốc độ Senko', 'Quạt điện cánh xanh', 320000, 'do-dien-gia-dung', 'good', true, 'do-cu-quat-dien/01-b02e04e69adb.jpg'],
            ['Quạt bàn Toshiba 30 cm', 'Quạt điện để bàn', 250000, 'do-dien-gia-dung', 'good', false, 'do-cu-quat-dien/05-cf95a87a79a8.jpg'],
            ['Nồi cơm điện Sharp 1 lít', 'Nồi cơm điện nắp rời', 420000, 'do-nha-bep', 'good', true, 'do-cu-noi-com-dien/03-e34dc4657711.jpg'],
            ['Bếp từ đơn Kangaroo', 'Bếp gas có lò', 550000, 'do-nha-bep', 'good', true, 'do-cu-bep-gas-bep-dien/03-655895fd7b0a.jpg'],
            ['Tủ lạnh mini Aqua 50 lít', 'Tủ lạnh hai cánh', 1850000, 'tu-lanh', 'good', true, 'do-cu-tu-lanh/03-e49f1a6849b1.jpg'],
            ['Bàn học gỗ công nghiệp', 'Bàn học và ghế', 480000, 'noi-that', 'good', true, 'do-cu-ban-hoc/01-b89b42d4a27d.jpg'],
            ['Ghế ăn gỗ tự nhiên', 'Ghế ăn bằng gỗ', 290000, 'noi-that', 'fair', false, 'do-cu-ban-ghe-an/03-42246feabf40.jpg'],
            ['Bộ bàn ăn nhỏ 2 ghế', 'Bộ bàn ăn và ghế', 1250000, 'noi-that', 'good', true, 'do-cu-ban-ghe-an/04-905dcb9c9408.jpg'],
            ['Nồi chiên không dầu Lock&Lock 3 lít', 'Ấm siêu tốc màu trắng', 780000, 'do-nha-bep', 'good', true, 'do-cu-am-sieu-toc/03-5ebd517d34cd.jpg'],
            ['Máy xay sinh tố Philips', 'Máy xay sinh tố có cối', 380000, 'do-nha-bep', 'good', false, 'do-cu-may-xay-sinh-to/01-d686fc9537c3.jpg'],
            ['Lò vi sóng Electrolux 20 lít', 'Lò vi sóng màu trắng', 1050000, 'do-nha-bep', 'good', true, 'do-cu-lo-vi-song/04-747875935a98.jpg'],
            ['Máy lọc nước để bàn', 'Bình lọc nước để bàn', 620000, 'do-dien-gia-dung', 'fair', false, 'do-cu-may-loc-nuoc/01-380fa8455ede.jpg'],
            ['Đèn bàn LED điều chỉnh độ sáng', 'Đèn bàn cổ cong', 180000, 'do-dien-gia-dung', 'like_new', false, 'do-cu-den-ban/07-4c472f3814fd.jpg'],
            ['Máy hút bụi cầm tay mini', 'Máy hút bụi có ống', 450000, 'do-dien-gia-dung', 'good', true, 'do-cu-may-hut-bui/05-8816c3b77e80.jpg'],
            ['Tủ đầu giường 2 ngăn kéo', 'Khung giường có ngăn kéo', 350000, 'giuong-ngu', 'good', false, 'do-cu-giuong-nem/02-470a36e24bfe.jpg'],
            ['Máy giặt mini 3.5 kg', 'Máy giặt cửa trước', 1350000, 'do-dien-gia-dung', 'good', true, 'do-cu-may-giat/01-bc31f770e05e.jpg'],
            ['Kệ bếp inox 3 tầng', 'Ấm điện màu xanh', 380000, 'do-nha-bep', 'good', false, 'do-cu-am-sieu-toc/01-01a99c1a41fe.jpg'],
            ['Nệm đơn 1m2', 'Giường khung kim loại', 650000, 'giuong-ngu', 'good', true, 'do-cu-giuong-nem/01-0e7f787d4f46.jpg'],
            ['Máy nước nóng trực tiếp', 'Máy nước nóng treo tường', 850000, 'do-dien-gia-dung', 'good', true, 'do-cu-may-nuoc-nong/02-cac79a5ddadc.jpg'],
            ['Bộ nồi inox 3 chiếc', 'Bộ nồi chảo inox', 520000, 'do-nha-bep', 'good', false, 'do-cu-noi-chao/05-6942a684e839.jpg'],
        ];
        foreach ($listings as [$legacyTitle, $title, $price, $categorySlug, $condition, $negotiable, $photo]) {
            $image = $photos->get($photo);
            $sourcePath = database_path('seeders/assets/'.$photo);
            if (! $image || ! File::exists($sourcePath) || hash_file('sha256', $sourcePath) !== $image['sha256']) {
                throw new RuntimeException('Ảnh tin mẫu thiếu hoặc sai checksum: '.$photo);
            }
            $publicPath = 'sample-listings/'.$photo;
            if (! $publicDisk->exists($publicPath) && ! $publicDisk->put($publicPath, File::get($sourcePath))) {
                throw new RuntimeException('Không lưu được ảnh tin mẫu: '.$photo);
            }
            $product = Product::query()->where('seller_id', $seller->id)
                ->whereIn('title', [$title, $legacyTitle])->orderBy('id')->first()
                ?? new Product(['seller_id' => $seller->id]);
            if (in_array($product->status, [Product::STATUS_RESERVED, Product::STATUS_SOLD], true)) {
                continue;
            }
            $isNewProduct = ! $product->exists;
            $product->fill([
                'category_id' => $categories[$categorySlug],
                'title' => $title,
                'description' => sprintf(
                    "Tin mẫu dùng ảnh minh họa. Vui lòng xác nhận kích thước, phụ kiện và tình trạng trước khi mua.\n\nẢnh: %s · %s · %s · %s",
                    $image['title'], $image['creator'], $image['landing_url'], $image['license_url'],
                ),
                'price' => $price,
                'condition' => $condition,
                'negotiable' => $negotiable,
                'min_price' => $negotiable ? (int) floor($price * 0.9) : null,
                'province' => 'TP. Hồ Chí Minh',
                'district' => 'Quận 10',
            ]);
            if ($isNewProduct) {
                $product->status = Product::STATUS_ACTIVE;
            }
            $product->save();

            ProductImage::updateOrCreate(
                ['product_id' => $product->id, 'sort_order' => 0],
                ['url' => $publicDisk->url($publicPath)],
            );
        }
    }
}
