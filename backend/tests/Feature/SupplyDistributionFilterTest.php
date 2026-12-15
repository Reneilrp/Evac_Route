<?php

use App\Models\DispatchOrder;
use App\Models\DispatchOrderItem;
use App\Models\EvacuationLog;
use App\Models\FamilyProfile;
use App\Models\InventoryItem;
use App\Models\Shelter;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(RefreshDatabase::class);

function seedSupplyFixtures(): array
{
    $admin = User::factory()->create(['role' => 'admin']);
    $staff = User::factory()->create(['role' => 'lgu_staff', 'operator_type' => 'logistics']);
    $resident = User::factory()->create(['role' => 'resident']);

    $shelterA = Shelter::create([
        'name' => 'Tumaga Central School EC',
        'barangay' => 'Tumaga',
        'latitude' => 6.935,
        'longitude' => 122.075,
        'max_capacity' => 300,
        'current_occupancy' => 5,
        'status' => 'open',
    ]);

    $shelterB = Shelter::create([
        'name' => 'Tetuan Gym EC',
        'barangay' => 'Tetuan',
        'latitude' => 6.918,
        'longitude' => 122.088,
        'max_capacity' => 250,
        'current_occupancy' => 4,
        'status' => 'open',
    ]);

    $f1 = FamilyProfile::create([
        'user_id' => $resident->id,
        'headcount' => 5,
        'contact_number' => '09175551111',
        'barangay' => 'Tumaga',
        'qr_code_hash' => 'hash_sup_1',
        'transportation_mode' => 'pedestrian',
    ]);

    $r2 = User::factory()->create(['role' => 'resident']);
    $f2 = FamilyProfile::create([
        'user_id' => $r2->id,
        'headcount' => 4,
        'contact_number' => '09175552222',
        'barangay' => 'Tetuan',
        'qr_code_hash' => 'hash_sup_2',
        'transportation_mode' => 'pedestrian',
    ]);

    $rice = InventoryItem::create([
        'item_name' => 'Rice Pack',
        'total_stock' => 500,
        'reserved_quantity' => 0,
        'unit_type' => 'kg',
    ]);
    $hygiene = InventoryItem::create([
        'item_name' => 'Hygiene Kit',
        'total_stock' => 200,
        'reserved_quantity' => 0,
        'unit_type' => 'kit',
    ]);

    // Evacuation 1 (2026-11-10) at Shelter A — ration claim + delivered bulk dispatch
    EvacuationLog::create([
        'family_profile_id' => $f1->id,
        'shelter_id' => $shelterA->id,
        'checked_in_at' => '2026-11-10 08:00:00',
        'recorded_headcount' => 5,
        'ration_claimed' => true,
        'claimed_ration_items' => [
            ['item_name' => 'Rice Pack', 'quantity' => 10, 'unit_type' => 'kg'],
            ['item_name' => 'Drinking Water', 'quantity' => 15, 'unit_type' => 'bottles'],
        ],
    ]);

    $dispatchA = DispatchOrder::create([
        'created_by' => $staff->id,
        'shelter_id' => $shelterA->id,
        'status' => 'delivered',
        'delivered_at' => '2026-11-10 10:30:00',
        'notes' => 'Flood wave 1 replenishment',
    ]);
    DispatchOrderItem::create([
        'dispatch_order_id' => $dispatchA->id,
        'inventory_item_id' => $rice->id,
        'quantity' => 50,
    ]);

    // Evacuation 2 (2026-12-05) at Shelter B — ration claim + delivered hygiene kit dispatch
    EvacuationLog::create([
        'family_profile_id' => $f2->id,
        'shelter_id' => $shelterB->id,
        'checked_in_at' => '2026-12-05 09:00:00',
        'recorded_headcount' => 4,
        'ration_claimed' => true,
        'claimed_ration_items' => [
            ['item_name' => 'Hygiene Kit', 'quantity' => 4, 'unit_type' => 'kit'],
        ],
    ]);

    $dispatchB = DispatchOrder::create([
        'created_by' => $staff->id,
        'shelter_id' => $shelterB->id,
        'status' => 'delivered',
        'delivered_at' => '2026-12-05 11:00:00',
        'notes' => 'December evacuation kits',
    ]);
    DispatchOrderItem::create([
        'dispatch_order_id' => $dispatchB->id,
        'inventory_item_id' => $hygiene->id,
        'quantity' => 20,
    ]);

    // Pending (undelivered) dispatch must NOT be counted as distributed
    $pendingDispatch = DispatchOrder::create([
        'created_by' => $staff->id,
        'shelter_id' => $shelterB->id,
        'status' => 'pending',
    ]);
    DispatchOrderItem::create([
        'dispatch_order_id' => $pendingDispatch->id,
        'inventory_item_id' => $rice->id,
        'quantity' => 999,
    ]);

    return compact('admin', 'staff', 'resident', 'shelterA', 'shelterB');
}

test('supplies distributed report aggregates ration claims and delivered dispatches per shelter', function () {
    $fx = seedSupplyFixtures();

    $res = $this->actingAs($fx['staff'])->getJson('/api/reports/supplies-distributed');
    $res->assertStatus(200);
    // Total: Shelter A (10 rice + 15 water + 50 dispatched rice = 75) + Shelter B (4 hygiene + 20 dispatched hygiene = 24) = 99
    $res->assertJsonPath('data.totals.total_units_distributed', 99);
    $res->assertJsonPath('data.totals.ration_units_distributed', 29);
    $res->assertJsonPath('data.totals.dispatch_units_distributed', 70);
    $res->assertJsonPath('data.totals.total_families_served', 2);
    $res->assertJsonPath('data.totals.total_idps_served', 9);
    expect($res->json('data.by_shelter'))->toHaveCount(2);
});

test('supplies distributed report filters accurately by shelter_id, date window, and category', function () {
    $fx = seedSupplyFixtures();

    // Filter by shelter A only
    $byShelter = $this->actingAs($fx['admin'])->getJson('/api/reports/supplies-distributed?shelter_id='.$fx['shelterA']->id);
    $byShelter->assertStatus(200);
    $byShelter->assertJsonPath('data.totals.total_units_distributed', 75);
    expect($byShelter->json('data.by_shelter'))->toHaveCount(1);
    expect($byShelter->json('data.by_shelter.0.shelter_name'))->toBe('Tumaga Central School EC');

    // Filter by December evacuation period only
    $byDate = $this->actingAs($fx['admin'])->getJson('/api/reports/supplies-distributed?date_from=2026-12-01&date_to=2026-12-31');
    $byDate->assertStatus(200);
    $byDate->assertJsonPath('data.totals.total_units_distributed', 24);
    expect($byDate->json('data.by_shelter'))->toHaveCount(1);
    expect($byDate->json('data.by_shelter.0.barangay'))->toBe('Tetuan');

    // Filter by hygiene category only
    $byCategory = $this->actingAs($fx['admin'])->getJson('/api/reports/supplies-distributed?category=hygiene');
    $byCategory->assertStatus(200);
    $byCategory->assertJsonPath('data.totals.total_units_distributed', 24);
    expect($byCategory->json('data.by_item'))->toHaveCount(1);
    expect($byCategory->json('data.by_item.0.item_name'))->toBe('Hygiene Kit');
});

test('supplies distributed report returns zeroed totals for empty window and denies residents', function () {
    $fx = seedSupplyFixtures();

    $empty = $this->actingAs($fx['admin'])->getJson('/api/reports/supplies-distributed?date_from=2025-01-01&date_to=2025-01-02');
    $empty->assertStatus(200);
    $empty->assertJsonPath('data.totals.total_units_distributed', 0);
    $empty->assertJsonPath('data.totals.total_families_served', 0);
    expect($empty->json('data.by_shelter'))->toBe([]);
    expect($empty->json('data.by_item'))->toBe([]);

    $forbidden = $this->actingAs($fx['resident'])->getJson('/api/reports/supplies-distributed');
    $forbidden->assertStatus(403);
});

test('supplies distributed report returns 422 on malformed dates and tallies string NFI checklist items', function () {
    $fx = seedSupplyFixtures();

    // Malformed date returns clean 422 instead of 500
    $badDate = $this->actingAs($fx['admin'])->getJson('/api/reports/supplies-distributed?date_from=not-a-date');
    $badDate->assertStatus(422);

    // String checklist NFI items recorded by mobile scanner are included
    $r3 = User::factory()->create(['role' => 'resident']);
    $f3 = FamilyProfile::create([
        'user_id' => $r3->id,
        'headcount' => 2,
        'contact_number' => '09175553333',
        'barangay' => 'Tumaga',
        'qr_code_hash' => 'hash_sup_3',
        'transportation_mode' => 'pedestrian',
    ]);
    EvacuationLog::create([
        'family_profile_id' => $f3->id,
        'shelter_id' => $fx['shelterA']->id,
        'checked_in_at' => '2026-11-11 08:00:00',
        'recorded_headcount' => 2,
        'ration_claimed' => true,
        'nfi_items_claimed' => ['blanket_mat', 'mosquito_net'],
    ]);

    $nfiRes = $this->actingAs($fx['admin'])->getJson('/api/reports/supplies-distributed?category=nfi&shelter_id='.$fx['shelterA']->id);
    $nfiRes->assertStatus(200);
    $nfiRes->assertJsonPath('data.totals.total_units_distributed', 2);
});
