<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pending_incidents', function (Blueprint $table) {
            if (Schema::hasColumn('pending_incidents', 'status')) {
                $table->string('status', 32)->default('pending')->change();
            }
            if (! Schema::hasColumn('pending_incidents', 'merged_into_id')) {
                $table->unsignedBigInteger('merged_into_id')->nullable()->after('hazard_id');
                $table->index('merged_into_id');
            }
            if (! Schema::hasColumn('pending_incidents', 'report_count')) {
                $table->unsignedInteger('report_count')->default(1)->after('merged_into_id');
            }
            if (! Schema::hasColumn('pending_incidents', 'reporter_ids')) {
                $table->json('reporter_ids')->nullable()->after('report_count');
            }
            if (! Schema::hasColumn('pending_incidents', 'merged_descriptions')) {
                $table->json('merged_descriptions')->nullable()->after('reporter_ids');
            }
        });
    }

    public function down(): void
    {
        Schema::table('pending_incidents', function (Blueprint $table) {
            foreach (['merged_into_id', 'report_count', 'reporter_ids', 'merged_descriptions'] as $col) {
                if (Schema::hasColumn('pending_incidents', $col)) {
                    $table->dropColumn($col);
                }
            }
        });
    }
};
