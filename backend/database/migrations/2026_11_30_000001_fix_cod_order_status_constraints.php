<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        if (DB::getDriverName() !== 'mysql') return;

        DB::statement("ALTER TABLE orders MODIFY payout_status VARCHAR(40) NOT NULL DEFAULT 'not_ready'");
        DB::statement('ALTER TABLE orders DROP CHECK orders_payment_status_valid');
        DB::statement("ALTER TABLE orders ADD CONSTRAINT orders_payment_status_valid CHECK (payment_status IS NULL OR payment_status IN ('pending','paid','failed','expired','refunded'))");
    }

    public function down(): void
    {
        if (DB::getDriverName() !== 'mysql') return;
        if (DB::table('orders')->where('payment_status', 'refunded')->exists()
            || DB::table('orders')->whereRaw('CHAR_LENGTH(payout_status) > 24')->exists()) {
            throw new RuntimeException('Cannot roll back COD status support while matching orders remain.');
        }

        DB::statement('ALTER TABLE orders DROP CHECK orders_payment_status_valid');
        DB::statement("ALTER TABLE orders ADD CONSTRAINT orders_payment_status_valid CHECK (payment_status IS NULL OR payment_status IN ('pending','paid','failed','expired'))");
        DB::statement("ALTER TABLE orders MODIFY payout_status VARCHAR(24) NOT NULL DEFAULT 'not_ready'");
    }
};
