<?php

use App\Models\DispatchOrder;
use App\Models\EvacuationLog;
use App\Models\PendingIncident;
use App\Models\User;
use Database\Seeders\ProductionRevisionPresentationSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(RefreshDatabase::class);

test('production revision presentation seeder is idempotent and seeds all 6 revision datasets', function () {
    // Run TWICE to verify 100% production idempotency
    $this->seed(ProductionRevisionPresentationSeeder::class);
    $firstCounts = [
        'users' => User::count(),
        'incidents' => PendingIncident::count(),
        'logs' => EvacuationLog::count(),
        'dispatches' => DispatchOrder::count(),
    ];

    $this->seed(ProductionRevisionPresentationSeeder::class);
    expect(User::count())->toBe($firstCounts['users']);
    expect(PendingIncident::count())->toBe($firstCounts['incidents']);
    expect(EvacuationLog::count())->toBe($firstCounts['logs']);
    expect(DispatchOrder::count())->toBe($firstCounts['dispatches']);

    // 1. All 4 presentation credentials authenticate cleanly via /api/login
    foreach ([
        'resident.affected@evacroute.app',
        'resident.sheltered@evacroute.app',
        'presenter.admin@evacroute.app',
        'presenter.scanner@evacroute.app',
    ] as $email) {
        $login = $this->postJson('/api/login', [
            'email' => $email,
            'password' => ProductionRevisionPresentationSeeder::DEMO_PASSWORD,
        ]);
        $login->assertStatus(200);
        expect($login->json('access_token'))->not->toBeEmpty();
    }

    // 2. Affected resident is NOT checked in; Sheltered resident IS actively inside a shelter
    $affected = User::where('email', 'resident.affected@evacroute.app')->with('familyProfile')->firstOrFail();
    $sheltered = User::where('email', 'resident.sheltered@evacroute.app')->with('familyProfile')->firstOrFail();

    expect(EvacuationLog::where('family_profile_id', $affected->familyProfile->id)->whereNull('checked_out_at')->count())->toBe(0);
    expect(EvacuationLog::where('family_profile_id', $sheltered->familyProfile->id)->whereNull('checked_out_at')->count())->toBe(1);

    // 3. Revision #5 disaggregated profiling verified on both presentation residents
    expect($affected->familyProfile->male_count)->toBe(2);
    expect($affected->familyProfile->female_count)->toBe(3);
    expect($affected->familyProfile->pwd_count)->toBe(1);

    expect($sheltered->familyProfile->male_count)->toBe(2);
    expect($sheltered->familyProfile->female_count)->toBe(4);
    expect($sheltered->familyProfile->pwd_count)->toBe(2);
    expect($sheltered->familyProfile->pregnant_lactating_count)->toBe(1);

    // 4. Revision #4 compiled incident (report_count = 3) + unmerged merge-ready pair + distinct hazard type
    $compiled = PendingIncident::where('name', '[Revision Demo] Tumaga River Overflow — Bridge Approach')->firstOrFail();
    expect($compiled->report_count)->toBe(3);
    expect($compiled->merged_descriptions)->toHaveCount(3);
    expect(PendingIncident::where('name', 'LIKE', '[Revision Demo] Guiwan%')->count())->toBe(2);
    expect(PendingIncident::where('name', '[Revision Demo] Tumaga Electrical Post Fire Alert')->exists())->toBeTrue();

    // 5. Revision #6 supplies distributed report returns multi-shelter, multi-category, multi-source data
    $admin = User::where('email', 'presenter.admin@evacroute.app')->firstOrFail();
    $reportRes = $this->actingAs($admin)->getJson('/api/reports/supplies-distributed');
    $reportRes->assertStatus(200);
    expect($reportRes->json('data.by_shelter'))->toHaveCount(2);
    expect($reportRes->json('data.totals.ration_units_distributed'))->toBeGreaterThan(0);
    expect($reportRes->json('data.totals.dispatch_units_distributed'))->toBeGreaterThan(0);
    $categories = array_values(array_unique(array_column($reportRes->json('data.by_item'), 'category')));
    expect($categories)->toContain('food', 'water', 'hygiene', 'medical', 'nfi');
});
