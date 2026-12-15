<?php

namespace App\Http\Controllers\Api;

use App\Events\HazardCreated;
use App\Events\IncidentSubmitted;
use App\Http\Controllers\Controller;
use App\Models\Hazard;
use App\Models\PendingIncident;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

class IncidentController extends Controller
{
    private const AUTO_MERGE_RADIUS_METERS = 250.0;
    private const AUTO_MERGE_WINDOW_MINUTES = 60;

    private function severityRank(?string $severity): int
    {
        return match (strtolower((string) $severity)) {
            'low' => 1,
            'medium' => 2,
            'high' => 3,
            'critical' => 4,
            default => 0,
        };
    }

    private function maxSeverity(?string $a, ?string $b): string
    {
        return $this->severityRank($b) > $this->severityRank($a)
            ? (string) $b
            : (string) ($a ?: $b ?: 'medium');
    }

    private function isSosIncident(string $name, ?array $modifiers, string $hazardType): bool
    {
        return str_starts_with($name, 'EMERGENCY SOS:')
            || ! empty($modifiers)
            || strtolower($hazardType) === 'sos';
    }
    /**
     * Resident submits a field incident report with up to 4 photos.
     * Route: POST /api/incidents  (auth:sanctum)
     */
    public function submit(Request $request)
    {
        $validated = $request->validate([
            'name' => 'nullable|string|max:255',
            'latitude' => 'required|numeric|between:-90,90',
            'longitude' => 'required|numeric|between:-180,180',
            'hazard_type' => 'required|string|max:50',
            'severity_level' => 'required|in:low,medium,high',
            'description' => 'nullable|string|max:1000',
            'barangay' => 'nullable|string|max:100',
            'headcount' => 'nullable|integer|min:1|max:50',
            'modifiers' => 'nullable|array',
            'radius_meters' => 'nullable|numeric|min:1|max:5000',
            'geometry_type' => 'nullable|in:circle,road_corridor,perimeter',
            'corridor_coordinates' => 'nullable|array',
            'photo' => 'nullable|file|mimes:jpg,jpeg,png,webp,heic|max:15360', // 15MB max for modern smartphone cameras
            'photos' => 'nullable|array|max:4',                         // Up to 4 photos for credibility
            'photos.*' => 'file|mimes:jpg,jpeg,png,webp,heic|max:15360',
        ]);

        $photoPaths = [];

        // Handle array of photos (up to 4)
        if ($request->hasFile('photos')) {
            foreach ($request->file('photos') as $file) {
                if (count($photoPaths) < 4) {
                    $photoPaths[] = $file->store('incidents', 'public');
                }
            }
        } elseif ($request->hasFile('photo')) {
            $photoPaths[] = $request->file('photo')->store('incidents', 'public');
        }

        $userId = $request->user()?->id ?? auth('sanctum')->id() ?? auth()->id();

        // Extract barangay if provided or try to detect from description
        $barangay = $validated['barangay'] ?? null;
        if (! $barangay && ! empty($validated['description']) && preg_match('/Barangay:\s*([^|\]\n]+)/i', $validated['description'], $matches)) {
            $barangay = trim($matches[1]);
        }

        // Automatic naming if name not provided or empty
        $hazardType = $validated['hazard_type'];
        $cleanHazardLabel = ucwords(str_replace('_', ' ', $hazardType));
        $incidentName = ! empty($validated['name'])
            ? trim($validated['name'])
            : ($cleanHazardLabel . ' Incident — ' . ($barangay ? 'Barangay ' . $barangay : 'Zamboanga City'));

        $geometryType = $validated['geometry_type'] ?? 'circle';
        $radiusMeters = (int) ($validated['radius_meters'] ?? 75);
        $corridorCoordinates = HazardController::normalizeGeometryCoordinates(
            $geometryType,
            $validated['corridor_coordinates'] ?? null
        );
        $isSos = $this->isSosIncident($incidentName, $validated['modifiers'] ?? null, $hazardType);

        // Auto-compile non-SOS reports of the same hazard type within 250m and 60 minutes (transactional with row locks)
        if (! $isSos) {
            $mergedResult = DB::transaction(function () use (
                $validated,
                $hazardType,
                $userId,
                $incidentName,
                $photoPaths,
                $radiusMeters
            ) {
                $candidates = PendingIncident::whereIn('status', ['pending', 'approved'])
                    ->whereNull('archived_at')
                    ->whereNull('merged_into_id')
                    ->whereRaw('LOWER(hazard_type) = ?', [strtolower($hazardType)])
                    ->where('created_at', '>=', now()->subMinutes(self::AUTO_MERGE_WINDOW_MINUTES))
                    ->orderBy('created_at', 'asc')
                    ->lockForUpdate()
                    ->get();

                $match = null;
                $bestDistance = PHP_FLOAT_MAX;

                foreach ($candidates as $candidate) {
                    if ($this->isSosIncident((string) $candidate->name, $candidate->modifiers, (string) $candidate->hazard_type)) {
                        continue;
                    }
                    $distance = $this->haversine(
                        (float) $validated['latitude'],
                        (float) $validated['longitude'],
                        (float) $candidate->latitude,
                        (float) $candidate->longitude
                    );
                    if ($distance <= self::AUTO_MERGE_RADIUS_METERS && $distance < $bestDistance) {
                        $bestDistance = $distance;
                        $match = $candidate;
                    }
                }

                if (! $match) {
                    return null;
                }

                $existingReporters = is_array($match->reporter_ids) && ! empty($match->reporter_ids)
                    ? $match->reporter_ids
                    : array_values(array_filter([$match->reported_by]));
                if ($userId && ! in_array($userId, $existingReporters, false)) {
                    $existingReporters[] = $userId;
                }

                $mergedDescriptions = is_array($match->merged_descriptions) ? $match->merged_descriptions : [];
                if (empty($mergedDescriptions) && ! empty($match->description)) {
                    $mergedDescriptions[] = [
                        'reporter_id' => $match->reported_by,
                        'name' => $match->name,
                        'description' => $match->description,
                        'severity_level' => $match->severity_level,
                        'reported_at' => $match->created_at?->toIso8601String(),
                    ];
                }
                if (! empty($validated['description']) || $incidentName !== $match->name) {
                    $mergedDescriptions[] = [
                        'reporter_id' => $userId,
                        'name' => $incidentName,
                        'description' => $validated['description'] ?? null,
                        'severity_level' => $validated['severity_level'],
                        'reported_at' => now()->toIso8601String(),
                    ];
                }

                $combinedPhotos = array_values(array_unique(array_filter(array_merge(
                    is_array($match->photos) ? $match->photos : [],
                    $photoPaths
                ))));
                $combinedPhotos = array_slice($combinedPhotos, 0, 4);

                $escalatedSeverity = $this->maxSeverity($match->severity_level, $validated['severity_level']);
                $expandedRadius = max((int) ($match->radius_meters ?? 75), $radiusMeters);
                $newCount = max(1, (int) ($match->report_count ?? 1)) + 1;

                $match->update([
                    'report_count' => $newCount,
                    'reporter_ids' => $existingReporters,
                    'merged_descriptions' => $mergedDescriptions,
                    'severity_level' => $escalatedSeverity,
                    'radius_meters' => $expandedRadius,
                    'photos' => $combinedPhotos,
                    'photo_path' => $match->photo_path ?: ($combinedPhotos[0] ?? null),
                ]);

                $linkedHazard = Hazard::where('pending_incident_id', $match->id)
                    ->orWhere('id', $match->hazard_id)
                    ->lockForUpdate()
                    ->first();

                if ($linkedHazard) {
                    $linkedHazard->update([
                        'severity_level' => $escalatedSeverity,
                        'radius_meters' => $expandedRadius,
                    ]);
                }

                return ['match' => $match->fresh(), 'hazard' => $linkedHazard?->fresh()];
            });

            if ($mergedResult !== null) {
                $match = $mergedResult['match'];
                $linkedHazard = $mergedResult['hazard'];

                if ($linkedHazard) {
                    try {
                        broadcast(new HazardCreated($linkedHazard));
                    } catch (\Throwable $e) {
                        \Log::warning('HazardCreated broadcast warning on merge: ' . $e->getMessage());
                    }
                }

                $evaluation = $this->evaluateFrequency(
                    (float) $match->latitude,
                    (float) $match->longitude,
                    $match->hazard_type,
                    $match->id,
                    false
                );

                return response()->json([
                    'status' => 'success',
                    'merged' => true,
                    'message' => 'Your report matched an active incident in this area and was compiled into one consolidated report.',
                    'data' => [
                        'id' => $match->id,
                        'hazard_id' => $linkedHazard?->id ?? $match->hazard_id,
                        'name' => $match->name,
                        'latitude' => (float) $match->latitude,
                        'longitude' => (float) $match->longitude,
                        'hazard_type' => $match->hazard_type,
                        'severity_level' => $match->severity_level,
                        'geometry_type' => $match->geometry_type,
                        'radius_meters' => $match->radius_meters,
                        'report_count' => $match->report_count,
                        'reporter_ids' => $match->reporter_ids,
                        'merged_descriptions' => $match->merged_descriptions,
                        'validation_status' => $match->validation_status,
                        'description' => $match->description,
                        'photo_url' => $match->photo_url,
                        'photo_urls' => $match->photo_urls,
                        'photos' => $match->photos,
                        'status' => $match->status,
                        'created_at' => $match->created_at,
                    ],
                    'hazard' => $linkedHazard,
                    'frequency_evaluation' => $evaluation,
                ], 200);
            }
        }

        $initialDescriptions = ! empty($validated['description'])
            ? [[
                'reporter_id' => $userId,
                'name' => $incidentName,
                'description' => $validated['description'],
                'severity_level' => $validated['severity_level'],
                'reported_at' => now()->toIso8601String(),
            ]]
            : [];

        $incident = PendingIncident::create([
            'reported_by' => $userId,
            'name' => $incidentName,
            'latitude' => $validated['latitude'],
            'longitude' => $validated['longitude'],
            'hazard_type' => $hazardType,
            'severity_level' => $validated['severity_level'],
            'headcount' => $validated['headcount'] ?? 1,
            'modifiers' => $validated['modifiers'] ?? null,
            'description' => $validated['description'] ?? null,
            'photo_path' => $photoPaths[0] ?? null,
            'photos' => $photoPaths,
            'status' => 'pending',
            'report_count' => 1,
            'reporter_ids' => $userId ? [$userId] : [],
            'merged_descriptions' => $initialDescriptions,
            'validation_status' => 'community_active',
            'geometry_type' => $geometryType,
            'radius_meters' => $radiusMeters,
            'corridor_coordinates' => $corridorCoordinates,
        ]);

        // IMMEDIATELY deploy as an active Hazard so evacuation routes avoid it right away
        $hazard = Hazard::create([
            'pending_incident_id' => $incident->id,
            'name' => $incidentName,
            'latitude' => $validated['latitude'],
            'longitude' => $validated['longitude'],
            'radius_meters' => $radiusMeters,
            'geometry_type' => $geometryType,
            'corridor_coordinates' => $corridorCoordinates,
            'hazard_type' => $hazardType,
            'severity_level' => $validated['severity_level'],
            'reported_by' => $userId,
            'is_fixed_flood_spot' => false,
            'is_active' => true,
            'origin_type' => 'resident_report',
            'barangay' => $barangay,
            'disaster_category' => in_array($hazardType, ['flood', 'landslide', 'earthquake', 'debris']) ? 'natural' : 'man_made',
            'validation_status' => 'unverified',
            'is_validated_by_cdrrmo' => false,
        ]);

        // Link hazard_id on incident
        $incident->update(['hazard_id' => $hazard->id]);

        // Evaluate if this area has frequent reports or SOS clusters
        $evaluation = $this->evaluateFrequency(
            (float) $validated['latitude'],
            (float) $validated['longitude'],
            $hazardType,
            $incident->id,
            $isSos
        );

        // Broadcast real-time hazard creation and incident submission to all maps & consoles
        try {
            broadcast(new HazardCreated($hazard));
        } catch (\Throwable $e) {
            \Log::warning('HazardCreated broadcast warning: ' . $e->getMessage());
        }

        try {
            broadcast(new IncidentSubmitted($incident));
        } catch (\Throwable $e) {
            \Log::warning('IncidentSubmitted broadcast warning: ' . $e->getMessage());
        }

        return response()->json([
            'status' => 'success',
            'message' => 'Hazard deployed immediately to live map. Awaiting CDRRMO validation.',
            'data' => [
                'id' => $incident->id,
                'hazard_id' => $hazard->id,
                'name' => $incident->name,
                'latitude' => (float) $incident->latitude,
                'longitude' => (float) $incident->longitude,
                'hazard_type' => $incident->hazard_type,
                'severity_level' => $incident->severity_level,
                'geometry_type' => $incident->geometry_type,
                'radius_meters' => $incident->radius_meters,
                'report_count' => $incident->report_count ?? 1,
                'reporter_ids' => $incident->reporter_ids ?? [],
                'merged_descriptions' => $incident->merged_descriptions ?? [],
                'validation_status' => $incident->validation_status,
                'is_validated_by_cdrrmo' => false,
                'description' => $incident->description,
                'photo_url' => $incident->photo_url,
                'photo_urls' => $incident->photo_urls,
                'photos' => $incident->photos,
                'status' => $incident->status,
                'is_read' => false,
                'created_at' => $incident->created_at,
            ],
            'hazard' => $hazard,
            'frequency_evaluation' => $evaluation,
        ], 201);
    }

    /**
     * Resident fetches their own submitted incident history.
     * Strictly scopes to authenticated user's reports without exposing other residents' data.
     * Supports filtering by ?archived=true/false or returns all with is_archived metadata.
     * Route: GET /api/user/incidents  (auth:sanctum)
     */
    public function myIncidents(Request $request)
    {
        $userId = $request->user()?->id ?? auth('sanctum')->id() ?? auth()->id();
        $query = PendingIncident::where('reported_by', $userId);

        if ($request->has('archived')) {
            if ($request->boolean('archived')) {
                $query->whereNotNull('archived_at');
            } else {
                $query->whereNull('archived_at');
            }
        }

        $incidents = $query->latest()->get();

        $data = $incidents->map(function ($incident) {
            return [
                'id' => $incident->id,
                'name' => $incident->name,
                'latitude' => (float) $incident->latitude,
                'longitude' => (float) $incident->longitude,
                'hazard_type' => $incident->hazard_type,
                'severity_level' => $incident->severity_level,
                'headcount' => $incident->headcount,
                'modifiers' => $incident->modifiers,
                'description' => $incident->description,
                'photo_url' => $incident->photo_url,
                'photo_urls' => $incident->photo_urls,
                'status' => $incident->status,
                'is_read' => $incident->is_read,
                'is_archived' => $incident->is_archived,
                'archived_at' => $incident->archived_at?->toISOString() ?? $incident->archived_at,
                'review_note' => $incident->review_note,
                'reviewed_at' => $incident->reviewed_at,
                'created_at' => $incident->created_at,
                'updated_at' => $incident->updated_at,
            ];
        });

        return response()->json([
            'status' => 'success',
            'data' => $data,
        ]);
    }

    /**
     * Resident archives their own submitted incident report.
     * Route: PATCH /api/user/incidents/{id}/archive  (auth:sanctum)
     */
    public function archive(Request $request, $id)
    {
        $incident = PendingIncident::findOrFail($id);
        $userId = $request->user()?->id ?? auth('sanctum')->id() ?? auth()->id();

        if ((int) $incident->reported_by !== (int) $userId) {
            return response()->json(['message' => 'Unauthorized. You can only archive your own reports.'], 403);
        }

        $incident->update(['archived_at' => now()]);

        return response()->json([
            'status' => 'success',
            'message' => 'Incident report archived successfully.',
            'data' => [
                'id' => $incident->id,
                'is_archived' => true,
                'archived_at' => $incident->archived_at,
            ],
        ]);
    }

    /**
     * Resident restores an archived incident report back to active.
     * Route: PATCH /api/user/incidents/{id}/unarchive  (auth:sanctum)
     */
    public function unarchive(Request $request, $id)
    {
        $incident = PendingIncident::findOrFail($id);
        $userId = $request->user()?->id ?? auth('sanctum')->id() ?? auth()->id();

        if ((int) $incident->reported_by !== (int) $userId) {
            return response()->json(['message' => 'Unauthorized. You can only unarchive your own reports.'], 403);
        }

        $incident->update(['archived_at' => null]);

        return response()->json([
            'status' => 'success',
            'message' => 'Incident report restored to active history.',
            'data' => [
                'id' => $incident->id,
                'is_archived' => false,
                'archived_at' => null,
            ],
        ]);
    }

    /**
     * Admin/LGU Staff archives an incident report.
     * Route: POST /api/incidents/{id}/archive (role:admin,lgu_staff)
     */
    public function adminArchive($id)
    {
        $incident = PendingIncident::findOrFail($id);
        $incident->update(['archived_at' => now()]);

        return response()->json([
            'status' => 'success',
            'message' => 'Incident report archived successfully.',
            'data' => $incident,
        ]);
    }

    /**
     * Admin/LGU Staff unarchives an incident report.
     * Route: POST /api/incidents/{id}/unarchive (role:admin,lgu_staff)
     */
    public function adminUnarchive($id)
    {
        $incident = PendingIncident::findOrFail($id);
        $incident->update(['archived_at' => null]);

        return response()->json([
            'status' => 'success',
            'message' => 'Incident report restored to active review queue.',
            'data' => $incident,
        ]);
    }

    /**
     * LGU fetches all pending incidents for review with frequency evaluation.
     * Route: GET /api/incidents  (role:admin,lgu_staff)
     */
    public function index(Request $request)
    {
        $status = $request->query('status', 'pending');
        $type = $request->query('type'); // 'sos' | 'report' | null

        // Automatically mark pending incidents as read by LGU when staff loads queue
        if ($status === 'pending') {
            PendingIncident::where('status', 'pending')
                ->whereNull('read_at')
                ->update(['read_at' => now()]);
        }

        if ($status === 'archived' || ($request->has('archived') && $request->boolean('archived'))) {
            $query = PendingIncident::with(['reporter:id,name,email', 'reporter.familyProfile:id,user_id,barangay,contact_number'])
                ->whereNotNull('archived_at')
                ->whereNull('merged_into_id');
        } else {
            $query = PendingIncident::with(['reporter:id,name,email', 'reporter.familyProfile:id,user_id,barangay,contact_number'])
                ->where('status', $status)
                ->whereNull('archived_at');
            if ($status !== 'merged') {
                $query->whereNull('merged_into_id');
            }
        }

        if ($type === 'sos') {
            $query->where(function ($q) {
                $q->where('name', 'LIKE', 'EMERGENCY SOS:%')
                  ->orWhereNotNull('modifiers');
            });
        } elseif ($type === 'report') {
            $query->where('name', 'NOT LIKE', 'EMERGENCY SOS:%')
                  ->whereNull('modifiers');
        }

        $incidents = $query->latest()
            ->paginate(20);

        // Append photo_urls and frequency evaluation to each item
        $incidents->getCollection()->transform(function ($incident) {
            $incident->photo_urls = $incident->photo_urls;
            $incident->photo_url = $incident->photo_url;
            $incident->is_read = true;
            $isSos = str_starts_with($incident->name, 'EMERGENCY SOS:') || !empty($incident->modifiers) || strtolower($incident->hazard_type) === 'sos';
            $incident->frequency_evaluation = $this->evaluateFrequency(
                (float) $incident->latitude,
                (float) $incident->longitude,
                $incident->hazard_type,
                $incident->id,
                $isSos
            );

            return $incident;
        });

        return response()->json([
            'status' => 'success',
            'data' => $incidents,
        ]);
    }

    /**
     * Evaluates whether an area has frequent incident reports (Hotspot Analysis)
     * and separates Emergency SOS life-safety clusters from routine civil drainage hotspots.
     */
    public function evaluateFrequency(float $lat, float $lon, string $hazardType, ?int $excludeId = null, bool $isSos = false): array
    {
        $radiusMeters = 250; // 250m evaluation radius

        // Query historical pending & approved incidents nearby (excluding merged duplicates)
        $query = PendingIncident::whereNotNull('latitude')
            ->whereNotNull('longitude')
            ->whereNull('merged_into_id')
            ->where('status', '!=', 'merged');
        if ($excludeId) {
            $query->where('id', '!=', $excludeId);
        }

        $allIncidents = $query->get();

        $nearbyCount = 0;
        $sameTypeCount = 0;
        $nearbySosCount = 0;

        if ($excludeId) {
            $selfIncident = PendingIncident::find($excludeId);
            if ($selfIncident && (int) ($selfIncident->report_count ?? 1) > 1) {
                $extraCompiled = (int) $selfIncident->report_count - 1;
                $nearbyCount += $extraCompiled;
                $sameTypeCount += $extraCompiled;
            }
        }

        foreach ($allIncidents as $item) {
            $dist = $this->haversine($lat, $lon, (float) $item->latitude, (float) $item->longitude);
            if ($dist <= $radiusMeters) {
                $weight = max(1, (int) ($item->report_count ?? 1));
                $nearbyCount += $weight;
                if (strtolower($item->hazard_type) === strtolower($hazardType)) {
                    $sameTypeCount += $weight;
                }
                if (strtolower($item->hazard_type) === 'sos' || str_starts_with($item->name, 'EMERGENCY SOS:') || !empty($item->modifiers)) {
                    $nearbySosCount++;
                }
            }
        }

        // Also check official active hazards nearby
        $allHazards = Hazard::where('is_active', true)->get();
        foreach ($allHazards as $h) {
            $dist = $this->haversine($lat, $lon, (float) $h->latitude, (float) $h->longitude);
            if ($dist <= $radiusMeters) {
                $nearbyCount++;
                if (strtolower($h->hazard_type) === strtolower($hazardType)) {
                    $sameTypeCount++;
                }
            }
        }

        $isFrequentHotspot = ($sameTypeCount >= 2 || $nearbyCount >= 3);
        $isSosCluster = ($nearbySosCount >= 2);

        if ($isSos || strtolower($hazardType) === 'sos') {
            if ($isSosCluster) {
                $summary = "🚨 MASS RESCUE CLUSTER: {$nearbySosCount} active SOS distress call(s) in this 250m zone. Multiple trapped households require immediate rescue dispatch.";
            } elseif ($isFrequentHotspot) {
                $summary = "ℹ️ TACTICAL TERRAIN CONTEXT: Severe recurrence area with {$nearbyCount} prior hazard reports. High-clearance vehicles or rescue boats advised.";
            } else {
                $summary = "EMERGENCY SOS: Isolated life-safety distress call in this area.";
            }
            $recommendedFixedSpot = false; // NEVER recommend civil drainage spots on active rescues!
        } else {
            $summary = $isFrequentHotspot
                ? "⚠️ FREQUENT HOTSPOT: {$nearbyCount} report(s) in this 250m area ({$sameTypeCount} for {$hazardType}). High recurrence area."
                : "NORMAL AREA: {$nearbyCount} report(s) found in 250m radius.";
            $recommendedFixedSpot = $isFrequentHotspot && strtolower($hazardType) === 'flood';
        }

        return [
            'is_frequent_hotspot' => $isFrequentHotspot,
            'is_sos_cluster' => $isSosCluster,
            'nearby_count' => $nearbyCount,
            'nearby_sos_count' => $nearbySosCount,
            'same_type_count' => $sameTypeCount,
            'evaluation_summary' => $summary,
            'recommended_fixed_spot' => $recommendedFixedSpot,
        ];
    }

    /**
     * CDRRMO / Admin manually merges duplicate non-SOS incident reports into a single primary report.
     * Route: POST /api/incidents/merge  (role:admin,lgu_staff)
     */
    public function merge(Request $request)
    {
        $validated = $request->validate([
            'primary_id' => 'required|integer|exists:pending_incidents,id',
            'duplicate_ids' => 'required|array|min:1',
            'duplicate_ids.*' => 'required|integer|exists:pending_incidents,id',
        ]);

        $primaryId = (int) $validated['primary_id'];
        $duplicateIds = array_values(array_unique(array_filter(
            array_map('intval', $validated['duplicate_ids']),
            fn ($id) => $id !== $primaryId
        )));

        if (empty($duplicateIds)) {
            return response()->json([
                'status' => 'error',
                'message' => 'Select at least one duplicate report distinct from the primary report.',
            ], 422);
        }

        $reviewerId = $request->user()?->id ?? auth('sanctum')->id() ?? auth()->id();

        $txOutcome = DB::transaction(function () use ($primaryId, $duplicateIds, $reviewerId) {
            $allIds = array_merge([$primaryId], $duplicateIds);
            sort($allIds);
            $locked = PendingIncident::whereIn('id', $allIds)
                ->orderBy('id')
                ->lockForUpdate()
                ->get()
                ->keyBy('id');

            $primary = $locked->get($primaryId);
            if (! $primary || $primary->merged_into_id !== null || $primary->status === 'merged') {
                return ['error' => 'Primary incident has already been merged into another report.', 'status' => 422];
            }

            if ($this->isSosIncident((string) $primary->name, $primary->modifiers, (string) $primary->hazard_type)) {
                return ['error' => 'EMERGENCY SOS distress reports cannot be merged.', 'status' => 422];
            }

            $duplicates = collect($duplicateIds)
                ->map(fn ($id) => $locked->get($id))
                ->filter(fn ($dup) => $dup && $dup->merged_into_id === null && $dup->status !== 'merged')
                ->values();

            if ($duplicates->isEmpty()) {
                return ['error' => 'No unmerged duplicate incidents found to consolidate.', 'status' => 422];
            }

            foreach ($duplicates as $dup) {
                if ($this->isSosIncident((string) $dup->name, $dup->modifiers, (string) $dup->hazard_type)) {
                    return ['error' => "Incident #{$dup->id} is an EMERGENCY SOS call and cannot be merged.", 'status' => 422];
                }
            }

            $reporterIds = is_array($primary->reporter_ids) && ! empty($primary->reporter_ids)
                ? $primary->reporter_ids
                : array_values(array_filter([$primary->reported_by]));

            $mergedDescriptions = is_array($primary->merged_descriptions) ? $primary->merged_descriptions : [];
            if (empty($mergedDescriptions) && ! empty($primary->description)) {
                $mergedDescriptions[] = [
                    'reporter_id' => $primary->reported_by,
                    'name' => $primary->name,
                    'description' => $primary->description,
                    'severity_level' => $primary->severity_level,
                    'reported_at' => $primary->created_at?->toIso8601String(),
                ];
            }

            $photos = is_array($primary->photos) ? $primary->photos : [];
            $totalCount = max(1, (int) ($primary->report_count ?? 1));
            $maxSeverity = $primary->severity_level;
            $maxRadius = (int) ($primary->radius_meters ?? 75);

            foreach ($duplicates as $dup) {
                $totalCount += max(1, (int) ($dup->report_count ?? 1));
                $maxSeverity = $this->maxSeverity($maxSeverity, $dup->severity_level);
                $maxRadius = max($maxRadius, (int) ($dup->radius_meters ?? 75));

                $dupReporters = is_array($dup->reporter_ids) && ! empty($dup->reporter_ids)
                    ? $dup->reporter_ids
                    : array_values(array_filter([$dup->reported_by]));
                foreach ($dupReporters as $rid) {
                    if ($rid && ! in_array($rid, $reporterIds, false)) {
                        $reporterIds[] = $rid;
                    }
                }

                if (is_array($dup->merged_descriptions) && ! empty($dup->merged_descriptions)) {
                    foreach ($dup->merged_descriptions as $entry) {
                        $mergedDescriptions[] = $entry;
                    }
                } elseif (! empty($dup->description) || $dup->name !== $primary->name) {
                    $mergedDescriptions[] = [
                        'reporter_id' => $dup->reported_by,
                        'name' => $dup->name,
                        'description' => $dup->description,
                        'severity_level' => $dup->severity_level,
                        'reported_at' => $dup->created_at?->toIso8601String(),
                    ];
                }

                if (is_array($dup->photos)) {
                    $photos = array_merge($photos, $dup->photos);
                }

                $dup->update([
                    'merged_into_id' => $primary->id,
                    'status' => 'merged',
                    'reviewed_by' => $reviewerId,
                    'reviewed_at' => now(),
                    'review_note' => "Merged into Incident #{$primary->id}",
                ]);

                // Deactivate duplicate linked hazard so map/routing keeps a single clean pin
                Hazard::where('pending_incident_id', $dup->id)
                    ->orWhere('id', $dup->hazard_id)
                    ->update([
                        'is_active' => false,
                        'validation_status' => 'merged',
                    ]);
            }

            $photos = array_slice(array_values(array_unique(array_filter($photos))), 0, 4);

            $primary->update([
                'report_count' => $totalCount,
                'reporter_ids' => $reporterIds,
                'merged_descriptions' => $mergedDescriptions,
                'severity_level' => $maxSeverity,
                'radius_meters' => $maxRadius,
                'photos' => $photos,
                'photo_path' => $primary->photo_path ?: ($photos[0] ?? null),
            ]);

            $primaryHazard = Hazard::where('pending_incident_id', $primary->id)
                ->orWhere('id', $primary->hazard_id)
                ->first();

            if ($primaryHazard) {
                $primaryHazard->update([
                    'severity_level' => $maxSeverity,
                    'radius_meters' => $maxRadius,
                ]);
            }

            return ['primary' => $primary->fresh(), 'merged_count' => $duplicates->count()];
        });

        if (isset($txOutcome['error'])) {
            return response()->json([
                'status' => 'error',
                'message' => $txOutcome['error'],
            ], $txOutcome['status']);
        }

        return response()->json([
            'status' => 'success',
            'message' => "Consolidated {$txOutcome['merged_count']} duplicate report(s) into Incident #{$txOutcome['primary']->id}.",
            'data' => $txOutcome['primary'],
        ]);
    }

    /**
     * CDRRMO validates an incident report, confirming it as an authentic verified hazard.
     * Route: POST /api/incidents/{id}/validate  (role:admin,lgu_staff)
     */
    public function validateReport(Request $request, $id)
    {
        $incident = PendingIncident::findOrFail($id);

        $validated = $request->validate([
            'note' => 'nullable|string',
            'is_fixed_flood_spot' => 'nullable|boolean',
            'is_active' => 'nullable|boolean',
            'radius_meters' => 'nullable|numeric|min:1|max:5000',
            'geometry_type' => 'nullable|in:circle,road_corridor,perimeter',
            'corridor_coordinates' => 'nullable|array',
            'hazard_type' => 'nullable|string|max:50',
            'severity_level' => 'nullable|string|in:low,medium,high,critical',
            'name' => 'nullable|string|max:255',
        ]);

        $reviewerId = $request->user()?->id ?? auth('sanctum')->id() ?? auth()->id();
        $isFixed = (bool) ($validated['is_fixed_flood_spot'] ?? false);
        $isActive = array_key_exists('is_active', $validated)
            ? (bool) $validated['is_active']
            : ! $isFixed;

        // Validate & normalize perimeter coordinates BEFORE any database mutation
        $existingHazard = Hazard::where('pending_incident_id', $incident->id)
            ->orWhere('id', $incident->hazard_id)
            ->first();

        $effectiveGeometryType = $validated['geometry_type'] ?? ($existingHazard?->geometry_type ?? 'circle');
        $rawCorridorCoords = array_key_exists('corridor_coordinates', $validated)
            ? $validated['corridor_coordinates']
            : ($existingHazard?->corridor_coordinates ?? null);
        $normalizedCorridorCoords = HazardController::normalizeGeometryCoordinates(
            $effectiveGeometryType,
            $rawCorridorCoords
        );

        $hazard = DB::transaction(function () use (
            $incident,
            $existingHazard,
            $validated,
            $reviewerId,
            $isFixed,
            $isActive,
            $effectiveGeometryType,
            $normalizedCorridorCoords
        ) {
            // Mark incident as validated and sync official geometry onto the incident record
            $incident->update([
                'status' => 'approved',
                'validation_status' => 'cdrrmo_validated',
                'reviewed_by' => $reviewerId,
                'reviewed_at' => now(),
                'review_note' => $validated['note'] ?? $incident->review_note,
                'geometry_type' => $effectiveGeometryType,
                'radius_meters' => (int) ($validated['radius_meters'] ?? $incident->radius_meters ?? 75),
                'corridor_coordinates' => $normalizedCorridorCoords,
            ]);

            if ($existingHazard) {
                $existingHazard->update([
                    'name' => $validated['name'] ?? $existingHazard->name,
                    'hazard_type' => $validated['hazard_type'] ?? $existingHazard->hazard_type,
                    'severity_level' => $validated['severity_level'] ?? $existingHazard->severity_level,
                    'radius_meters' => $validated['radius_meters'] ?? $existingHazard->radius_meters,
                    'geometry_type' => $effectiveGeometryType,
                    'corridor_coordinates' => $normalizedCorridorCoords,
                    'is_fixed_flood_spot' => $isFixed,
                    'is_active' => $isActive,
                    'validation_status' => 'cdrrmo_validated',
                    'is_validated_by_cdrrmo' => true,
                    'validated_by' => $reviewerId,
                    'validated_at' => now(),
                ]);

                return $existingHazard;
            }

            $created = Hazard::create([
                'pending_incident_id' => $incident->id,
                'name' => $validated['name'] ?? $incident->name,
                'latitude' => $incident->latitude,
                'longitude' => $incident->longitude,
                'radius_meters' => $validated['radius_meters'] ?? 75,
                'geometry_type' => $effectiveGeometryType,
                'corridor_coordinates' => $normalizedCorridorCoords,
                'hazard_type' => $validated['hazard_type'] ?? $incident->hazard_type,
                'severity_level' => $validated['severity_level'] ?? $incident->severity_level,
                'reported_by' => $incident->reported_by,
                'is_fixed_flood_spot' => $isFixed,
                'is_active' => $isActive,
                'origin_type' => 'resident_report',
                'validation_status' => 'cdrrmo_validated',
                'is_validated_by_cdrrmo' => true,
                'validated_by' => $reviewerId,
                'validated_at' => now(),
            ]);

            $incident->update(['hazard_id' => $created->id]);

            return $created;
        });

        // Broadcast real-time hazard update
        try {
            broadcast(new HazardCreated($hazard));
        } catch (\Throwable $e) {
            \Log::warning('HazardCreated broadcast warning: ' . $e->getMessage());
        }

        return response()->json([
            'status' => 'success',
            'message' => 'Incident validated and confirmed by CDRRMO.',
            'incident' => $incident,
            'hazard' => $hazard,
        ]);
    }

    /**
     * Backward-compatible alias for validateReport.
     */
    public function approve(Request $request, $id)
    {
        return $this->validateReport($request, $id);
    }

    /**
     * CDRRMO dismisses an incident report (false report or resolved) and deactivates linked hazard.
     * Route: POST /api/incidents/{id}/dismiss  (role:admin,lgu_staff)
     */
    public function dismiss(Request $request, $id)
    {
        $incident = PendingIncident::findOrFail($id);
        $reviewerId = $request->user()?->id ?? auth('sanctum')->id() ?? auth()->id();

        $incident->update([
            'status' => 'rejected',
            'validation_status' => 'dismissed',
            'reviewed_by' => $reviewerId,
            'reviewed_at' => now(),
            'review_note' => $request->input('note', 'Dismissed as false report / resolved by CDRRMO.'),
        ]);

        // Deactivate linked hazard so routing immediately ignores it
        Hazard::where('pending_incident_id', $incident->id)
            ->orWhere('id', $incident->hazard_id)
            ->update([
                'is_active' => false,
                'validation_status' => 'dismissed',
            ]);

        return response()->json([
            'status' => 'success',
            'message' => 'Incident report dismissed and hazard deactivated from live map.',
            'incident' => $incident,
        ]);
    }

    /**
     * Backward-compatible alias for dismiss.
     */
    public function reject(Request $request, $id)
    {
        return $this->dismiss($request, $id);
    }

    /**
     * Serve the incident photo (from local storage).
     * Route: GET /api/incidents/{id}/photo/{index?}
     */
    public function photo(Request $request, $id, $index = 0)
    {
        $incident = PendingIncident::findOrFail($id);
        $user = $request->user() ?? auth('sanctum')->user() ?? auth()->user();

        // Residents are strictly restricted to accessing photos from their own reports
        if ($user && $user->role === 'resident' && (int) $incident->reported_by !== (int) $user->id) {
            abort(403, 'Unauthorized. You can only view photos from your own reports.');
        }

        $photos = $incident->photos;

        if (! empty($photos) && is_array($photos) && isset($photos[$index])) {
            $path = $photos[$index];
            if (Storage::disk('public')->exists($path)) {
                return response()->file(Storage::disk('public')->path($path));
            }
        }

        if ($incident->photo_path && Storage::disk('public')->exists($incident->photo_path)) {
            return response()->file(Storage::disk('public')->path($incident->photo_path));
        }

        abort(404, 'Photo not found.');
    }

    /**
     * Calculate distance between two points in meters (Haversine formula).
     */
    private function haversine(float $lat1, float $lon1, float $lat2, float $lon2): float
    {
        $earthRadius = 6371000; // meters

        $dLat = deg2rad($lat2 - $lat1);
        $dLon = deg2rad($lon2 - $lon1);

        $a = sin($dLat / 2) * sin($dLat / 2) +
             cos(deg2rad($lat1)) * cos(deg2rad($lat2)) *
             sin($dLon / 2) * sin($dLon / 2);

        $c = 2 * atan2(sqrt($a), sqrt(1 - $a));

        return $earthRadius * $c;
    }
}
