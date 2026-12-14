<?php

namespace App\Http\Controllers\Api;

use App\Events\ShelterStatusUpdated;
use App\Http\Controllers\Controller;
use App\Models\EvacuationLog;
use App\Models\FamilyProfile;
use App\Models\InventoryItem;
use App\Models\RationTemplate;
use App\Models\Shelter;
use App\Models\User;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class CheckInController extends Controller
{
    /**
     * Inspect and verify IDP QR Code before completing intake (Anti-Duplication & Headcount check)
     * Route: POST /api/shelters/{shelter_id}/verify-qr
     */
    public function verifyQrToken(Request $request, $shelter_id)
    {
        $request->validate([
            'qr_code_hash' => 'required|string',
        ]);

        try {
            $family = FamilyProfile::verifyTotpPayload($request->qr_code_hash, false);
            $family->load('user');

            $shelter = Shelter::findOrFail($shelter_id);

            // Check if active log exists
            $activeLog = EvacuationLog::where('family_profile_id', $family->id)
                ->whereNull('checked_out_at')
                ->with('shelter')
                ->first();

            // Anti-duplication check: Did this IDP family claim rations today?
            $todayClaim = EvacuationLog::where('family_profile_id', $family->id)
                ->whereDate('created_at', today())
                ->where('ration_claimed', true)
                ->with('shelter')
                ->first();

            $hasClaimed = ($todayClaim !== null);
            $duplicateWarning = null;
            if ($hasClaimed) {
                $claimShelterName = $todayClaim->shelter?->name ?? 'Another Evacuation Facility';
                $claimTime = $todayClaim->created_at ? $todayClaim->created_at->format('h:i A') : 'earlier today';
                $duplicateWarning = "⚠️ DUPLICATE CLAIM WARNING: This IDP household has already claimed relief rations today at {$claimShelterName} ({$claimTime}). Verify before re-issuing!";
            }

            return response()->json([
                'status' => 'success',
                'data' => [
                    'family_id' => $family->id,
                    'family_name' => $family->family_name ?? $family->user?->name ?? 'IDP Family',
                    'contact_number' => $family->contact_number ?? 'N/A',
                    'barangay' => $family->barangay ?? 'N/A',
                    'recorded_headcount' => (int) $family->headcount,
                    'active_checked_in' => $activeLog !== null,
                    'active_shelter' => $activeLog?->shelter?->name,
                    'has_claimed' => $hasClaimed,
                    'is_duplicate_claim' => $hasClaimed,
                    'duplicate_warning' => $duplicateWarning,
                    'previous_claim' => $todayClaim ? [
                        'shelter' => $todayClaim->shelter?->name,
                        'claimed_at' => $todayClaim->created_at?->toIso8601String(),
                        'items' => $todayClaim->claimed_ration_items,
                    ] : null,
                ],
            ]);
        } catch (\Exception $e) {
            return response()->json([
                'status' => 'error',
                'message' => $e->getMessage(),
            ], 400);
        }
    }

    /**
     * Handle resident arrival, capacity updates, and inventory deduction.
     * Route: POST /api/shelters/{shelter_id}/check-in
     */
    public function processCheckIn(Request $request, $shelter_id)
    {
        $request->validate([
            'qr_code_hash' => 'required|string',
        ]);

        try {
            // Start the Database Transaction with 5 retry attempts for high concurrency
            $result = DB::transaction(function () use ($request, $shelter_id) {

                $isOfflineSync = $request->boolean('is_offline_sync') || $request->filled('client_scan_uuid');
                $family = FamilyProfile::verifyTotpPayload($request->qr_code_hash, true, $isOfflineSync);

                // Check if they are already checked into a shelter
                $activeLog = EvacuationLog::where('family_profile_id', $family->id)
                    ->whereNull('checked_out_at')
                    ->lockForUpdate()
                    ->first();

                // Gather shelter IDs involved and lock them in sorted order to prevent deadlocks
                $shelterIds = collect([$shelter_id]);
                if ($activeLog) {
                    $shelterIds->push($activeLog->shelter_id);
                }
                $sortedShelterIds = $shelterIds->unique()->sort()->toArray();

                $lockedShelters = Shelter::lockForUpdate()
                    ->whereIn('id', $sortedShelterIds)
                    ->get()
                    ->keyBy('id');

                $shelter = $lockedShelters->get($shelter_id);
                if (! $shelter) {
                    throw new ModelNotFoundException('Shelter not found.');
                }

                if ($activeLog) {
                    // Check if they are checked into the CURRENT shelter
                    if ($activeLog->shelter_id == $shelter_id) {
                        // Guard offline-synced or explicitly check-in-scoped scans against duplicate check-in / accidental checkout
                        if (
                            $request->boolean('is_offline_sync')
                            || $request->filled('client_scan_uuid')
                            || $request->input('action') === 'checkin'
                        ) {
                            return [
                                'action' => 'duplicate_blocked',
                                'is_duplicate_scan' => true,
                                'shelter' => $shelter,
                                'log' => $activeLog,
                                'message' => 'Duplicate offline scan ignored: IDP household is already checked into this shelter.',
                            ];
                        }

                        // Perform explicit toggle checkout
                        $shelter->current_occupancy -= $activeLog->recorded_headcount;
                        if ($shelter->current_occupancy < 0) {
                            $shelter->current_occupancy = 0;
                        }
                        if ($shelter->status === 'full' && $shelter->current_occupancy < $shelter->max_capacity) {
                            $shelter->status = 'open';
                        }
                        $shelter->save();
                        $this->safeBroadcast(new ShelterStatusUpdated($shelter));

                        $activeLog->checked_out_at = now();
                        $activeLog->save();

                        return [
                            'action' => 'checkout',
                            'shelter' => $shelter,
                            'log' => $activeLog,
                            'message' => 'Resident checked out successfully.',
                        ];
                    } else {
                        // Transfer shelter! Check out from old shelter first.
                        $oldShelter = $lockedShelters->get($activeLog->shelter_id);
                        if ($oldShelter) {
                            $oldShelter->current_occupancy -= $activeLog->recorded_headcount;
                            if ($oldShelter->current_occupancy < 0) {
                                $oldShelter->current_occupancy = 0;
                            }
                            if ($oldShelter->status === 'full' && $oldShelter->current_occupancy < $oldShelter->max_capacity) {
                                $oldShelter->status = 'open';
                            }
                            $oldShelter->save();
                            $this->safeBroadcast(new ShelterStatusUpdated($oldShelter));
                        }

                        $activeLog->checked_out_at = now();
                        $activeLog->save();

                        // Now check in to the new shelter (Emergency Overflow Allowed - REV-04)
                        $shelter->current_occupancy += $family->headcount;
                        if ($shelter->current_occupancy >= $shelter->max_capacity) {
                            $shelter->status = 'full';
                        }
                        $shelter->save();
                        $this->safeBroadcast(new ShelterStatusUpdated($shelter));

                        // Allocate rations (Eager loaded & locked in sorted order to prevent deadlocks)
                        $activeRation = RationTemplate::with('items.inventoryItem')->where('is_active', true)->first();
                        $claimedItems = null;
                        if ($activeRation && $activeRation->items->isNotEmpty()) {
                            $inventoryItemIds = $activeRation->items->pluck('inventory_item_id')->unique()->sort()->toArray();
                            $inventoryItems = InventoryItem::lockForUpdate()->whereIn('id', $inventoryItemIds)->get()->keyBy('id');
                            $claimedItems = [];

                            foreach ($activeRation->items as $rationItem) {
                                if ($rationItem->allocation_type === 'per_family') {
                                    $multiplier = 1;
                                } elseif ($rationItem->allocation_type === 'per_female') {
                                    $femaleCount = $family->resolveFemaleRationCount((int) $family->headcount);
                                    $multiplier = max(1, $femaleCount);
                                } else {
                                    $multiplier = max(1, (int) $family->headcount);
                                }
                                $totalDeduction = $rationItem->quantity_per_head * $multiplier;
                                $inventory = $inventoryItems->get($rationItem->inventory_item_id);

                                if ($inventory && $inventory->total_stock >= $totalDeduction) {
                                    $inventory->decrement('total_stock', $totalDeduction);
                                } else {
                                    $itemName = $inventory ? $inventory->item_name : 'Unknown Item';
                                    throw new \Exception("Insufficient inventory stock for {$itemName}.");
                                }

                                $claimedItems[] = [
                                    'item_name' => $inventory ? $inventory->item_name : 'Unknown Item',
                                    'quantity' => $totalDeduction,
                                    'unit_type' => $inventory ? $inventory->unit_type : '',
                                ];
                            }
                        }

                        $newLog = EvacuationLog::create([
                            'family_profile_id' => $family->id,
                            'shelter_id' => $shelter->id,
                            'recorded_headcount' => $family->headcount,
                            'ration_claimed' => $activeRation !== null,
                            'checked_in_at' => now(),
                            'claimed_ration_items' => $claimedItems,
                        ]);

                        $todayClaim = EvacuationLog::where('family_profile_id', $family->id)
                            ->whereDate('created_at', today())
                            ->where('ration_claimed', true)
                            ->where('id', '!=', $newLog->id)
                            ->with('shelter')
                            ->first();

                        $hasClaimed = ($todayClaim !== null);
                        $duplicateWarning = null;
                        if ($hasClaimed) {
                            $claimShelterName = $todayClaim->shelter?->name ?? 'Previous Shelter';
                            $claimTime = $todayClaim->created_at ? $todayClaim->created_at->format('h:i A') : 'earlier today';
                            $duplicateWarning = "⚠️ DUPLICATE CLAIM WARNING: This IDP household already claimed rations today at {$claimShelterName} ({$claimTime}).";
                        }

                        return [
                            'action' => 'transfer',
                            'shelter' => $shelter,
                            'log' => $newLog,
                            'has_claimed' => $hasClaimed,
                            'is_duplicate_claim' => $hasClaimed,
                            'duplicate_warning' => $duplicateWarning,
                            'idp_headcount' => (int) $family->headcount,
                            'ration_applied' => $activeRation ? $activeRation->name : 'No active ration template.',
                            'message' => $duplicateWarning ? $duplicateWarning : 'Resident transferred and checked in.',
                        ];
                    }
                }

                // DEDUPLICATION (REV-06): Check if temporary walk-in record exists at same shelter today
                $matchingWalkInLog = EvacuationLog::where('shelter_id', $shelter_id)
                    ->whereNull('checked_out_at')
                    ->whereHas('familyProfile.user', function ($q) use ($family) {
                        $q->where('email', 'LIKE', 'walkin_%')
                            ->where(function ($sub) use ($family) {
                                $sub->where('name', 'LIKE', '%'.$family->family_name.'%')
                                    ->orWhere('name', 'LIKE', '%'.($family->user?->name ?? 'N/A').'%');
                            });
                    })
                    ->lockForUpdate()
                    ->first();

                $mergedWalkIn = false;
                if ($matchingWalkInLog) {
                    $tempHeadcount = $matchingWalkInLog->recorded_headcount;
                    $matchingWalkInLog->checked_out_at = now();
                    $matchingWalkInLog->save();

                    // Adjust shelter occupancy to remove temp walk-in headcount before adding registered family
                    $shelter->current_occupancy = max(0, $shelter->current_occupancy - $tempHeadcount);
                    $mergedWalkIn = true;
                }

                $actualInput = $request->input('actual_headcount');
                $effectiveHeadcount = $actualInput !== null ? max(1, (int) $actualInput) : (int) $family->headcount;

                // Self-healing activation (auto-activates standby facility on confirmed evacuee arrival)
                if ($shelter->activation_status === 'standby') {
                    $shelter->activation_status = 'open';
                    $shelter->activation_trigger = 'influx_auto';
                    $shelter->activated_at = now();
                }

                // Update Shelter Occupancy with effective headcount (Emergency Overflow Allowed - REV-04)
                $shelter->current_occupancy += $effectiveHeadcount;

                // Set status to full if capacity is met or exceeded
                if ($shelter->current_occupancy >= $shelter->max_capacity) {
                    $shelter->status = 'full';
                }
                $shelter->save();
                $this->safeBroadcast(new ShelterStatusUpdated($shelter));

                $isOverflow = $shelter->current_occupancy > $shelter->max_capacity;
                $overflowCount = max(0, $shelter->current_occupancy - $shelter->max_capacity);
                $msg = $isOverflow
                    ? "Check-in recorded under EMERGENCY OVERFLOW (+{$overflowCount} occupants over capacity)."
                    : ($mergedWalkIn ? 'Official profile verified. Merged temporary walk-in record to prevent duplicate occupancy.' : 'Check-in successful.');

                // Find the currently active LGU ration template
                $activeRation = RationTemplate::with('items.inventoryItem')->where('is_active', true)->first();
                $claimedItems = null;

                if ($activeRation && $activeRation->items->isNotEmpty()) {
                    $inventoryItemIds = $activeRation->items->pluck('inventory_item_id')->unique()->sort()->toArray();
                    $inventoryItems = InventoryItem::lockForUpdate()->whereIn('id', $inventoryItemIds)->get()->keyBy('id');
                    $claimedItems = [];

                    foreach ($activeRation->items as $rationItem) {
                        // Math: Quantity per person * Actual Headcount (or 1 if per-family pack, or female count)
                        if ($rationItem->allocation_type === 'per_family') {
                            $multiplier = 1;
                        } elseif ($rationItem->allocation_type === 'per_female') {
                            $femaleCount = $family->resolveFemaleRationCount($effectiveHeadcount);
                            $multiplier = max(1, $femaleCount);
                        } else {
                            $multiplier = $effectiveHeadcount;
                        }
                        $totalDeduction = $rationItem->quantity_per_head * $multiplier;

                        // Deduct from main CSWDO inventory
                        $inventory = $inventoryItems->get($rationItem->inventory_item_id);
                        if ($inventory && $inventory->total_stock >= $totalDeduction) {
                            $inventory->decrement('total_stock', $totalDeduction);
                        } else {
                            $itemName = $inventory ? $inventory->item_name : 'Unknown Item';
                            throw new \Exception("Insufficient inventory stock for {$itemName}.");
                        }

                        $claimedItems[] = [
                            'item_name' => $inventory ? $inventory->item_name : 'Unknown Item',
                            'quantity' => $totalDeduction,
                            'unit_type' => $inventory ? $inventory->unit_type : '',
                        ];
                    }
                }

                // Anti-duplication check (CDRRMO Standard): Verify if household already claimed rations today
                $todayClaim = EvacuationLog::where('family_profile_id', $family->id)
                    ->whereDate('created_at', today())
                    ->where('ration_claimed', true)
                    ->with('shelter')
                    ->first();

                $hasClaimed = ($todayClaim !== null);
                $duplicateWarning = null;
                if ($hasClaimed) {
                    $claimShelterName = $todayClaim->shelter?->name ?? 'Another Evacuation Facility';
                    $claimTime = $todayClaim->created_at ? $todayClaim->created_at->format('h:i A') : 'earlier today';
                    $duplicateWarning = "⚠️ DUPLICATE CLAIM WARNING: This IDP household has already claimed relief rations today at {$claimShelterName} ({$claimTime}).";
                }

                $claimedNfiItems = $request->input('claimed_nfi_items', $request->input('nfi_items', []));

                // Create the Evacuation Log (Audit Trail)
                $log = EvacuationLog::create([
                    'family_profile_id' => $family->id,
                    'shelter_id' => $shelter->id,
                    'recorded_headcount' => $family->headcount,
                    'actual_headcount' => $effectiveHeadcount,
                    'ration_claimed' => $activeRation !== null, // Only true when a template was applied
                    'is_duplicate_claim_warning' => $hasClaimed,
                    'nfi_items_claimed' => $claimedNfiItems,
                    'checked_in_at' => now(),
                    'claimed_ration_items' => $claimedItems,
                ]);

                return [
                    'action' => 'checkin',
                    'shelter' => $shelter,
                    'log' => $log,
                    'has_claimed' => $hasClaimed,
                    'is_duplicate_claim' => $hasClaimed,
                    'duplicate_warning' => $duplicateWarning,
                    'idp_headcount' => $effectiveHeadcount,
                    'nfi_items_claimed' => $claimedNfiItems,
                    'ration_applied' => $activeRation ? $activeRation->name : 'No active ration template.',
                    'message' => $duplicateWarning ? $duplicateWarning : $msg,
                ];
            }, 5);

            // Return Success Payload to Frontend
            return response()->json([
                'status' => 'success',
                'message' => $result['message'],
                'data' => $result,
            ], 200);

        } catch (\Exception $e) {
            if ($e->getMessage() === 'Shelter has insufficient capacity.' || $e->getMessage() === 'Target shelter has insufficient capacity.') {
                Shelter::where('id', $shelter_id)->update(['status' => 'full']);
            }

            // If ANYTHING fails, the DB rolls back and returns this error
            return response()->json([
                'status' => 'error',
                'message' => $e->getMessage(),
            ], 400);
        }
    }

    /**
     * Handle rapid on-the-spot registration & check-in for unregistered walk-in evacuees (REV-05).
     * Route: POST /api/shelters/{shelter_id}/rapid-check-in
     */
    public function rapidCheckIn(Request $request, $shelter_id)
    {
        // Support both 'name' and 'family_name' seamlessly across Mobile and Web clients
        if (! $request->has('name') && $request->has('family_name')) {
            $request->merge(['name' => $request->family_name]);
        }
        if (! $request->has('family_name') && $request->has('name')) {
            $request->merge(['family_name' => $request->name]);
        }

        $request->validate([
            'name' => 'required|string|max:255',
            'headcount' => 'required|integer|min:1',
            'barangay' => 'required|string|max:255',
            'contact_number' => 'nullable|string|max:50',
            'vulnerabilities' => 'nullable|array',
        ]);

        try {
            $result = DB::transaction(function () use ($request, $shelter_id) {
                // 1. Create User & Family Profile on-the-fly
                $email = 'walkin_'.time().'_'.rand(1000, 9999).'@evacroute.local';
                $user = User::create([
                    'name' => $request->name,
                    'email' => $email,
                    'password' => bcrypt('walkin_password_'.time()),
                    'role' => 'resident',
                    'status' => 'active',
                ]);

                $qrHash = 'WALKIN_'.strtoupper(bin2hex(random_bytes(8)));

                $family = FamilyProfile::create([
                    'user_id' => $user->id,
                    'headcount' => $request->headcount,
                    'contact_number' => $request->contact_number ?? 'N/A',
                    'barangay' => $request->barangay,
                    'qr_code_hash' => $qrHash,
                    'transportation_mode' => 'pedestrian',
                ]);

                // 2. Lock shelter and process occupancy increment + Emergency Overflow
                $shelter = Shelter::lockForUpdate()->findOrFail($shelter_id);

                // Self-healing activation (auto-activates standby facility on confirmed walk-in arrival)
                if ($shelter->activation_status === 'standby') {
                    $shelter->activation_status = 'open';
                    $shelter->activation_trigger = 'influx_auto';
                    $shelter->activated_at = now();
                }

                $shelter->current_occupancy += $family->headcount;

                if ($shelter->current_occupancy >= $shelter->max_capacity) {
                    $shelter->status = 'full';
                }
                $shelter->save();
                $this->safeBroadcast(new ShelterStatusUpdated($shelter));

                // Generate temporary sequential voucher (e.g. VCH-TET-0042)
                $initials = strtoupper(substr($shelter->barangay ?: $shelter->name, 0, 3));
                $countToday = EvacuationLog::where('shelter_id', $shelter->id)->whereDate('created_at', today())->count() + 1;
                $voucher = sprintf('VCH-%s-%04d', $initials, $countToday);

                $isOverflow = $shelter->current_occupancy > $shelter->max_capacity;
                $overflowCount = max(0, $shelter->current_occupancy - $shelter->max_capacity);
                $msg = $isOverflow
                    ? "Walk-in registered & checked in under EMERGENCY OVERFLOW (+{$overflowCount} occupants). Voucher: {$voucher}."
                    : "Walk-in registered & checked in successfully. Voucher: {$voucher}.";

                // 3. Allocate Rations
                $activeRation = RationTemplate::with('items.inventoryItem')->where('is_active', true)->first();
                $claimedItems = null;

                if ($activeRation && $activeRation->items->isNotEmpty()) {
                    $inventoryItemIds = $activeRation->items->pluck('inventory_item_id')->unique()->sort()->toArray();
                    $inventoryItems = InventoryItem::lockForUpdate()->whereIn('id', $inventoryItemIds)->get()->keyBy('id');
                    $claimedItems = [];

                    foreach ($activeRation->items as $rationItem) {
                        $multiplier = ($rationItem->allocation_type === 'per_family') ? 1 : max(1, (int) $family->headcount);
                        $totalDeduction = $rationItem->quantity_per_head * $multiplier;
                        $inventory = $inventoryItems->get($rationItem->inventory_item_id);

                        if ($inventory && $inventory->total_stock >= $totalDeduction) {
                            $inventory->decrement('total_stock', $totalDeduction);
                        } else {
                            $itemName = $inventory ? $inventory->item_name : 'Unknown Item';
                            throw new \Exception("Insufficient inventory stock for {$itemName}.");
                        }

                        $claimedItems[] = [
                            'item_name' => $inventory ? $inventory->item_name : 'Unknown Item',
                            'quantity' => $totalDeduction,
                            'unit_type' => $inventory ? $inventory->unit_type : '',
                        ];
                    }
                }

                // 4. Create Evacuation Log
                $log = EvacuationLog::create([
                    'family_profile_id' => $family->id,
                    'shelter_id' => $shelter->id,
                    'recorded_headcount' => $family->headcount,
                    'actual_headcount' => $family->headcount,
                    'checkin_method' => 'walk_in_manual',
                    'walk_in_voucher' => $voucher,
                    'vulnerabilities' => $request->vulnerabilities ?? [],
                    'ration_claimed' => $activeRation !== null,
                    'checked_in_at' => now(),
                    'claimed_ration_items' => $claimedItems,
                ]);

                return [
                    'action' => 'rapid_checkin',
                    'shelter' => $shelter,
                    'family' => $family,
                    'log' => $log,
                    'voucher' => $voucher,
                    'ration_applied' => $activeRation ? $activeRation->name : 'No active ration template.',
                    'message' => $msg,
                    'generated_qr_hash' => $qrHash,
                ];
            }, 5);

            return response()->json([
                'status' => 'success',
                'message' => $result['message'],
                'data' => $result,
            ], 200);

        } catch (\Exception $e) {
            return response()->json([
                'status' => 'error',
                'message' => $e->getMessage(),
            ], 400);
        }
    }

    public function processCheckOut(Request $request, $shelter_id)
    {
        $request->validate([
            'qr_code_hash' => 'required|string',
        ]);

        try {
            $result = DB::transaction(function () use ($request) {
                $family = FamilyProfile::verifyTotpPayload($request->qr_code_hash, true);
                $activeLog = EvacuationLog::where('family_profile_id', $family->id)
                    ->whereNull('checked_out_at')
                    ->lockForUpdate()
                    ->firstOrFail();

                $shelter = Shelter::lockForUpdate()->findOrFail($activeLog->shelter_id);
                $shelter->current_occupancy -= $activeLog->recorded_headcount;
                if ($shelter->current_occupancy < 0) {
                    $shelter->current_occupancy = 0;
                }
                if ($shelter->status === 'full' && $shelter->current_occupancy < $shelter->max_capacity) {
                    $shelter->status = 'open';
                }
                $shelter->save();

                $activeLog->checked_out_at = now();
                $activeLog->save();

                return [
                    'shelter' => $shelter,
                    'log' => $activeLog,
                ];
            }, 5);

            return response()->json([
                'status' => 'success',
                'message' => 'Check-out successful.',
                'data' => $result,
            ], 200);
        } catch (\Exception $e) {
            return response()->json([
                'status' => 'error',
                'message' => $e->getMessage(),
            ], 400);
        }
    }

    public function manualCheckOut(Request $request, $id)
    {
        try {
            $result = DB::transaction(function () use ($id) {
                $log = EvacuationLog::whereNull('checked_out_at')->findOrFail($id);
                $shelter = Shelter::lockForUpdate()->findOrFail($log->shelter_id);

                $shelter->current_occupancy -= $log->recorded_headcount;
                if ($shelter->current_occupancy < 0) {
                    $shelter->current_occupancy = 0;
                }
                if ($shelter->status === 'full' && $shelter->current_occupancy < $shelter->max_capacity) {
                    $shelter->status = 'open';
                }
                $shelter->save();

                $log->checked_out_at = now();
                $log->save();

                return [
                    'shelter' => $shelter,
                    'log' => $log,
                ];
            }, 5);

            return response()->json([
                'status' => 'success',
                'message' => 'Manual check-out successful.',
                'data' => $result,
            ], 200);
        } catch (\Exception $e) {
            return response()->json([
                'status' => 'error',
                'message' => $e->getMessage(),
            ], 400);
        }
    }

    /**
     * Retrieve paginated evacuation logs for the admin audit trail.
     * Route: GET /api/evacuation-logs
     */
    public function getLogs(Request $request)
    {
        $search = $request->query('search');
        $status = $request->query('status');
        $ration = $request->query('ration');
        $shelterId = $request->query('shelter_id');

        $query = EvacuationLog::with(['familyProfile.user', 'shelter']);

        if ($search) {
            $query->where(function ($q) use ($search) {
                $q->whereHas('familyProfile.user', function ($uq) use ($search) {
                    $uq->where('name', 'like', "%{$search}%");
                })
                    ->orWhereHas('shelter', function ($sq) use ($search) {
                        $sq->where('name', 'like', "%{$search}%");
                    })
                    ->orWhereHas('familyProfile', function ($fq) use ($search) {
                        $fq->where('qr_code_hash', 'like', "%{$search}%");
                    });
            });
        }

        if ($shelterId) {
            $query->where('shelter_id', $shelterId);
        }

        if ($status === 'active') {
            $query->whereNull('checked_out_at');
        } elseif ($status === 'checked_out') {
            $query->whereNotNull('checked_out_at');
        }

        if ($ration === 'claimed') {
            $query->where('ration_claimed', true);
        } elseif ($ration === 'unclaimed') {
            $query->where('ration_claimed', false);
        }

        if ($request->filled('from_date')) {
            $query->whereDate('checked_in_at', '>=', $request->query('from_date'));
        }

        if ($request->filled('to_date')) {
            $query->whereDate('checked_in_at', '<=', $request->query('to_date'));
        }

        if ($request->has('archived')) {
            if ($request->boolean('archived')) {
                $query->whereNotNull('archived_at');
            } else {
                $query->whereNull('archived_at');
            }
        }

        $logs = $query->orderBy('checked_in_at', 'desc')->paginate(50);

        return response()->json([
            'status' => 'success',
            'data' => $logs,
        ], 200);
    }

    /**
     * Automated Geofence Check-In for residents within shelter proximity.
     * Route: POST /api/shelters/{shelter_id}/geofence-checkin
     */
    public function geofenceCheckIn(Request $request, $shelter_id)
    {
        $validated = $request->validate([
            'latitude' => 'required|numeric|between:-90,90',
            'longitude' => 'required|numeric|between:-180,180',
        ]);

        $user = $request->user();
        $family = $user ? $user->familyProfile : null;

        if (!$family) {
            return response()->json([
                'status' => 'error',
                'message' => 'Family profile not found for this resident account.',
            ], 404);
        }

        $shelter = Shelter::findOrFail($shelter_id);

        // Server-side Haversine distance calculation
        $latFrom = deg2rad($validated['latitude']);
        $lonFrom = deg2rad($validated['longitude']);
        $latTo = deg2rad($shelter->latitude);
        $lonTo = deg2rad($shelter->longitude);

        $latDelta = $latTo - $latFrom;
        $lonDelta = $lonTo - $lonFrom;

        $angle = 2 * asin(sqrt(pow(sin($latDelta / 2), 2) +
            cos($latFrom) * cos($latTo) * pow(sin($lonDelta / 2), 2)));
        $distanceMeters = $angle * 6371000;

        // Allow up to 100 meters (accounting for urban GPS drift in heavy storms)
        if ($distanceMeters > 100) {
            return response()->json([
                'status' => 'error',
                'message' => "You are outside the geofence perimeter for {$shelter->name} (" . round($distanceMeters) . "m away). Geofence check-in requires being within 100m.",
                'distance_meters' => round($distanceMeters),
            ], 422);
        }

        try {
            $result = DB::transaction(function () use ($family, $shelter_id, $validated, $distanceMeters) {
                // Check if already checked in anywhere
                $activeLog = EvacuationLog::where('family_profile_id', $family->id)
                    ->whereNull('checked_out_at')
                    ->lockForUpdate()
                    ->first();

                if ($activeLog) {
                    if ($activeLog->shelter_id == $shelter_id) {
                        return [
                            'action' => 'already_checked_in',
                            'shelter' => Shelter::find($shelter_id),
                            'log' => $activeLog,
                            'message' => "Your family is already registered at {$activeLog->shelter->name}.",
                        ];
                    }

                    // Transfer shelter! Check out from old shelter first
                    $oldShelter = Shelter::lockForUpdate()->find($activeLog->shelter_id);
                    if ($oldShelter) {
                        $oldShelter->current_occupancy = max(0, $oldShelter->current_occupancy - $activeLog->recorded_headcount);
                        if ($oldShelter->status === 'full' && $oldShelter->current_occupancy < $oldShelter->max_capacity) {
                            $oldShelter->status = 'open';
                        }
                        $oldShelter->save();
                        $this->safeBroadcast(new ShelterStatusUpdated($oldShelter));
                    }
                    $activeLog->checked_out_at = now();
                    $activeLog->save();
                }

                $shelter = Shelter::lockForUpdate()->findOrFail($shelter_id);
                $shelter->current_occupancy += $family->headcount;
                if ($shelter->current_occupancy >= $shelter->max_capacity) {
                    $shelter->status = 'full';
                }
                $shelter->save();
                $this->safeBroadcast(new ShelterStatusUpdated($shelter));

                $log = EvacuationLog::create([
                    'family_profile_id' => $family->id,
                    'shelter_id' => $shelter->id,
                    'recorded_headcount' => $family->headcount,
                    'ration_claimed' => false,
                    'checked_in_at' => now(),
                    'checkin_method' => 'geofence',
                    'checkin_latitude' => $validated['latitude'],
                    'checkin_longitude' => $validated['longitude'],
                ]);

                return [
                    'action' => 'geofence_checkin',
                    'shelter' => $shelter,
                    'log' => $log,
                    'distance_meters' => round($distanceMeters),
                    'message' => "Welcome to {$shelter->name}! Registered {$family->headcount} family members via Geofence. Proceed inside to claim your relief pack.",
                ];
            }, 5);

            return response()->json([
                'status' => 'success',
                'data' => $result,
                'message' => $result['message'],
            ], 200);

        } catch (\Exception $e) {
            return response()->json([
                'status' => 'error',
                'message' => $e->getMessage(),
            ], 400);
        }
    }

    /**
     * Archive an evacuation log record.
     * Route: POST /api/evacuation-logs/{id}/archive
     */
    public function archiveLog($id)
    {
        $log = EvacuationLog::findOrFail($id);
        $log->update(['archived_at' => now()]);

        return response()->json([
            'status' => 'success',
            'message' => 'Evacuation log record archived successfully.',
            'data' => $log,
        ], 200);
    }

    /**
     * Unarchive an evacuation log record.
     * Route: POST /api/evacuation-logs/{id}/unarchive
     */
    public function unarchiveLog($id)
    {
        $log = EvacuationLog::findOrFail($id);
        $log->update(['archived_at' => null]);

        return response()->json([
            'status' => 'success',
            'message' => 'Evacuation log record restored to active records.',
            'data' => $log,
        ], 200);
    }

    /**
     * Batch archive all checked-out evacuation logs.
     * Route: POST /api/evacuation-logs/archive-checked-out
     */
    public function archiveCheckedOutLogs()
    {
        $count = EvacuationLog::whereNotNull('checked_out_at')
            ->whereNull('archived_at')
            ->update(['archived_at' => now()]);

        return response()->json([
            'status' => 'success',
            'message' => "Archived {$count} checked-out evacuation records.",
            'data' => ['archived_count' => $count],
        ], 200);
    }

    /**
     * Resolve an active EvacuationLog for day-pass endpoints using log ID or shelter + identifier.
     */
    private function resolveActiveDayPassLog(Request $request, ?int $logId = null, ?int $shelterId = null): EvacuationLog
    {
        $query = EvacuationLog::whereNull('checked_out_at');
        if ($shelterId !== null) {
            $query->where('shelter_id', $shelterId);
        }

        if ($logId !== null) {
            return $query->findOrFail($logId);
        }

        $validated = $request->validate([
            'evacuation_log_id' => 'required_without:log_id',
            'log_id' => 'required_without:evacuation_log_id',
        ]);

        $identifier = $validated['evacuation_log_id'] ?? $validated['log_id'];
        if (is_numeric($identifier)) {
            return $query->findOrFail((int) $identifier);
        }

        $family = FamilyProfile::verifyTotpPayload((string) $identifier, false);

        return $query->where('family_profile_id', $family->id)->firstOrFail();
    }

    /**
     * Persist temporary day-pass state change and build a consistent API response.
     */
    private function updateDayPassState(EvacuationLog $log, bool $isTemporaryOffsite)
    {
        $log->update([
            'is_temporary_offsite' => $isTemporaryOffsite,
            'temporary_offsite_at' => $isTemporaryOffsite ? now() : null,
        ]);

        return response()->json([
            'status' => 'success',
            'message' => $isTemporaryOffsite
                ? 'Temporary day pass issued. Slot and family rations preserved.'
                : 'Resident returned to shelter. Active presence restored.',
            'data' => $log,
        ]);
    }

    /**
     * Issue temporary day pass for evacuees checking flooded homes or clearing mud.
     * Preserves shelter slot and family relief ration allocation.
     * Route: POST /api/evacuation-logs/{id}/day-pass
     */
    public function issueDayPass(Request $request, $id)
    {
        $log = $this->resolveActiveDayPassLog($request, (int) $id);

        return $this->updateDayPassState($log, true);
    }

    /**
     * Shelter-scoped alias for issuing a temporary day pass (used by Mobile Scanner & Web Modal).
     * Route: POST /api/shelters/{shelter_id}/day-pass
     */
    public function issueDayPassForShelter(Request $request, $shelter_id)
    {
        $log = $this->resolveActiveDayPassLog($request, null, (int) $shelter_id);

        return $this->updateDayPassState($log, true);
    }

    /**
     * Check evacuee back into active presence upon return from home check.
     * Route: POST /api/evacuation-logs/{id}/return-day-pass
     */
    public function returnFromDayPass(Request $request, $id)
    {
        $log = $this->resolveActiveDayPassLog($request, (int) $id);

        return $this->updateDayPassState($log, false);
    }

    /**
     * Shelter-scoped alias for returning from a temporary day pass (used by Mobile Scanner & Web Modal).
     * Route: POST /api/shelters/{shelter_id}/return-day-pass
     */
    public function returnFromDayPassForShelter(Request $request, $shelter_id)
    {
        $log = $this->resolveActiveDayPassLog($request, null, (int) $shelter_id);

        return $this->updateDayPassState($log, false);
    }

    /**
     * Compute aggregated special needs & medical vulnerability summary for a shelter.
     * Route: GET /api/shelters/{shelter_id}/vulnerability-summary
     */
    public function vulnerabilitySummary($shelter_id)
    {
        $shelter = Shelter::findOrFail($shelter_id);
        $activeLogs = EvacuationLog::where('shelter_id', $shelter_id)
            ->whereNull('checked_out_at')
            ->with(['familyProfile.user'])
            ->get();

        $infants = 0;
        $pregnant = 0;
        $seniors = 0;
        $pwds = 0;
        $maintenanceMeds = 0;

        foreach ($activeLogs as $log) {
            $vulns = (array) ($log->vulnerabilities ?? []);
            if (in_array('infant', $vulns)) $infants++;
            if (in_array('pregnant', $vulns)) $pregnant++;
            if (in_array('senior', $vulns)) $seniors++;
            if (in_array('pwd', $vulns)) $pwds++;
            if (in_array('medical_maintenance', $vulns)) $maintenanceMeds++;
        }

        return response()->json([
            'status' => 'success',
            'data' => [
                'shelter_id' => $shelter->id,
                'shelter_name' => $shelter->name,
                'current_occupancy' => $shelter->current_occupancy,
                'active_families' => $activeLogs->count(),
                'vulnerabilities' => [
                    'infants' => $infants,
                    'pregnant' => $pregnant,
                    'seniors' => $seniors,
                    'pwds' => $pwds,
                    'maintenance_meds' => $maintenanceMeds,
                ],
                'cho_medical_alert_recommended' => ($infants + $pregnant + $seniors + $pwds + $maintenanceMeds) >= 3,
            ],
        ]);
    }

    /**
     * Broadcast safely without failing critical database transactions if Reverb is offline.
     */
    protected function safeBroadcast($event): void
    {
        try {
            broadcast($event);
        } catch (\Throwable $e) {
            \Log::warning('Broadcast warning: ' . $e->getMessage());
        }
    }
}
