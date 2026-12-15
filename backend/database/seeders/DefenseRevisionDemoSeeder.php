<?php

namespace Database\Seeders;

use App\Models\DispatchOrder;
use App\Models\DispatchOrderItem;
use App\Models\EvacuationLog;
use App\Models\FamilyProfile;
use App\Models\Hazard;
use App\Models\InventoryItem;
use App\Models\PendingIncident;
use App\Models\Shelter;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

/**
 * Idempotent Defense Demo Seeder for Final Defense Revisions #4, #5, and #6:
 * - Backfills disaggregated Male/Female/PWD/Senior/Infant/Pregnant demographics on existing households.
 * - Seeds 1 pre-compiled multi-report flood incident + 2 unmerged reports ready for live manual merge.
 * - Seeds multi-date, multi-shelter, multi-category relief ration claims & delivered bulk dispatches.
 */
class DefenseRevisionDemoSeeder extends Seeder
{
    public function run(): void
    {
        // 1. Ensure at least 2 active shelters exist
        $shelters = Shelter::orderBy('id')->take(2)->get();
        if ($shelters->count() < 2) {
            $defaults = [
                [
                    'name' => 'Tumaga Central School Evacuation Center',
                    'barangay' => 'Tumaga',
                    'latitude' => 6.9350,
                    'longitude' => 122.0750,
                    'max_capacity' => 300,
                    'current_occupancy' => 0,
                    'status' => 'open',
                ],
                [
                    'name' => 'Tetuan Covered Court Evacuation Center',
                    'barangay' => 'Tetuan',
                    'latitude' => 6.9185,
                    'longitude' => 122.0882,
                    'max_capacity' => 250,
                    'current_occupancy' => 0,
                    'status' => 'open',
                ],
            ];
            foreach ($defaults as $def) {
                Shelter::firstOrCreate(['name' => $def['name']], $def);
            }
            $shelters = Shelter::orderBy('id')->take(2)->get();
        }

        $shelterA = $shelters[0];
        $shelterB = $shelters[1];

        // 2. Ensure at least 1 admin/staff operator exists for dispatch attribution
        $operator = User::whereIn('role', ['admin', 'lgu_staff'])->first();
        if (! $operator) {
            $operator = User::firstOrCreate(
                ['email' => 'cswdo.demo@evacroute.local'],
                [
                    'name' => 'CSWDO Logistics Officer',
                    'password' => Hash::make('password123'),
                    'role' => 'lgu_staff',
                    'operator_type' => 'logistics',
                    'status' => 'active',
                ]
            );
        }

        // 3. Revision #5: Ensure >= 3 households exist & backfill disaggregated demographics where unset (0/0)
        $demoHouseholds = [
            [
                'email' => 'santos.family@evacroute.local',
                'name' => 'Maria Santos',
                'barangay' => 'Tumaga',
                'contact_number' => '09178880001',
                'headcount' => 5,
                'head_sex' => 'female',
                'male_count' => 2,
                'female_count' => 3,
                'pwd_count' => 1,
                'senior_count' => 1,
                'infant_count' => 1,
                'pregnant_lactating_count' => 1,
            ],
            [
                'email' => 'delacruz.family@evacroute.local',
                'name' => 'Roberto Dela Cruz',
                'barangay' => 'Tetuan',
                'contact_number' => '09178880002',
                'headcount' => 4,
                'head_sex' => 'male',
                'male_count' => 2,
                'female_count' => 2,
                'pwd_count' => 1,
                'senior_count' => 0,
                'infant_count' => 0,
                'pregnant_lactating_count' => 0,
            ],
            [
                'email' => 'reyes.family@evacroute.local',
                'name' => 'Elena Reyes',
                'barangay' => 'Pasonanca',
                'contact_number' => '09178880003',
                'headcount' => 6,
                'head_sex' => 'female',
                'male_count' => 2,
                'female_count' => 4,
                'pwd_count' => 0,
                'senior_count' => 2,
                'infant_count' => 1,
                'pregnant_lactating_count' => 1,
            ],
        ];

        $seededFamilies = [];
        foreach ($demoHouseholds as $idx => $h) {
            $u = User::firstOrCreate(
                ['email' => $h['email']],
                [
                    'name' => $h['name'],
                    'password' => Hash::make('password123'),
                    'role' => 'resident',
                    'status' => 'active',
                ]
            );
            $fp = FamilyProfile::firstOrCreate(
                ['user_id' => $u->id],
                [
                    'headcount' => $h['headcount'],
                    'head_sex' => $h['head_sex'],
                    'male_count' => $h['male_count'],
                    'female_count' => $h['female_count'],
                    'pwd_count' => $h['pwd_count'],
                    'senior_count' => $h['senior_count'],
                    'infant_count' => $h['infant_count'],
                    'pregnant_lactating_count' => $h['pregnant_lactating_count'],
                    'contact_number' => $h['contact_number'],
                    'barangay' => $h['barangay'],
                    'qr_code_hash' => 'hash_demo_rev_'.($idx + 1),
                    'transportation_mode' => 'pedestrian',
                ]
            );
            $seededFamilies[] = $fp;
        }

        // Backfill any existing households that still have 0 male & 0 female after migration
        $unsetProfiles = FamilyProfile::where('male_count', 0)->where('female_count', 0)->get();
        foreach ($unsetProfiles as $i => $fp) {
            $hc = max(1, (int) $fp->headcount);
            $female = (int) ceil($hc / 2);
            $male = max(0, $hc - $female);
            $fp->update([
                'head_sex' => ($i % 2 === 0) ? 'female' : 'male',
                'male_count' => $male,
                'female_count' => $female,
                'pwd_count' => ($i % 3 === 0 && $hc >= 2) ? 1 : 0,
                'senior_count' => ($i % 2 === 0 && $hc >= 3) ? 1 : 0,
                'infant_count' => ($i % 4 === 0 && $hc >= 4) ? 1 : 0,
                'pregnant_lactating_count' => ($i % 5 === 0 && $female >= 1) ? 1 : 0,
            ]);
        }

        // 4. Revision #4: Seed 1 compiled multi-report incident + 2 merge-ready pending reports (idempotent)
        $reporter = $seededFamilies[0]->user;
        $hasCompiled = PendingIncident::where('report_count', '>=', 2)->exists();
        if (! $hasCompiled && $reporter) {
            $compiled = PendingIncident::create([
                'reported_by' => $reporter->id,
                'name' => 'Tumaga River Overflow — Bridge Approach',
                'latitude' => 6.9348,
                'longitude' => 122.0748,
                'hazard_type' => 'flood',
                'severity_level' => 'high',
                'headcount' => 1,
                'description' => 'Water breached bridge curb, knee-to-waist deep across main lane. | Barangay: Tumaga',
                'status' => 'pending',
                'report_count' => 3,
                'reporter_ids' => array_values(array_filter(array_map(fn ($f) => $f->user_id, $seededFamilies))),
                'merged_descriptions' => [
                    [
                        'reporter_id' => $seededFamilies[0]->user_id,
                        'name' => 'Tumaga River Overflow — Bridge Approach',
                        'description' => 'Ankle-deep water starting near Tumaga bridge entrance.',
                        'severity_level' => 'medium',
                        'reported_at' => now()->subMinutes(35)->toIso8601String(),
                    ],
                    [
                        'reporter_id' => $seededFamilies[1]->user_id,
                        'name' => 'Tumaga Flood Near Market',
                        'description' => 'Water rose to knee-deep; motorcycles can no longer pass safely.',
                        'severity_level' => 'medium',
                        'reported_at' => now()->subMinutes(20)->toIso8601String(),
                    ],
                    [
                        'reporter_id' => $seededFamilies[2]->user_id,
                        'name' => 'Severe Waist-Deep Flood at Tumaga Bridge',
                        'description' => 'Impassable waist-deep current blocking both lanes.',
                        'severity_level' => 'high',
                        'reported_at' => now()->subMinutes(8)->toIso8601String(),
                    ],
                ],
                'validation_status' => 'community_active',
                'geometry_type' => 'circle',
                'radius_meters' => 120,
            ]);

            $hz = Hazard::create([
                'pending_incident_id' => $compiled->id,
                'name' => $compiled->name,
                'latitude' => $compiled->latitude,
                'longitude' => $compiled->longitude,
                'radius_meters' => 120,
                'geometry_type' => 'circle',
                'hazard_type' => 'flood',
                'severity_level' => 'high',
                'reported_by' => $reporter->id,
                'is_fixed_flood_spot' => false,
                'is_active' => true,
                'origin_type' => 'resident_report',
                'barangay' => 'Tumaga',
                'disaster_category' => 'natural',
                'validation_status' => 'unverified',
                'is_validated_by_cdrrmo' => false,
            ]);
            $compiled->update(['hazard_id' => $hz->id]);

            // Two unmerged pending reports (>300m apart) ready for live manual merge in IncidentReviewQueue
            foreach ([
                ['name' => 'Guiwan Highway Drainage Overflow (East)', 'lat' => 6.9289, 'lng' => 122.0922, 'sev' => 'medium', 'brgy' => 'Guiwan'],
                ['name' => 'Guiwan Junction Road Flooding (West)', 'lat' => 6.9260, 'lng' => 122.0902, 'sev' => 'high', 'brgy' => 'Guiwan'],
            ] as $pair) {
                $inc = PendingIncident::create([
                    'reported_by' => $reporter->id,
                    'name' => $pair['name'],
                    'latitude' => $pair['lat'],
                    'longitude' => $pair['lng'],
                    'hazard_type' => 'flood',
                    'severity_level' => $pair['sev'],
                    'headcount' => 1,
                    'description' => "Standing floodwater blocking road corridor | Barangay: {$pair['brgy']}",
                    'status' => 'pending',
                    'report_count' => 1,
                    'reporter_ids' => [$reporter->id],
                    'validation_status' => 'community_active',
                    'geometry_type' => 'circle',
                    'radius_meters' => 85,
                ]);
                $hPair = Hazard::create([
                    'pending_incident_id' => $inc->id,
                    'name' => $inc->name,
                    'latitude' => $inc->latitude,
                    'longitude' => $inc->longitude,
                    'radius_meters' => 85,
                    'geometry_type' => 'circle',
                    'hazard_type' => 'flood',
                    'severity_level' => $inc->severity_level,
                    'reported_by' => $reporter->id,
                    'is_fixed_flood_spot' => false,
                    'is_active' => true,
                    'origin_type' => 'resident_report',
                    'barangay' => $pair['brgy'],
                    'disaster_category' => 'natural',
                    'validation_status' => 'unverified',
                    'is_validated_by_cdrrmo' => false,
                ]);
                $inc->update(['hazard_id' => $hPair->id]);
            }
        }

        // 5. Revision #6: Seed multi-date, multi-shelter, multi-category relief distributions (idempotent)
        $distinctSheltersWithRations = EvacuationLog::where('ration_claimed', true)
            ->distinct('shelter_id')
            ->count('shelter_id');

        if ($distinctSheltersWithRations < 2) {
            $rice = InventoryItem::firstOrCreate(
                ['item_name' => 'Family Food Pack (Rice & Canned Goods)'],
                ['total_stock' => 500, 'reserved_quantity' => 0, 'unit_type' => 'packs']
            );
            $water = InventoryItem::firstOrCreate(
                ['item_name' => 'Bottled Drinking Water (6L)'],
                ['total_stock' => 600, 'reserved_quantity' => 0, 'unit_type' => 'gallons']
            );
            $hygiene = InventoryItem::firstOrCreate(
                ['item_name' => 'Hygiene & Dignity Kit'],
                ['total_stock' => 300, 'reserved_quantity' => 0, 'unit_type' => 'kits']
            );
            $medical = InventoryItem::firstOrCreate(
                ['item_name' => 'First Aid & Medicine Kit'],
                ['total_stock' => 200, 'reserved_quantity' => 0, 'unit_type' => 'kits']
            );
            $blanket = InventoryItem::firstOrCreate(
                ['item_name' => 'Thermal Blanket & Sleeping Mat'],
                ['total_stock' => 250, 'reserved_quantity' => 0, 'unit_type' => 'sets']
            );

            // Evacuation Wave 1 (10 days ago) at Shelter A — checked out historical evacuation
            EvacuationLog::create([
                'family_profile_id' => $seededFamilies[0]->id,
                'shelter_id' => $shelterA->id,
                'checked_in_at' => now()->subDays(10)->setTime(8, 30),
                'checked_out_at' => now()->subDays(8)->setTime(14, 0),
                'recorded_headcount' => $seededFamilies[0]->headcount,
                'actual_headcount' => $seededFamilies[0]->headcount,
                'ration_claimed' => true,
                'claimed_ration_items' => [
                    ['item_name' => $rice->item_name, 'quantity' => 2, 'unit_type' => 'packs'],
                    ['item_name' => $water->item_name, 'quantity' => 5, 'unit_type' => 'gallons'],
                    ['item_name' => $hygiene->item_name, 'quantity' => 3, 'unit_type' => 'kits'],
                ],
                'nfi_items_claimed' => ['blanket_mat', 'mosquito_net'],
            ]);

            $dispatchA = DispatchOrder::create([
                'created_by' => $operator->id,
                'shelter_id' => $shelterA->id,
                'status' => 'delivered',
                'departed_at' => now()->subDays(10)->setTime(9, 0),
                'delivered_at' => now()->subDays(10)->setTime(10, 15),
                'notes' => 'Defense Demo — Wave 1 Flood Replenishment',
            ]);
            DispatchOrderItem::create(['dispatch_order_id' => $dispatchA->id, 'inventory_item_id' => $rice->id, 'quantity' => 40]);
            DispatchOrderItem::create(['dispatch_order_id' => $dispatchA->id, 'inventory_item_id' => $water->id, 'quantity' => 60]);

            // Evacuation Wave 2 (Yesterday — Active) at Shelter B — ensures active IDP demographics in SitRep too!
            EvacuationLog::create([
                'family_profile_id' => $seededFamilies[1]->id,
                'shelter_id' => $shelterB->id,
                'checked_in_at' => now()->subDay()->setTime(9, 15),
                'recorded_headcount' => $seededFamilies[1]->headcount,
                'actual_headcount' => $seededFamilies[1]->headcount,
                'ration_claimed' => true,
                'claimed_ration_items' => [
                    ['item_name' => $rice->item_name, 'quantity' => 2, 'unit_type' => 'packs'],
                    ['item_name' => $medical->item_name, 'quantity' => 1, 'unit_type' => 'kits'],
                    ['item_name' => $blanket->item_name, 'quantity' => 2, 'unit_type' => 'sets'],
                ],
            ]);

            EvacuationLog::create([
                'family_profile_id' => $seededFamilies[2]->id,
                'shelter_id' => $shelterA->id,
                'checked_in_at' => now()->subHours(6),
                'recorded_headcount' => $seededFamilies[2]->headcount,
                'actual_headcount' => $seededFamilies[2]->headcount,
                'ration_claimed' => true,
                'claimed_ration_items' => [
                    ['item_name' => $hygiene->item_name, 'quantity' => 4, 'unit_type' => 'kits'],
                    ['item_name' => $medical->item_name, 'quantity' => 2, 'unit_type' => 'kits'],
                ],
            ]);

            $dispatchB = DispatchOrder::create([
                'created_by' => $operator->id,
                'shelter_id' => $shelterB->id,
                'status' => 'delivered',
                'departed_at' => now()->subDay()->setTime(10, 0),
                'delivered_at' => now()->subDay()->setTime(11, 30),
                'notes' => 'Defense Demo — Wave 2 Hygiene & Medical Kits',
            ]);
            DispatchOrderItem::create(['dispatch_order_id' => $dispatchB->id, 'inventory_item_id' => $hygiene->id, 'quantity' => 25]);
            DispatchOrderItem::create(['dispatch_order_id' => $dispatchB->id, 'inventory_item_id' => $medical->id, 'quantity' => 15]);
        }
    }
}
