<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('product_publications', function (Blueprint $table): void {
            $table->timestamp('reconfirmed_at')->nullable()->after('published_at');
        });
    }

    public function down(): void
    {
        Schema::table('product_publications', function (Blueprint $table): void {
            $table->dropColumn('reconfirmed_at');
        });
    }
};
