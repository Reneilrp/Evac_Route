<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\BroadcastAlert;
use App\Models\DispatchOrder;
use App\Models\EvacuationLog;
use App\Models\FamilyProfile;
use App\Models\Hazard;
use App\Models\InventoryItem;
use App\Models\PendingIncident;
use App\Models\RescueMission;
use App\Models\RescueUnit;
use App\Models\Setting;
use App\Models\Shelter;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class SitRepController extends Controller
{
    /**
     * Generate an aggregated NDRRMC / DROMIC Disaster Situation Report (SitRep).
     * Route: GET /api/reports/sitrep
     */
    public function index(Request $request)
    {
        // 1. Emergency Setting & Metadata
        $settings = Setting::all()->pluck('value', 'key');
        $isEmergencyActive = filter_var($settings->get('master_emergency_active', true), FILTER_VALIDATE_BOOLEAN);
        $emergencyTitle = $settings->get('active_emergency_title', 'ACTIVE EMERGENCY DISASTER RESPONSE MODE');
        $disasterType = $settings->get('active_disaster_type', 'all');

        // 2. Incident & Hazard Overview
        $activeHazards = Hazard::where('is_active', true)->get();
        $pendingIncidentsCount = PendingIncident::where('status', 'pending')->count();
        $verifiedIncidentsCount = PendingIncident::where('status', 'approved')->count();
        $totalIncidentsCount = PendingIncident::count();

        // 3. Affected Population & Evacuees
        $totalRegisteredFamilies = FamilyProfile::count();
        $totalIndividuals = FamilyProfile::sum('headcount') ?: 0;

        // Currently evacuated families (inside active evacuation centers)
        $activeEvacLogs = EvacuationLog::with('familyProfile', 'shelter')
            ->whereNull('checked_out_at')
            ->get();
        
        $evacuatedFamiliesCount = $activeEvacLogs->count();
        $evacuatedIndividualsCount = $activeEvacLogs->sum(function ($log) {
            return $log->recorded_headcount ?? $log->familyProfile?->headcount ?? 1;
        });

        // Disaggregated demographics for currently checked-in IDPs (DROMIC / CSWDO standard)
        $populationDemographics = [
            'male_count' => (int) $activeEvacLogs->sum(fn ($log) => (int) ($log->familyProfile?->male_count ?? 0)),
            'female_count' => (int) $activeEvacLogs->sum(fn ($log) => (int) ($log->familyProfile?->female_count ?? 0)),
            'pwd_count' => (int) $activeEvacLogs->sum(fn ($log) => (int) ($log->familyProfile?->pwd_count ?? 0)),
            'senior_count' => (int) $activeEvacLogs->sum(fn ($log) => (int) ($log->familyProfile?->senior_count ?? 0)),
            'infant_count' => (int) $activeEvacLogs->sum(fn ($log) => (int) ($log->familyProfile?->infant_count ?? 0)),
            'pregnant_lactating_count' => (int) $activeEvacLogs->sum(fn ($log) => (int) ($log->familyProfile?->pregnant_lactating_count ?? 0)),
            'households_with_pwd' => $activeEvacLogs->filter(fn ($log) => (int) ($log->familyProfile?->pwd_count ?? 0) > 0)->count(),
        ];

        // 4. Shelter Capacity & CCCM
        $shelters = Shelter::all();
        $totalShelterCapacity = $shelters->sum('max_capacity');
        $totalCurrentOccupancy = $shelters->sum('current_occupancy');
        $activeSheltersCount = $shelters->where('status', 'open')->count();
        $fullSheltersCount = $shelters->where('status', 'full')->count();
        
        $capacityUtilization = $totalShelterCapacity > 0
            ? round(($totalCurrentOccupancy / $totalShelterCapacity) * 100, 1)
            : 0;

        // Breakdown by Barangay
        $barangayBreakdown = Shelter::select(
            'barangay',
            DB::raw('COUNT(id) as total_shelters'),
            DB::raw('SUM(current_occupancy) as idps_inside'),
            DB::raw('SUM(current_occupancy) as evacuees_inside'),
            DB::raw('SUM(max_capacity) as capacity')
        )
            ->groupBy('barangay')
            ->orderBy('idps_inside', 'desc')
            ->get();

        // 5. Search, Rescue, and Retrieval (SRR) Operations
        $rescueUnits = RescueUnit::with('crewMembers')->get();
        $totalUnits = $rescueUnits->count();
        $dispatchedUnits = $rescueUnits->where('status', 'dispatched')->count();
        $standbyUnits = $rescueUnits->where('status', 'standby')->count();

        $missions = RescueMission::all();
        $totalMissions = $missions->count();
        $ongoingMissions = $missions->whereIn('status', ['dispatched', 'in_progress'])->count();
        $completedMissions = $missions->where('status', 'completed')->count();
        $rescuedIndividuals = $missions->where('status', 'completed')->sum('rescued_count') ?: 0;

        // 6. Food & Non-Food Items (FNFI) Relief Logistics
        $inventoryItems = InventoryItem::all();
        $totalStockItems = $inventoryItems->count();
        $criticalStockItems = $inventoryItems->where('current_stock', '<=', 100)->count();

        $dispatchOrders = DispatchOrder::all();
        $totalDispatches = $dispatchOrders->count();
        $completedDispatches = $dispatchOrders->where('status', 'delivered')->count();
        $inTransitDispatches = $dispatchOrders->where('status', 'in_transit')->count();

        $totalReliefClaims = EvacuationLog::where('ration_claimed', true)->count();

        // 7. Recent Broadcast Warnings
        $recentAlerts = BroadcastAlert::orderBy('created_at', 'desc')->take(3)->get();

        return response()->json([
            'status' => 'success',
            'data' => [
                'meta' => [
                    'report_title' => 'SITUATION REPORT (SitRep) & DROMIC CONSOLIDATED OVERVIEW',
                    'lgu_name' => 'City Government of Zamboanga',
                    'council' => 'City Disaster Risk Reduction & Management Council (CDRRMC)',
                    'prepared_by' => auth()->user()->name ?? 'System Administrator',
                    'prepared_by_role' => auth()->user()->role ?? 'admin',
                    'generated_at' => now()->toDateTimeString(),
                    'master_emergency_active' => $isEmergencyActive,
                    'emergency_title' => $emergencyTitle,
                    'disaster_focus' => $disasterType,
                ],
                'hazards_summary' => [
                    'active_hazards_count' => $activeHazards->count(),
                    'verified_incidents' => $verifiedIncidentsCount,
                    'pending_incidents' => $pendingIncidentsCount,
                    'total_incidents' => $totalIncidentsCount,
                    'recent_alerts' => $recentAlerts,
                ],
                'population_summary' => [
                    'total_registered_families' => $totalRegisteredFamilies,
                    'total_registered_individuals' => $totalIndividuals,
                    'evacuated_families_inside_ec' => $evacuatedFamiliesCount,
                    'evacuated_individuals_inside_ec' => $evacuatedIndividualsCount,
                ],
                'population_demographics' => $populationDemographics,
                'cccm_summary' => [
                    'active_evacuation_centers' => $activeSheltersCount,
                    'full_evacuation_centers' => $fullSheltersCount,
                    'total_shelters' => $shelters->count(),
                    'total_capacity' => $totalShelterCapacity,
                    'current_occupancy' => $totalCurrentOccupancy,
                    'utilization_rate_pct' => $capacityUtilization,
                    'barangay_breakdown' => $barangayBreakdown,
                ],
                'srr_summary' => [
                    'total_rescue_units' => $totalUnits,
                    'dispatched_units' => $dispatchedUnits,
                    'standby_units' => $standbyUnits,
                    'total_missions' => $totalMissions,
                    'ongoing_missions' => $ongoingMissions,
                    'completed_missions' => $completedMissions,
                    'rescued_individuals' => $rescuedIndividuals,
                ],
                'relief_summary' => [
                    'total_stock_commodities' => $totalStockItems,
                    'low_stock_alerts' => $criticalStockItems,
                    'total_dispatch_orders' => $totalDispatches,
                    'completed_dispatches' => $completedDispatches,
                    'in_transit_dispatches' => $inTransitDispatches,
                    'relief_rations_claimed' => $totalReliefClaims,
                ],
            ],
        ]);
    }

    /**
     * Filterable report of exact relief supplies distributed per evacuation window, shelter, barangay, and supply category.
     * Combines family QR ration claims (EvacuationLog) and delivered bulk warehouse dispatches (DispatchOrder).
     * Route: GET /api/reports/supplies-distributed  (role:admin,lgu_staff)
     */
    public function suppliesDistributed(Request $request)
    {
        $validated = $request->validate([
            'shelter_id' => 'nullable|integer|min:1',
            'barangay' => 'nullable|string|max:120',
            'date_from' => 'nullable|date',
            'date_to' => 'nullable|date|after_or_equal:date_from',
            'category' => 'nullable|in:all,food,water,hygiene,medical,nfi',
            'source' => 'nullable|in:all,ration_claims,dispatches',
            'search' => 'nullable|string|max:120',
        ]);

        $shelterId = isset($validated['shelter_id']) ? (int) $validated['shelter_id'] : null;
        $barangay = trim((string) ($validated['barangay'] ?? ''));
        $dateFrom = ! empty($validated['date_from']) ? Carbon::parse($validated['date_from'])->startOfDay() : null;
        $dateTo = ! empty($validated['date_to']) ? Carbon::parse($validated['date_to'])->endOfDay() : null;
        $categoryFilter = strtolower(trim((string) ($validated['category'] ?? 'all')));
        $sourceFilter = strtolower(trim((string) ($validated['source'] ?? 'all')));
        $search = strtolower(trim((string) ($validated['search'] ?? '')));

        $shelterBuckets = [];
        $itemBuckets = [];
        $totalRationUnits = 0;
        $totalDispatchUnits = 0;

        $ensureShelter = function (?Shelter $shelter, int $sid) use (&$shelterBuckets) {
            if (! isset($shelterBuckets[$sid])) {
                $shelterBuckets[$sid] = [
                    'shelter_id' => $sid,
                    'shelter_name' => $shelter?->name ?? "Shelter #{$sid}",
                    'barangay' => $shelter?->barangay ?? 'Unspecified',
                    'families_served' => 0,
                    'idps_served' => 0,
                    'total_units_distributed' => 0,
                    'ration_units' => 0,
                    'dispatch_units' => 0,
                    '_family_ids' => [],
                    '_items' => [],
                ];
            }
        };

        $addSupplyItem = function (int $sid, ?Shelter $shelter, string $itemName, string $unitType, int $qty, string $source) use (
            &$shelterBuckets,
            &$itemBuckets,
            &$totalRationUnits,
            &$totalDispatchUnits,
            $ensureShelter,
            $categoryFilter,
            $search
        ) {
            if ($qty <= 0) {
                return false;
            }
            $cleanName = trim($itemName) !== '' ? trim($itemName) : 'Relief Supply';
            $category = $this->classifySupplyCategory($cleanName);

            if ($categoryFilter !== '' && $categoryFilter !== 'all' && $category !== $categoryFilter) {
                return false;
            }
            if ($search !== '' && ! str_contains(strtolower($cleanName), $search)) {
                return false;
            }

            $ensureShelter($shelter, $sid);
            $itemKey = strtolower($cleanName).'|'.strtolower(trim($unitType));

            if (! isset($shelterBuckets[$sid]['_items'][$itemKey])) {
                $shelterBuckets[$sid]['_items'][$itemKey] = [
                    'item_name' => $cleanName,
                    'unit_type' => $unitType,
                    'category' => $category,
                    'ration_qty' => 0,
                    'dispatch_qty' => 0,
                    'total_qty' => 0,
                ];
            }

            if (! isset($itemBuckets[$itemKey])) {
                $itemBuckets[$itemKey] = [
                    'item_name' => $cleanName,
                    'unit_type' => $unitType,
                    'category' => $category,
                    'ration_qty' => 0,
                    'dispatch_qty' => 0,
                    'total_qty' => 0,
                    '_shelters' => [],
                ];
            }

            if ($source === 'ration') {
                $shelterBuckets[$sid]['_items'][$itemKey]['ration_qty'] += $qty;
                $shelterBuckets[$sid]['ration_units'] += $qty;
                $itemBuckets[$itemKey]['ration_qty'] += $qty;
                $totalRationUnits += $qty;
            } else {
                $shelterBuckets[$sid]['_items'][$itemKey]['dispatch_qty'] += $qty;
                $shelterBuckets[$sid]['dispatch_units'] += $qty;
                $itemBuckets[$itemKey]['dispatch_qty'] += $qty;
                $totalDispatchUnits += $qty;
            }

            $shelterBuckets[$sid]['_items'][$itemKey]['total_qty'] += $qty;
            $shelterBuckets[$sid]['total_units_distributed'] += $qty;
            $itemBuckets[$itemKey]['total_qty'] += $qty;
            $itemBuckets[$itemKey]['_shelters'][$sid] = true;

            return true;
        };

        // 1. Aggregate per-family QR ration claims (EvacuationLog)
        if ($sourceFilter === 'all' || $sourceFilter === 'ration_claims') {
            $logQuery = EvacuationLog::with(['shelter', 'familyProfile'])
                ->where('ration_claimed', true);

            if ($shelterId) {
                $logQuery->where('shelter_id', $shelterId);
            }
            if ($barangay !== '') {
                $logQuery->whereHas('shelter', fn ($q) => $q->where('barangay', $barangay));
            }
            if ($dateFrom) {
                $logQuery->where('checked_in_at', '>=', $dateFrom);
            }
            if ($dateTo) {
                $logQuery->where('checked_in_at', '<=', $dateTo);
            }

            foreach ($logQuery->get() as $log) {
                $sid = (int) $log->shelter_id;
                $claimed = is_array($log->claimed_ration_items) ? $log->claimed_ration_items : [];
                $nfi = is_array($log->nfi_items_claimed) ? $log->nfi_items_claimed : [];
                $allClaimed = array_merge($claimed, $nfi);

                $matchedAnyItem = false;
                foreach ($allClaimed as $item) {
                    if (is_string($item) && trim($item) !== '') {
                        $label = ucwords(str_replace(['_', '-'], ' ', trim($item)));
                        if ($addSupplyItem($sid, $log->shelter, $label, 'kit', 1, 'ration')) {
                            $matchedAnyItem = true;
                        }
                        continue;
                    }
                    if (! is_array($item)) {
                        continue;
                    }
                    $name = (string) ($item['item_name'] ?? $item['name'] ?? '');
                    $unit = (string) ($item['unit_type'] ?? $item['unit'] ?? '');
                    $qty = (int) ($item['quantity'] ?? $item['qty'] ?? 0);
                    if ($addSupplyItem($sid, $log->shelter, $name, $unit, $qty, 'ration')) {
                        $matchedAnyItem = true;
                    }
                }

                if ($matchedAnyItem) {
                    $famKey = $log->family_profile_id ? 'fam_'.$log->family_profile_id : 'log_'.$log->id;
                    if (! isset($shelterBuckets[$sid]['_family_ids'][$famKey])) {
                        $shelterBuckets[$sid]['_family_ids'][$famKey] = true;
                        $shelterBuckets[$sid]['families_served'] += 1;
                        $shelterBuckets[$sid]['idps_served'] += (int) ($log->actual_headcount ?? $log->recorded_headcount ?? $log->familyProfile?->headcount ?? 1);
                    }
                }
            }
        }

        // 2. Aggregate delivered warehouse bulk dispatches (DispatchOrder)
        if ($sourceFilter === 'all' || $sourceFilter === 'dispatches') {
            $dispatchQuery = DispatchOrder::with(['shelter', 'items.inventoryItem'])
                ->where('status', 'delivered');

            if ($shelterId) {
                $dispatchQuery->where('shelter_id', $shelterId);
            }
            if ($barangay !== '') {
                $dispatchQuery->whereHas('shelter', fn ($q) => $q->where('barangay', $barangay));
            }
            if ($dateFrom) {
                $dispatchQuery->where(function ($q) use ($dateFrom) {
                    $q->where('delivered_at', '>=', $dateFrom)
                        ->orWhere(function ($q2) use ($dateFrom) {
                            $q2->whereNull('delivered_at')->where('updated_at', '>=', $dateFrom);
                        });
                });
            }
            if ($dateTo) {
                $dispatchQuery->where(function ($q) use ($dateTo) {
                    $q->where('delivered_at', '<=', $dateTo)
                        ->orWhere(function ($q2) use ($dateTo) {
                            $q2->whereNull('delivered_at')->where('updated_at', '<=', $dateTo);
                        });
                });
            }

            foreach ($dispatchQuery->get() as $order) {
                $sid = (int) $order->shelter_id;
                foreach ($order->items as $line) {
                    $inv = $line->inventoryItem;
                    $name = (string) ($inv?->item_name ?? "Item #{$line->inventory_item_id}");
                    $unit = (string) ($inv?->unit_type ?? 'units');
                    $qty = (int) ($line->quantity ?? 0);
                    $addSupplyItem($sid, $order->shelter, $name, $unit, $qty, 'dispatch');
                }
            }
        }

        $byShelter = collect($shelterBuckets)
            ->map(function ($bucket) {
                $items = array_values($bucket['_items']);
                usort($items, fn ($a, $b) => $b['total_qty'] <=> $a['total_qty']);
                unset($bucket['_items'], $bucket['_family_ids']);
                $bucket['items'] = $items;

                return $bucket;
            })
            ->sortByDesc('total_units_distributed')
            ->values()
            ->all();

        $byItem = collect($itemBuckets)
            ->map(function ($bucket) {
                $bucket['shelters_count'] = count($bucket['_shelters']);
                unset($bucket['_shelters']);

                return $bucket;
            })
            ->sortByDesc('total_qty')
            ->values()
            ->all();

        $totalFamiliesServed = array_sum(array_column($byShelter, 'families_served'));
        $totalIdpsServed = array_sum(array_column($byShelter, 'idps_served'));

        return response()->json([
            'status' => 'success',
            'data' => [
                'filters' => [
                    'shelter_id' => $shelterId,
                    'barangay' => $barangay !== '' ? $barangay : null,
                    'date_from' => $dateFrom?->toDateString(),
                    'date_to' => $dateTo?->toDateString(),
                    'category' => $categoryFilter !== '' ? $categoryFilter : 'all',
                    'source' => $sourceFilter !== '' ? $sourceFilter : 'all',
                ],
                'totals' => [
                    'total_units_distributed' => $totalRationUnits + $totalDispatchUnits,
                    'ration_units_distributed' => $totalRationUnits,
                    'dispatch_units_distributed' => $totalDispatchUnits,
                    'total_families_served' => $totalFamiliesServed,
                    'total_idps_served' => $totalIdpsServed,
                    'total_shelters_served' => count($byShelter),
                    'unique_supply_items' => count($byItem),
                ],
                'by_shelter' => $byShelter,
                'by_item' => $byItem,
            ],
        ]);
    }

    private function classifySupplyCategory(string $itemName): string
    {
        $n = strtolower($itemName);
        if (preg_match('/water|bottle|gallon|hydrat|purif/', $n)) {
            return 'water';
        }
        if (preg_match('/rice|food|canned|sardine|noodle|milk|biscuit|bread|coffee|sugar|meal|pack/', $n)) {
            return 'food';
        }
        if (preg_match('/hygiene|dignity|soap|sanitary|napkin|diaper|tooth|shampoo|towel|tissue/', $n)) {
            return 'hygiene';
        }
        if (preg_match('/med|first aid|paracetamol|vitamin|mask|alcohol|bandage|antiseptic|ors/', $n)) {
            return 'medical';
        }

        return 'nfi';
    }
}
