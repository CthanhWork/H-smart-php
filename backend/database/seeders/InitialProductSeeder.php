<?php

namespace Database\Seeders;

use App\Modules\Product\Models\Category;
use App\Modules\Product\Models\Product;
use App\Modules\Product\Models\ProductImage;
use App\Modules\User\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

class InitialProductSeeder extends Seeder
{
    /**
     * Add local household appliance listings and Unsplash photos.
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

        $listings = [
            ['Quạt đứng 3 tốc độ Senko', 'Quạt chạy êm, đủ 3 mức gió, lồng và chân đế chắc chắn. Phù hợp phòng trọ hoặc căn hộ nhỏ.', 320000, 'do-dien-gia-dung', 'good', true, '1586201375761-83865001e31c'],
            ['Quạt bàn Toshiba 30 cm', 'Quạt bàn nhỏ gọn, các nút điều chỉnh hoạt động bình thường. Đã vệ sinh lồng quạt trước khi đăng.', 250000, 'do-dien-gia-dung', 'good', false, '1586201375761-83865001e31c'],
            ['Nồi cơm điện Sharp 1 lít', 'Nồi phù hợp gia đình ít người, lòng nồi không bong tróc. Kèm xửng hấp và muỗng cơm.', 420000, 'do-nha-bep', 'good', true, '1586201375761-83865001e31c'],
            ['Bếp từ đơn Kangaroo', 'Bếp nhận nồi và điều chỉnh nhiệt bình thường, mặt kính còn tốt. Tặng kèm nồi dùng được với bếp từ.', 550000, 'do-nha-bep', 'good', true, '1556911220-bff31c812dba'],
            ['Tủ lạnh mini Aqua 50 lít', 'Tủ làm lạnh ổn định, khay kệ đầy đủ và gioăng cửa kín. Kích thước gọn cho phòng trọ.', 1850000, 'tu-lanh', 'good', true, '1734151590660-33a2b4a0bb38'],
            ['Bàn học gỗ công nghiệp', 'Bàn chắc chắn, mặt bàn còn phẳng, có ngăn kéo để đồ dùng. Phù hợp phòng ngủ hoặc góc học tập.', 480000, 'noi-that', 'good', true, '1505693416388-ac5ce068fe85'],
            ['Ghế ăn gỗ tự nhiên', 'Ghế ngồi vững, các mối nối chắc chắn. Bề mặt có vết xước nhỏ do sử dụng.', 290000, 'noi-that', 'fair', false, '1505693416388-ac5ce068fe85'],
            ['Bộ bàn ăn nhỏ 2 ghế', 'Bộ bàn ghế gọn cho căn hộ nhỏ, mặt bàn và ghế còn sử dụng tốt. Có thể tháo lắp khi vận chuyển.', 1250000, 'noi-that', 'good', true, '1505693416388-ac5ce068fe85'],
            ['Nồi chiên không dầu Lock&Lock 3 lít', 'Nồi hoạt động tốt, giỏ chiên không cong vênh. Dung tích phù hợp bữa ăn nhỏ.', 780000, 'do-nha-bep', 'good', true, '1585515320310-259814833e62'],
            ['Máy xay sinh tố Philips', 'Cối xay nguyên vẹn, lưỡi dao và các mức tốc độ hoạt động bình thường. Kèm nắp và cối nhỏ.', 380000, 'do-nha-bep', 'good', false, '1570222094114-d054a817e56b'],
            ['Lò vi sóng Electrolux 20 lít', 'Lò làm nóng ổn định, đĩa xoay đầy đủ. Các nút điều khiển và cửa lò hoạt động tốt.', 1050000, 'do-nha-bep', 'good', true, '1574269909862-7e1d70bb8078'],
            ['Máy lọc nước để bàn', 'Máy lọc nước nhỏ gọn, vòi lấy nước và khay hứng còn nguyên. Thay lõi lọc trước khi sử dụng.', 620000, 'do-dien-gia-dung', 'fair', false, '1548839140-29a749e1cf4d'],
            ['Đèn bàn LED điều chỉnh độ sáng', 'Đèn có thể thay đổi góc chiếu và mức sáng. Dây nguồn còn tốt, phù hợp bàn làm việc.', 180000, 'do-dien-gia-dung', 'like_new', false, '1507473885765-e6ed057f782c'],
            ['Máy hút bụi cầm tay mini', 'Máy hút bụi hoạt động ổn định, đầu hút và bộ lọc đi kèm. Phù hợp vệ sinh phòng nhỏ.', 450000, 'do-dien-gia-dung', 'good', true, '1558317374-067fb5f30001'],
            ['Tủ đầu giường 2 ngăn kéo', 'Tủ gỗ nhỏ gọn, ngăn kéo trượt bình thường. Có thể đặt cạnh giường hoặc làm kệ phụ.', 350000, 'giuong-ngu', 'good', false, '1505693416388-ac5ce068fe85'],
            ['Máy giặt mini 3.5 kg', 'Máy giặt nhỏ gọn, cấp thoát nước và lồng giặt hoạt động bình thường. Phù hợp phòng trọ.', 1350000, 'do-dien-gia-dung', 'good', true, '1626806787461-102c1bfaaea1'],
            ['Kệ bếp inox 3 tầng', 'Kệ khung inox chắc chắn, các tầng còn phẳng. Có thể tháo lắp để vận chuyển.', 380000, 'do-nha-bep', 'good', false, '1556911220-bff31c812dba'],
            ['Nệm đơn 1m2', 'Nệm còn sạch, độ đàn hồi tốt và không xẹp lún. Đã bọc bảo vệ khi cất giữ.', 650000, 'giuong-ngu', 'good', true, '1505693416388-ac5ce068fe85'],
            ['Máy nước nóng trực tiếp', 'Máy làm nóng ổn định, vòi sen và dây dẫn còn đủ. Cần lắp đặt bởi người có chuyên môn.', 850000, 'do-dien-gia-dung', 'good', true, '1621905251189-eadf6a7c8f6'],
            ['Bộ nồi inox 3 chiếc', 'Bộ nồi gồm ba kích cỡ, đáy phẳng và quai cầm chắc chắn. Phù hợp nhiều loại bếp.', 520000, 'do-nha-bep', 'good', false, '1556911220-bff31c812dba'],
        ];
        foreach ($listings as [$title, $description, $price, $categorySlug, $condition, $negotiable, $photoId]) {
            $product = Product::firstOrNew(['seller_id' => $seller->id, 'title' => $title]);
            $isNewProduct = ! $product->exists;
            $product->fill([
                'category_id' => $categories[$categorySlug],
                'description' => $description,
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
                ['url' => "https://images.unsplash.com/photo-{$photoId}?auto=format&fit=crop&w=900&q=80"],
            );
        }
    }
}
