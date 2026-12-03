<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        $catalog = json_decode(file_get_contents(database_path('seeders/data/household_demo_catalog.json')), true, flags: JSON_THROW_ON_ERROR);
        $now = now();
        foreach ($catalog['categories'] as $category) {
            DB::table('categories')->updateOrInsert(
                ['slug' => $category['slug']],
                ['name' => $category['name'], 'created_at' => $now, 'updated_at' => $now],
            );
        }
    }

    public function down(): void
    {
        // Keep the seeded categories in place so product rows never lose their category.
    }
};
