<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\FamilyProfile;
use Illuminate\Http\Request;

class ResidentRegistryController extends Controller
{
    /**
     * Get a paginated list of all registered residents / family profiles,
     * including check-in history, total check-ins, and total ration claims.
     * Route: GET /api/residents
     */
    public function index(Request $request)
    {
        $search = $request->query('search');
        $sex = strtolower(trim((string) $request->query('sex', '')));
        $barangay = trim((string) $request->query('barangay', ''));
        $perPage = max(1, min(1000, (int) $request->query('per_page', 25)));

        $query = FamilyProfile::with(['user', 'evacuationLogs.shelter']);

        if ($search) {
            $query->where(function ($q) use ($search) {
                $q->whereHas('user', function ($uq) use ($search) {
                    $uq->where('name', 'like', "%{$search}%");
                })
                    ->orWhere('barangay', 'like', "%{$search}%")
                    ->orWhere('contact_number', 'like', "%{$search}%")
                    ->orWhere('qr_code_hash', 'like', "%{$search}%");
            });
        }

        if ($barangay !== '') {
            $query->where('barangay', $barangay);
        }

        if ($request->boolean('has_pwd')) {
            $query->where('pwd_count', '>', 0);
        }
        if ($request->boolean('has_senior')) {
            $query->where('senior_count', '>', 0);
        }
        if ($request->boolean('has_infant')) {
            $query->where('infant_count', '>', 0);
        }
        if ($request->boolean('has_pregnant')) {
            $query->where('pregnant_lactating_count', '>', 0);
        }

        if ($sex === 'male') {
            $query->where(function ($q) {
                $q->where('head_sex', 'male')->orWhere('male_count', '>', 0);
            });
        } elseif ($sex === 'female') {
            $query->where(function ($q) {
                $q->where('head_sex', 'female')->orWhere('female_count', '>', 0);
            });
        }

        // Compute aggregate demographics across matching households before pagination
        $summaryQuery = clone $query;
        $summaryRow = $summaryQuery->selectRaw('
            COUNT(*) as total_households,
            COALESCE(SUM(headcount), 0) as total_individuals,
            COALESCE(SUM(male_count), 0) as total_male,
            COALESCE(SUM(female_count), 0) as total_female,
            COALESCE(SUM(pwd_count), 0) as total_pwd,
            COALESCE(SUM(senior_count), 0) as total_senior,
            COALESCE(SUM(infant_count), 0) as total_infant,
            COALESCE(SUM(pregnant_lactating_count), 0) as total_pregnant_lactating,
            COALESCE(SUM(CASE WHEN pwd_count > 0 THEN 1 ELSE 0 END), 0) as households_with_pwd
        ')->first();

        $demographicsSummary = [
            'total_households' => (int) ($summaryRow->total_households ?? 0),
            'total_individuals' => (int) ($summaryRow->total_individuals ?? 0),
            'total_male' => (int) ($summaryRow->total_male ?? 0),
            'total_female' => (int) ($summaryRow->total_female ?? 0),
            'total_pwd' => (int) ($summaryRow->total_pwd ?? 0),
            'total_senior' => (int) ($summaryRow->total_senior ?? 0),
            'total_infant' => (int) ($summaryRow->total_infant ?? 0),
            'total_pregnant_lactating' => (int) ($summaryRow->total_pregnant_lactating ?? 0),
            'households_with_pwd' => (int) ($summaryRow->households_with_pwd ?? 0),
        ];

        // Paginate records
        $residents = $query->paginate($perPage);

        // Transform collection to aggregate stats and details
        $residents->getCollection()->transform(function ($profile) {
            $history = $profile->evacuationLogs->sortByDesc('checked_in_at')->values();

            $activeLog = $history->first(function ($log) {
                return is_null($log->checked_out_at);
            });

            $totalRations = $history->where('ration_claimed', true)->count();

            return [
                'id' => $profile->id,
                'name' => $profile->user?->name ?? 'N/A',
                'headcount' => $profile->headcount,
                'head_sex' => $profile->head_sex ?? 'unspecified',
                'male_count' => (int) ($profile->male_count ?? 0),
                'female_count' => (int) ($profile->female_count ?? 0),
                'pwd_count' => (int) ($profile->pwd_count ?? 0),
                'senior_count' => (int) ($profile->senior_count ?? 0),
                'infant_count' => (int) ($profile->infant_count ?? 0),
                'pregnant_lactating_count' => (int) ($profile->pregnant_lactating_count ?? 0),
                'contact_number' => $profile->contact_number,
                'barangay' => $profile->barangay,
                'qr_code_hash' => $profile->qr_code_hash,
                'transportation_mode' => $profile->transportation_mode,
                'total_checkins' => $history->count(),
                'total_rations_claimed' => $totalRations,
                'current_status' => $activeLog ? 'checked_in' : 'checked_out',
                'current_shelter' => $activeLog?->shelter?->name,
                'history' => $history->map(function ($log) {
                    return [
                        'id' => $log->id,
                        'shelter_name' => $log->shelter?->name ?? 'Deleted Shelter',
                        'checked_in_at' => $log->checked_in_at?->toIso8601String(),
                        'checked_out_at' => $log->checked_out_at?->toIso8601String(),
                        'recorded_headcount' => $log->recorded_headcount,
                        'ration_claimed' => $log->ration_claimed,
                        'ration_claimed_at' => $log->ration_claimed_at?->toIso8601String(),
                        'claimed_ration_items' => $log->claimed_ration_items,
                    ];
                }),
            ];
        });

        return response()->json([
            'status' => 'success',
            'data' => $residents,
            'demographics_summary' => $demographicsSummary,
        ], 200);
    }
}
