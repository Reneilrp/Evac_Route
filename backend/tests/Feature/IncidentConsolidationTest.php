<?php

use App\Models\Hazard;
use App\Models\PendingIncident;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(RefreshDatabase::class);

test('two non-SOS flood reports within 250m auto-compile into one consolidated incident', function () {
    $r1 = User::factory()->create(['role' => 'resident']);
    $r2 = User::factory()->create(['role' => 'resident']);

    $res1 = $this->actingAs($r1)->postJson('/api/incidents', [
        'name' => 'Tumaga Bridge Flood',
        'latitude' => 6.9350,
        'longitude' => 122.0750,
        'hazard_type' => 'flood',
        'severity_level' => 'medium',
        'description' => 'Water rising near bridge',
        'barangay' => 'Tumaga',
    ]);
    $res1->assertStatus(201);
    $primaryId = $res1->json('data.id');

    // Second report ~110m away, higher severity
    $res2 = $this->actingAs($r2)->postJson('/api/incidents', [
        'name' => 'Tumaga Flood Near Market',
        'latitude' => 6.9360,
        'longitude' => 122.0750,
        'hazard_type' => 'flood',
        'severity_level' => 'high',
        'description' => 'Waist deep flood blocking road',
        'barangay' => 'Tumaga',
    ]);
    $res2->assertStatus(200);
    $res2->assertJsonPath('merged', true);
    $res2->assertJsonPath('data.id', $primaryId);
    $res2->assertJsonPath('data.report_count', 2);
    $res2->assertJsonPath('data.severity_level', 'high');

    expect(PendingIncident::count())->toBe(1);
    expect(Hazard::count())->toBe(1);
    expect(Hazard::first()->severity_level)->toBe('high');
});

test('distant flood report (>250m) stays a separate incident', function () {
    $r1 = User::factory()->create(['role' => 'resident']);
    $r2 = User::factory()->create(['role' => 'resident']);

    $this->actingAs($r1)->postJson('/api/incidents', [
        'latitude' => 6.9350,
        'longitude' => 122.0750,
        'hazard_type' => 'flood',
        'severity_level' => 'medium',
    ])->assertStatus(201);

    // ~1.1 km away
    $res2 = $this->actingAs($r2)->postJson('/api/incidents', [
        'latitude' => 6.9450,
        'longitude' => 122.0750,
        'hazard_type' => 'flood',
        'severity_level' => 'medium',
    ]);
    $res2->assertStatus(201);
    expect(PendingIncident::count())->toBe(2);
});

test('EMERGENCY SOS reports at the same location are never merged', function () {
    $r1 = User::factory()->create(['role' => 'resident']);
    $r2 = User::factory()->create(['role' => 'resident']);

    $this->actingAs($r1)->postJson('/api/incidents', [
        'name' => 'EMERGENCY SOS: Trapped Family A',
        'latitude' => 6.9350,
        'longitude' => 122.0750,
        'hazard_type' => 'flood',
        'severity_level' => 'high',
        'modifiers' => ['pwd', 'infant'],
    ])->assertStatus(201);

    $this->actingAs($r2)->postJson('/api/incidents', [
        'name' => 'EMERGENCY SOS: Trapped Family B',
        'latitude' => 6.9350,
        'longitude' => 122.0750,
        'hazard_type' => 'flood',
        'severity_level' => 'high',
        'modifiers' => ['elderly'],
    ])->assertStatus(201);

    expect(PendingIncident::count())->toBe(2);
});

test('admin can manually merge duplicate incident reports and deactivate duplicate hazard', function () {
    $admin = User::factory()->create(['role' => 'admin']);
    $r1 = User::factory()->create(['role' => 'resident']);
    $r2 = User::factory()->create(['role' => 'resident']);

    $id1 = $this->actingAs($r1)->postJson('/api/incidents', [
        'latitude' => 6.9350,
        'longitude' => 122.0750,
        'hazard_type' => 'flood',
        'severity_level' => 'low',
    ])->json('data.id');

    $id2 = $this->actingAs($r2)->postJson('/api/incidents', [
        'latitude' => 6.9450,
        'longitude' => 122.0750,
        'hazard_type' => 'flood',
        'severity_level' => 'high',
    ])->json('data.id');

    $res = $this->actingAs($admin)->postJson('/api/incidents/merge', [
        'primary_id' => $id1,
        'duplicate_ids' => [$id2],
    ]);
    $res->assertSuccessful();
    $res->assertJsonPath('data.report_count', 2);

    $dup = PendingIncident::find($id2);
    expect($dup->merged_into_id)->toBe($id1);
    expect($dup->status)->toBe('merged');
    expect(Hazard::find($dup->hazard_id)->is_active)->toBeFalsy();
});
