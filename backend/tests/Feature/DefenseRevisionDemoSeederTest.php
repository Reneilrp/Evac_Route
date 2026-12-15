<?php

use App\Models\FamilyProfile;
use App\Models\PendingIncident;
use App\Models\User;
use Database\Seeders\DefenseRevisionDemoSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(RefreshDatabase::class);

test('DefenseRevisionDemoSeeder populates revisions 4, 5, and 6 cleanly and is idempotent', function () {
    $this->seed(DefenseRevisionDemoSeeder::class);

    $firstIncidentCount = PendingIncident::count();
    $firstProfileCount = FamilyProfile::count();

    expect($firstProfileCount)->toBeGreaterThanOrEqual(3);
    expect(PendingIncident::where('report_count', '>=', 2)->count())->toBe(1);
    expect(FamilyProfile::where('pwd_count', '>', 0)->count())->toBeGreaterThanOrEqual(1);
    expect(FamilyProfile::where('female_count', '>', 0)->count())->toBeGreaterThanOrEqual(3);

    $admin = User::factory()->create(['role' => 'admin']);
    $supplies = $this->actingAs($admin)->getJson('/api/reports/supplies-distributed');
    $supplies->assertStatus(200);
    expect($supplies->json('data.totals.total_units_distributed'))->toBeGreaterThan(0);
    expect(count($supplies->json('data.by_shelter')))->toBeGreaterThanOrEqual(2);

    $sitrep = $this->actingAs($admin)->getJson('/api/reports/sitrep');
    $sitrep->assertStatus(200);
    expect($sitrep->json('data.population_demographics.female_count'))->toBeGreaterThan(0);
    expect($sitrep->json('data.population_demographics.male_count'))->toBeGreaterThan(0);

    // Running seeder a second time must be idempotent (no duplicate incidents or families)
    $this->seed(DefenseRevisionDemoSeeder::class);
    expect(PendingIncident::count())->toBe($firstIncidentCount);
    expect(FamilyProfile::count())->toBe($firstProfileCount);
});
