<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        $now = now();
        foreach ([
            ['Đồ điện gia dụng', 'do-dien-gia-dung'],
            ['Đồ nhà bếp', 'do-nha-bep'],
            ['Bàn ghế và nội thất', 'noi-that'],
            ['Tủ lạnh và thiết bị làm mát', 'tu-lanh'],
            ['Đồ phòng ngủ', 'giuong-ngu'],
        ] as [$name, $slug]) {
            DB::table('categories')->insertOrIgnore([
                'slug' => $slug,
                'name' => $name,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }
    }

    public function down(): void
    {
        // Keep category rows and product references when rolling back.
    }
};
