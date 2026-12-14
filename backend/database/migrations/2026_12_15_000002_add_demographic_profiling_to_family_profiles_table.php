<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('family_profiles', function (Blueprint $table) {
            if (! Schema::hasColumn('family_profiles', 'head_sex')) {
                $table->string('head_sex', 24)->default('unspecified')->after('headcount');
            }
            if (! Schema::hasColumn('family_profiles', 'male_count')) {
                $table->unsignedSmallInteger('male_count')->default(0)->after('head_sex');
            }
            if (! Schema::hasColumn('family_profiles', 'female_count')) {
                $table->unsignedSmallInteger('female_count')->default(0)->after('male_count');
            }
            if (! Schema::hasColumn('family_profiles', 'pwd_count')) {
                $table->unsignedSmallInteger('pwd_count')->default(0)->after('female_count');
            }
            if (! Schema::hasColumn('family_profiles', 'senior_count')) {
                $table->unsignedSmallInteger('senior_count')->default(0)->after('pwd_count');
            }
            if (! Schema::hasColumn('family_profiles', 'infant_count')) {
                $table->unsignedSmallInteger('infant_count')->default(0)->after('senior_count');
            }
            if (! Schema::hasColumn('family_profiles', 'pregnant_lactating_count')) {
                $table->unsignedSmallInteger('pregnant_lactating_count')->default(0)->after('infant_count');
            }
        });
    }

    public function down(): void
    {
        Schema::table('family_profiles', function (Blueprint $table) {
            foreach ([
                'head_sex',
                'male_count',
                'female_count',
                'pwd_count',
                'senior_count',
                'infant_count',
                'pregnant_lactating_count',
            ] as $col) {
                if (Schema::hasColumn('family_profiles', $col)) {
                    $table->dropColumn($col);
                }
            }
        });
    }
};
