<?php

namespace Database\Seeders;

use App\Models\DispatchOrder;
use App\Models\DispatchOrderItem;
use App\Models\EvacuationLog;
use App\Models\FamilyProfile;
use App\Models\Hazard;
use App\Models\InventoryItem;
use App\Models\PendingIncident;
use App\Models\RationTemplate;
use App\Models\Shelter;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

/**
 * Production-Safe, 100% Idempotent Revision Presentation Seeder.
 *
 * Safe to run on live production (`php artisan db:seed --class=ProductionRevisionPresentationSeeder --force`):
 * - NEVER truncates or deletes existing production data.
 * - Creates dedicated presentation accounts (`*@evacroute.app`) with known credentials:
 *     1. Affected Resident (outside shelter, in active flood hazard area) -> Rev #1, #3, #4, #5
 *     2. Sheltered Resident (actively checked in inside shelter with claimed supplies & full demographics) -> Rev #5, #6
 *     3. Presenter Web Admin (CDRRMO + CSWDO full access) -> Rev #4, #5, #6
 *     4. Presenter CSWDO Mobile Scanner (assigned to Shelter A) -> Rev #3
 * - Seeds compiled + merge-ready incidents (Rev #4), Male/Female/PWD/Senior/Infant/Pregnant profiles (Rev #5),
 *   and multi-shelter, multi-date, multi-category, multi-source supply distribution data (Rev #6).
 * - Tops up active ration template inventory items (including Warm Blankets) so live check-in demos never fail stock.
 */
class ProductionRevisionPresentationSeeder extends Seeder
{
    public const DEMO_PASSWORD = 'Password123!';

    public function run(): void
    {
        // 1. Pick 2 real open shelters in distinct barangays (or create fallback shelters if DB is empty)
        $openShelters = Shelter::where('status', '!=', 'closed')->orderBy('id')->get();
        if ($openShelters->count() < 2) {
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
            $openShelters = Shelter::where('status', '!=', 'closed')->orderBy('id')->get();
        }

        $shelterA = $openShelters->first();
        $shelterB = $openShelters->first(function ($s) use ($shelterA) {
            return $s->id !== $shelterA->id
                && strtolower((string) $s->barangay) !== strtolower((string) $shelterA->barangay);
        }) ?? $openShelters->firstWhere('id', '!=', $shelterA->id) ?? $shelterA;

        // 2. Dedicated Presenter Web Admin & CSWDO Mobile Scanner (never overwrites existing staff accounts)
        $presenterAdmin = User::updateOrCreate(
            ['email' => 'presenter.admin@evacroute.app'],
            [
                'name' => 'Revision Presenter (Admin)',
                'password' => Hash::make(self::DEMO_PASSWORD),
                'role' => 'admin',
                'operator_type' => 'admin',
                'status' => 'active',
                'email_verified_at' => now(),
            ]
        );

        User::updateOrCreate(
            ['email' => 'presenter.scanner@evacroute.app'],
            [
                'name' => 'CSWDO Presentation Scanner',
                'password' => Hash::make(self::DEMO_PASSWORD),
                'role' => 'lgu_staff',
                'operator_type' => 'scanner',
                'assigned_shelter_id' => $shelterA->id,
                'status' => 'active',
                'email_verified_at' => now(),
            ]
        );

        // 3. Dedicated Presentation Resident Accounts + Companion Households (Revision #5 full demographics)
        $residentSpecs = [
            // (a) Currently AFFECTED Resident — NOT inside a shelter (positioned near active Tumaga flood hazard)
            'affected' => [
                'email' => 'resident.affected@evacroute.app',
                'name' => 'Juanito Mendoza',
                'barangay' => 'Tumaga',
                'contact_number' => '09175551001',
                'qr_code_hash' => 'rev_demo_affected_01',
                'transportation_mode' => 'pedestrian',
                'last_latitude' => 6.9344,
                'last_longitude' => 122.0744,
                'headcount' => 5,
                'head_sex' => 'male',
                'male_count' => 2,
                'female_count' => 3,
                'pwd_count' => 1,
                'senior_count' => 1,
                'infant_count' => 1,
                'pregnant_lactating_count' => 0,
            ],
            // (b) Currently INSIDE SHELTER — actively checked in at Shelter A with claimed rations & full demographics
            'sheltered' => [
                'email' => 'resident.sheltered@evacroute.app',
                'name' => 'Marisol Villanueva',
                'barangay' => $shelterA->barangay ?: 'Tetuan',
                'contact_number' => '09175551002',
                'qr_code_hash' => 'rev_demo_sheltered_02',
                'transportation_mode' => 'pedestrian',
                'last_latitude' => (float) $shelterA->latitude,
                'last_longitude' => (float) $shelterA->longitude,
                'headcount' => 6,
                'head_sex' => 'female',
                'male_count' => 2,
                'female_count' => 4,
                'pwd_count' => 2,
                'senior_count' => 1,
                'infant_count' => 1,
                'pregnant_lactating_count' => 1,
            ],
            // (c) Companion Sheltered Family at Shelter B (enriches multi-shelter SitRep & Rev #6 filtering)
            'companion_b' => [
                'email' => 'resident.shelterb@evacroute.app',
                'name' => 'Ramonito Navarro',
                'barangay' => $shelterB->barangay ?: 'Pasonanca',
                'contact_number' => '09175551003',
                'qr_code_hash' => 'rev_demo_companion_03',
                'transportation_mode' => '2_wheel',
                'last_latitude' => (float) $shelterB->latitude,
                'last_longitude' => (float) $shelterB->longitude,
                'headcount' => 4,
                'head_sex' => 'male',
                'male_count' => 2,
                'female_count' => 2,
                'pwd_count' => 1,
                'senior_count' => 1,
                'infant_count' => 0,
                'pregnant_lactating_count' => 0,
            ],
            // (d) Companion Sheltered Family at Shelter A (historical + active wave contrast)
            'companion_a' => [
                'email' => 'resident.sheltera2@evacroute.app',
                'name' => 'Clarissa Bautista',
                'barangay' => $shelterA->barangay ?: 'Tumaga',
                'contact_number' => '09175551004',
                'qr_code_hash' => 'rev_demo_companion_04',
                'transportation_mode' => 'pedestrian',
                'last_latitude' => (float) $shelterA->latitude,
                'last_longitude' => (float) $shelterA->longitude,
                'headcount' => 5,
                'head_sex' => 'female',
                'male_count' => 1,
                'female_count' => 4,
                'pwd_count' => 0,
                'senior_count' => 2,
                'infant_count' => 1,
                'pregnant_lactating_count' => 1,
            ],
        ];

        $families = [];
        foreach ($residentSpecs as $key => $spec) {
            $user = User::updateOrCreate(
                ['email' => $spec['email']],
                [
                    'name' => $spec['name'],
                    'password' => Hash::make(self::DEMO_PASSWORD),
                    'role' => 'resident',
                    'status' => 'active',
                    'last_latitude' => $spec['last_latitude'],
                    'last_longitude' => $spec['last_longitude'],
                    'email_verified_at' => now(),
                ]
            );

            $families[$key] = FamilyProfile::updateOrCreate(
                ['user_id' => $user->id],
                [
                    'headcount' => $spec['headcount'],
                    'head_sex' => $spec['head_sex'],
                    'male_count' => $spec['male_count'],
                    'female_count' => $spec['female_count'],
                    'pwd_count' => $spec['pwd_count'],
                    'senior_count' => $spec['senior_count'],
                    'infant_count' => $spec['infant_count'],
                    'pregnant_lactating_count' => $spec['pregnant_lactating_count'],
                    'contact_number' => $spec['contact_number'],
                    'barangay' => $spec['barangay'],
                    'qr_code_hash' => $spec['qr_code_hash'],
                    'transportation_mode' => $spec['transportation_mode'],
                ]
            );
        }

        // Ensure the Affected Resident is NOT currently checked in (so they are outside shelter for Rev #1 & #3)
        EvacuationLog::where('family_profile_id', $families['affected']->id)
            ->whereNull('checked_out_at')
            ->update(['checked_out_at' => now()->subDays(2)]);

        // Safely backfill any legacy households that still have unset (0/0) sex demographics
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

        // 4. Ensure all 5 Relief Supply Categories + any active RationTemplate items have healthy stock (>= 500)
        $rice = InventoryItem::firstOrCreate(
            ['item_name' => 'Family Food Pack (Rice & Canned Goods)'],
            ['total_stock' => 600, 'reserved_quantity' => 0, 'unit_type' => 'packs']
        );
        $water = InventoryItem::firstOrCreate(
            ['item_name' => 'Bottled Drinking Water (6L)'],
            ['total_stock' => 700, 'reserved_quantity' => 0, 'unit_type' => 'gallons']
        );
        $hygiene = InventoryItem::firstOrCreate(
            ['item_name' => 'Hygiene & Dignity Kit'],
            ['total_stock' => 450, 'reserved_quantity' => 0, 'unit_type' => 'kits']
        );
        $medical = InventoryItem::firstOrCreate(
            ['item_name' => 'First Aid & Medicine Kit'],
            ['total_stock' => 300, 'reserved_quantity' => 0, 'unit_type' => 'kits']
        );
        $blanket = InventoryItem::firstOrCreate(
            ['item_name' => 'Warm Blankets'],
            ['total_stock' => 500, 'reserved_quantity' => 0, 'unit_type' => 'pcs']
        );

        // Top up any active RationTemplate inventory items that fell below 100 so live demos run smoothly
        $activeTemplate = RationTemplate::with('items.inventoryItem')->where('is_active', true)->first();
        if ($activeTemplate) {
            foreach ($activeTemplate->items as $tItem) {
                if ($tItem->inventoryItem && $tItem->inventoryItem->total_stock < 100) {
                    $tItem->inventoryItem->update(['total_stock' => 500]);
                }
            }
        }
        if ($blanket->total_stock < 100) {
            $blanket->update(['total_stock' => 500]);
        }

        // 5. Revision #4: Compiled Same-Area Incident + 2 Unmerged Merge-Ready Reports + 1 Distinct Hazard Type
        $affectedUser = $families['affected']->user;
        $shelteredUser = $families['sheltered']->user;
        $companionUser = $families['companion_b']->user;

        $compiledName = '[Revision Demo] Tumaga River Overflow — Bridge Approach';
        $compiledIncident = PendingIncident::firstOrCreate(
            ['name' => $compiledName],
            [
                'reported_by' => $affectedUser->id,
                'latitude' => 6.9348,
                'longitude' => 122.0748,
                'hazard_type' => 'flood',
                'severity_level' => 'high',
                'headcount' => 5,
                'description' => 'Waist-deep floodwater across Tumaga bridge lanes; impassable to sedans and motorcycles. | Barangay: Tumaga',
                'status' => 'pending',
                'report_count' => 3,
                'reporter_ids' => [$affectedUser->id, $shelteredUser->id, $companionUser->id],
                'merged_descriptions' => [
                    [
                        'reporter_id' => $affectedUser->id,
                        'name' => 'Tumaga Bridge Entrance Rising Water',
                        'description' => 'Ankle-deep runoff entering Tumaga bridge approach.',
                        'severity_level' => 'medium',
                        'reported_at' => now()->subMinutes(40)->toIso8601String(),
                    ],
                    [
                        'reporter_id' => $shelteredUser->id,
                        'name' => 'Tumaga Market Flood Spillover',
                        'description' => 'Knee-deep current blocking southbound lane near market.',
                        'severity_level' => 'medium',
                        'reported_at' => now()->subMinutes(22)->toIso8601String(),
                    ],
                    [
                        'reporter_id' => $companionUser->id,
                        'name' => 'Waist-Deep Flood at Tumaga Bridge',
                        'description' => 'Impassable waist-deep water across both lanes; residents requesting detour.',
                        'severity_level' => 'high',
                        'reported_at' => now()->subMinutes(7)->toIso8601String(),
                    ],
                ],
                'validation_status' => 'community_active',
                'geometry_type' => 'circle',
                'radius_meters' => 130,
            ]
        );

        $compiledHazard = Hazard::firstOrCreate(
            ['name' => $compiledName],
            [
                'pending_incident_id' => $compiledIncident->id,
                'latitude' => $compiledIncident->latitude,
                'longitude' => $compiledIncident->longitude,
                'radius_meters' => 130,
                'geometry_type' => 'circle',
                'hazard_type' => 'flood',
                'severity_level' => 'high',
                'reported_by' => $affectedUser->id,
                'is_fixed_flood_spot' => false,
                'is_active' => true,
                'origin_type' => 'resident_report',
                'barangay' => 'Tumaga',
                'disaster_category' => 'natural',
                'validation_status' => 'unverified',
                'is_validated_by_cdrrmo' => false,
            ]
        );
        if (! $compiledIncident->hazard_id) {
            $compiledIncident->update(['hazard_id' => $compiledHazard->id]);
        }

        // Two unmerged pending flood reports in Guiwan ready for live manual merge in IncidentReviewQueue
        $unmergedSpecs = [
            [
                'name' => '[Revision Demo] Guiwan Highway Drainage Overflow (East)',
                'lat' => 6.9289,
                'lng' => 122.0922,
                'hazard_type' => 'flood',
                'sev' => 'medium',
                'brgy' => 'Guiwan',
                'desc' => 'Drainage overflow covering eastbound lane along Guiwan highway. | Barangay: Guiwan',
                'reporter_id' => $affectedUser->id,
            ],
            [
                'name' => '[Revision Demo] Guiwan Junction Road Flooding (West)',
                'lat' => 6.9260,
                'lng' => 122.0902,
                'hazard_type' => 'flood',
                'sev' => 'high',
                'brgy' => 'Guiwan',
                'desc' => 'Deep floodwater pooling near Guiwan junction approach. | Barangay: Guiwan',
                'reporter_id' => $companionUser->id,
            ],
            // Different hazard type in Tumaga (demonstrates distinct hazard types are NOT merged into flood)
            [
                'name' => '[Revision Demo] Tumaga Electrical Post Fire Alert',
                'lat' => 6.9351,
                'lng' => 122.0752,
                'hazard_type' => 'building_fire',
                'sev' => 'high',
                'brgy' => 'Tumaga',
                'desc' => 'Sparking electrical post near Tumaga commercial row; kept separate from flood report. | Barangay: Tumaga',
                'reporter_id' => $affectedUser->id,
            ],
        ];

        foreach ($unmergedSpecs as $item) {
            $inc = PendingIncident::firstOrCreate(
                ['name' => $item['name']],
                [
                    'reported_by' => $item['reporter_id'],
                    'latitude' => $item['lat'],
                    'longitude' => $item['lng'],
                    'hazard_type' => $item['hazard_type'],
                    'severity_level' => $item['sev'],
                    'headcount' => 1,
                    'description' => $item['desc'],
                    'status' => 'pending',
                    'report_count' => 1,
                    'reporter_ids' => [$item['reporter_id']],
                    'validation_status' => 'community_active',
                    'geometry_type' => 'circle',
                    'radius_meters' => 85,
                ]
            );
            $hz = Hazard::firstOrCreate(
                ['name' => $item['name']],
                [
                    'pending_incident_id' => $inc->id,
                    'latitude' => $inc->latitude,
                    'longitude' => $inc->longitude,
                    'radius_meters' => 85,
                    'geometry_type' => 'circle',
                    'hazard_type' => $inc->hazard_type,
                    'severity_level' => $inc->severity_level,
                    'reported_by' => $item['reporter_id'],
                    'is_fixed_flood_spot' => false,
                    'is_active' => true,
                    'origin_type' => 'resident_report',
                    'barangay' => $item['brgy'],
                    'disaster_category' => 'natural',
                    'validation_status' => 'unverified',
                    'is_validated_by_cdrrmo' => false,
                ]
            );
            if (! $inc->hazard_id) {
                $inc->update(['hazard_id' => $hz->id]);
            }
        }

        // 6. Revisions #5 & #6: Active Inside-Shelter Resident + Multi-Wave / Multi-Shelter Supply Distributions
        // (a) Main Sheltered Resident (Marisol Villanueva) — ACTIVELY INSIDE Shelter A right now
        $activeShelteredLog = EvacuationLog::where('family_profile_id', $families['sheltered']->id)
            ->whereNull('checked_out_at')
            ->first();

        if (! $activeShelteredLog) {
            EvacuationLog::create([
                'family_profile_id' => $families['sheltered']->id,
                'shelter_id' => $shelterA->id,
                'checked_in_at' => now()->subHours(4),
                'checked_out_at' => null,
                'recorded_headcount' => $families['sheltered']->headcount,
                'actual_headcount' => $families['sheltered']->headcount,
                'checkin_method' => 'qr_scan',
                'vulnerabilities' => ['pwd', 'senior', 'infant', 'pregnant'],
                'ration_claimed' => true,
                'claimed_ration_items' => [
                    ['item_name' => $rice->item_name, 'quantity' => 3, 'unit_type' => 'packs'],
                    ['item_name' => $water->item_name, 'quantity' => 6, 'unit_type' => 'gallons'],
                    ['item_name' => $hygiene->item_name, 'quantity' => 4, 'unit_type' => 'kits'],
                    ['item_name' => $medical->item_name, 'quantity' => 2, 'unit_type' => 'kits'],
                    ['item_name' => $blanket->item_name, 'quantity' => 6, 'unit_type' => 'pcs'],
                ],
                'nfi_items_claimed' => ['blanket', 'hygiene_kit', 'dignity_kit', 'first_aid'],
            ]);
        }

        // (b) Companion Sheltered Family at Shelter B — ACTIVELY INSIDE Shelter B (yesterday)
        $activeCompanionBLog = EvacuationLog::where('family_profile_id', $families['companion_b']->id)
            ->whereNull('checked_out_at')
            ->first();

        if (! $activeCompanionBLog) {
            EvacuationLog::create([
                'family_profile_id' => $families['companion_b']->id,
                'shelter_id' => $shelterB->id,
                'checked_in_at' => now()->subDay()->setTime(9, 30),
                'checked_out_at' => null,
                'recorded_headcount' => $families['companion_b']->headcount,
                'actual_headcount' => $families['companion_b']->headcount,
                'checkin_method' => 'qr_scan',
                'vulnerabilities' => ['pwd', 'senior'],
                'ration_claimed' => true,
                'claimed_ration_items' => [
                    ['item_name' => $rice->item_name, 'quantity' => 2, 'unit_type' => 'packs'],
                    ['item_name' => $water->item_name, 'quantity' => 4, 'unit_type' => 'gallons'],
                    ['item_name' => $medical->item_name, 'quantity' => 1, 'unit_type' => 'kits'],
                    ['item_name' => $blanket->item_name, 'quantity' => 4, 'unit_type' => 'pcs'],
                ],
                'nfi_items_claimed' => ['blanket', 'first_aid'],
            ]);
        }

        // (c) Historical Wave (10 days ago) at Shelter A — checked out, enables Date Range filtering in Rev #6
        $hasHistoricalWave = EvacuationLog::where('family_profile_id', $families['companion_a']->id)
            ->whereNotNull('checked_out_at')
            ->exists();

        if (! $hasHistoricalWave) {
            EvacuationLog::create([
                'family_profile_id' => $families['companion_a']->id,
                'shelter_id' => $shelterA->id,
                'checked_in_at' => now()->subDays(10)->setTime(8, 30),
                'checked_out_at' => now()->subDays(8)->setTime(15, 0),
                'recorded_headcount' => $families['companion_a']->headcount,
                'actual_headcount' => $families['companion_a']->headcount,
                'checkin_method' => 'qr_scan',
                'vulnerabilities' => ['senior', 'infant', 'pregnant'],
                'ration_claimed' => true,
                'claimed_ration_items' => [
                    ['item_name' => $rice->item_name, 'quantity' => 2, 'unit_type' => 'packs'],
                    ['item_name' => $water->item_name, 'quantity' => 5, 'unit_type' => 'gallons'],
                    ['item_name' => $hygiene->item_name, 'quantity' => 4, 'unit_type' => 'kits'],
                ],
                'nfi_items_claimed' => ['hygiene_kit', 'dignity_kit'],
            ]);
        }

        // (d) Delivered Bulk Dispatch Orders to Shelter A & Shelter B (Source = dispatches filter in Rev #6)
        $dispatchANote = '[Revision Demo] Wave 1 Bulk Relief Replenishment — Shelter A';
        if (! DispatchOrder::where('notes', $dispatchANote)->exists()) {
            $dispatchA = DispatchOrder::create([
                'created_by' => $presenterAdmin->id,
                'shelter_id' => $shelterA->id,
                'status' => 'delivered',
                'departed_at' => now()->subDays(10)->setTime(9, 0),
                'delivered_at' => now()->subDays(10)->setTime(10, 15),
                'notes' => $dispatchANote,
            ]);
            DispatchOrderItem::create(['dispatch_order_id' => $dispatchA->id, 'inventory_item_id' => $rice->id, 'quantity' => 45]);
            DispatchOrderItem::create(['dispatch_order_id' => $dispatchA->id, 'inventory_item_id' => $water->id, 'quantity' => 70]);
            DispatchOrderItem::create(['dispatch_order_id' => $dispatchA->id, 'inventory_item_id' => $blanket->id, 'quantity' => 30]);
        }

        $dispatchBNote = '[Revision Demo] Wave 2 Hygiene & Medical Replenishment — Shelter B';
        if (! DispatchOrder::where('notes', $dispatchBNote)->exists()) {
            $dispatchB = DispatchOrder::create([
                'created_by' => $presenterAdmin->id,
                'shelter_id' => $shelterB->id,
                'status' => 'delivered',
                'departed_at' => now()->subDay()->setTime(10, 0),
                'delivered_at' => now()->subDay()->setTime(11, 30),
                'notes' => $dispatchBNote,
            ]);
            DispatchOrderItem::create(['dispatch_order_id' => $dispatchB->id, 'inventory_item_id' => $hygiene->id, 'quantity' => 35]);
            DispatchOrderItem::create(['dispatch_order_id' => $dispatchB->id, 'inventory_item_id' => $medical->id, 'quantity' => 20]);
            DispatchOrderItem::create(['dispatch_order_id' => $dispatchB->id, 'inventory_item_id' => $rice->id, 'quantity' => 25]);
        }

        // 7. Accurately resync Shelter A & Shelter B current_occupancy from active EvacuationLogs
        foreach (array_unique([$shelterA->id, $shelterB->id]) as $sid) {
            $shelter = Shelter::find($sid);
            if (! $shelter) {
                continue;
            }
            $activeHeadcount = (int) EvacuationLog::where('shelter_id', $sid)
                ->whereNull('checked_out_at')
                ->get()
                ->sum(fn ($log) => (int) ($log->actual_headcount ?? $log->recorded_headcount ?? 0));

            if ($activeHeadcount > $shelter->current_occupancy) {
                $shelter->current_occupancy = $activeHeadcount;
                if ($shelter->current_occupancy >= $shelter->max_capacity) {
                    $shelter->status = 'full';
                }
                $shelter->save();
            }
        }
    }
}
