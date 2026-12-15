<?php

use App\Http\Controllers\Api\ApiKeyController;
use App\Http\Controllers\Api\AuditLogController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\BroadcastAlertController;
use App\Http\Controllers\Api\BundledApiController;
use App\Http\Controllers\Api\CheckInController;
use App\Http\Controllers\Api\DispatchOrderController;
use App\Http\Controllers\Api\EarthquakeController;
use App\Http\Controllers\Api\HazardController;
use App\Http\Controllers\Api\IncidentController;
use App\Http\Controllers\Api\InventoryController;
use App\Http\Controllers\Api\ReliefClaimController;
use App\Http\Controllers\Api\ResidentRegistryController;
use App\Http\Controllers\Api\ResidentStatusController;
use App\Http\Controllers\Api\RoadNetworkController;
use App\Http\Controllers\Api\RescueMissionController;
use App\Http\Controllers\Api\SettingController;
use App\Http\Controllers\Api\ShelterController;
use App\Http\Controllers\Api\SitRepController;
use App\Http\Controllers\Api\SystemHealthController;
use App\Http\Controllers\Api\WeatherController;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

// --- PUBLIC ROUTES (No Auth Required) ---
$loginThrottle = app()->environment('testing') ? 'throttle:5,1,login' : 'throttle:15,1,login';
$otpSendThrottle = app()->environment('testing') ? 'throttle:10,1,otp_send' : 'throttle:5,5,otp_send';
$otpVerifyThrottle = app()->environment('testing') ? 'throttle:20,1,otp_verify' : 'throttle:10,5,otp_verify';
Route::post('/login', [AuthController::class, 'login'])->middleware($loginThrottle);
Route::post('/register/family', [AuthController::class, 'registerFamily'])->middleware($loginThrottle);
Route::post('/auth/forgot-password', [AuthController::class, 'forgotPassword'])->middleware($otpSendThrottle);
Route::post('/auth/verify-reset-otp', [AuthController::class, 'verifyResetOtp'])->middleware($otpVerifyThrottle);
Route::post('/auth/reset-password', [AuthController::class, 'resetPassword'])->middleware($otpVerifyThrottle);
Route::get('/ping', function () {
    return response()->json(['server_time' => round(microtime(true) * 1000)]);
});

// Shelters Directory & Geospatial API (Protected by API Key or Authenticated Session)
Route::middleware('api_key')->group(function () {
    Route::get('/shelters/map', [ShelterController::class, 'getGeoJsonMap']);
    Route::get('/shelters', [ShelterController::class, 'index']);
    Route::get('/shelters/{id}', [ShelterController::class, 'show'])->whereNumber('id');
});

// Operational shelters (Emergency routing fallback)
Route::get('/shelters/active', [ShelterController::class, 'getActiveShelters']);
// Hazard Avoidance & Geohazard Presets
Route::get('/hazards', [HazardController::class, 'getActiveHazards']);
Route::get('/hazards/presets', [HazardController::class, 'getPresets']);
// Live Weather Telemetry (Open-Meteo & Rain Status)
Route::get('/weather/live-status', [WeatherController::class, 'liveStatus']);
Route::get('/weather/forecast', [WeatherController::class, 'forecast']);
Route::post('/weather/reset-rain', [WeatherController::class, 'resetRainState']);
// Live Earthquakes (USGS Feed around Zamboanga City)
Route::get('/earthquakes/recent', [EarthquakeController::class, 'index']);
// Acknowledged IDs must come before the {usgsId} wildcard to avoid routing conflicts
Route::get('/earthquakes/acknowledged-ids', [EarthquakeController::class, 'acknowledgedIds']);
Route::post('/earthquakes/{usgsId}/acknowledge', [EarthquakeController::class, 'acknowledge'])->middleware('auth:sanctum');
// Road Network (public — mobile can sync without auth)
Route::get('/road-network', [RoadNetworkController::class, 'index']);

// Public Landing Page Platform Statistics (No Auth Required)
Route::get('/public-stats', function () {
    $households = \App\Models\FamilyProfile::count();
    $residents = \App\Models\User::where('role', 'resident')->count();
    $shelters = \App\Models\Shelter::count();

    return response()->json([
        'status' => 'success',
        'data' => [
            'households' => $households,
            'residents' => $residents,
            'shelters' => $shelters,
        ],
    ]);
});

// Official CSWDO Disaster Relief Printable Reports (Blade Views - supports query token or session)
Route::get('/reports/stock-print', [\App\Http\Controllers\ReportPrintController::class, 'printStockReport']);
Route::get('/reports/shelter-capacity-print', [\App\Http\Controllers\ReportPrintController::class, 'printShelterCapacityReport']);
Route::get('/reports/shelter-ration-print/{id}', [\App\Http\Controllers\ReportPrintController::class, 'printShelterRationReport']);
Route::get('/reports/dispatch-manifest-print/{id}', [\App\Http\Controllers\ReportPrintController::class, 'printDispatchManifestReport']);

// --- PROTECTED ROUTES (Sanctum + Active Status) ---
Route::middleware(['auth:sanctum', 'active'])->group(function () use ($otpSendThrottle, $otpVerifyThrottle) {
    Route::get('/user', function (Request $request) {
        return $request->user()->load(['familyProfile', 'assignedRescueUnit', 'rescueUnits', 'assignedShelter']);
    });
    Route::post('/logout', function (Request $request) {
        $user = $request->user();
        $token = $user->currentAccessToken();
        if ($token instanceof \Laravel\Sanctum\PersonalAccessToken) {
            $token->delete();
        }

        if ($user->push_token) {
            $user->update(['push_token' => null]);
        }

        if ($request->hasSession()) {
            \Illuminate\Support\Facades\Auth::guard('web')->logout();
            $request->session()->invalidate();
            $request->session()->regenerateToken();
        }

        return response()->json(['message' => 'Logged out successfully.']);
    });

    // Account Security & Email Verification (Resend OTP)
    Route::post('/auth/email/send-otp', [AuthController::class, 'sendEmailVerificationOtp'])->middleware($otpSendThrottle);
    Route::post('/auth/email/verify-otp', [AuthController::class, 'verifyEmailOtp'])->middleware($otpVerifyThrottle);
    Route::post('/auth/change-password', [AuthController::class, 'changePassword'])->middleware($otpVerifyThrottle);

    // Resident-Specific Routes
    Route::get('/my-status', [ResidentStatusController::class, 'myStatus']);
    Route::match(['put', 'patch'], '/user/profile', [AuthController::class, 'updateFamilyProfile']);
    Route::get('/resident/map-data', [BundledApiController::class, 'getResidentMapData']);
    Route::get('/alerts', [BroadcastAlertController::class, 'index']);
    // P2: Store/refresh the Expo Push Token for server-initiated notifications
    Route::post('/user/push-token', [AuthController::class, 'storePushToken']);
    Route::post('/user/location', [AuthController::class, 'updateLocation']);

    // Resident Incident Reporting (any authenticated user)
    Route::post('/incidents', [IncidentController::class, 'submit']);
    Route::get('/user/incidents', [IncidentController::class, 'myIncidents']);
    Route::patch('/user/incidents/{id}/archive', [IncidentController::class, 'archive']);
    Route::patch('/user/incidents/{id}/unarchive', [IncidentController::class, 'unarchive']);
    Route::get('/incidents/{id}/photo', [IncidentController::class, 'photo']);
    Route::post('/rescue/sos', [RescueMissionController::class, 'submitSOS']);
    Route::get('/user/active-sos', [RescueMissionController::class, 'getActiveSos']);
    Route::patch('/user/active-sos/cancel', [RescueMissionController::class, 'cancelActiveSos']);
    Route::post('/shelters/{shelter_id}/geofence-checkin', [CheckInController::class, 'geofenceCheckIn']);

    // --- LGU & ADMIN ROUTES ---
    Route::middleware(['role:admin,lgu_staff'])->group(function () {
        // Bundled Optimization Endpoints
        Route::get('/dashboard/overview', [BundledApiController::class, 'getDashboardOverview']);
        Route::get('/map/dashboard', [BundledApiController::class, 'getMapDashboard']);
        Route::get('/inventory/dashboard', [BundledApiController::class, 'getInventoryDashboard']);
        Route::get('/shelters/dashboard', [BundledApiController::class, 'getSheltersDashboard']);
        Route::get('/lgu/barangay-relief-summary/{barangay}', [BundledApiController::class, 'getBarangayReliefSummary']);
        Route::get('/lgu/population-at-risk/{barangay}', [BundledApiController::class, 'getPopulationAtRisk']);

        // 1. Shelter Management (Admin operations)
        Route::post('/shelters', [ShelterController::class, 'store']);
        Route::put('/shelters/{id}', [ShelterController::class, 'update'])->whereNumber('id');
        Route::delete('/shelters/{id}', [ShelterController::class, 'destroy'])->whereNumber('id');
        Route::get('/shelters/{id}/details', [ShelterController::class, 'getDetails'])->whereNumber('id');
        Route::post('/shelters/{id}/toggle-activation', [ShelterController::class, 'toggleActivation'])->whereNumber('id');
        Route::post('/shelters/{id}/mobilize-cswd', [ShelterController::class, 'mobilizeCswd'])->whereNumber('id');
        Route::post('/shelters/{id}/donations', [ShelterController::class, 'logDonation'])->whereNumber('id');
        Route::get('/shelters/{id}/donations', [ShelterController::class, 'getDonations'])->whereNumber('id');
        Route::get('/shelters/{id}/vulnerability-summary', [CheckInController::class, 'vulnerabilitySummary'])->whereNumber('id');

        // 2. Check-in & Relief
        Route::post('/shelters/{shelter_id}/verify-qr', [CheckInController::class, 'verifyQrToken']);
        Route::post('/shelters/{shelter_id}/check-in', [CheckInController::class, 'processCheckIn']);
        Route::post('/shelters/{shelter_id}/rapid-check-in', [CheckInController::class, 'rapidCheckIn']);
        Route::post('/shelters/{shelter_id}/check-out', [CheckInController::class, 'processCheckOut']);
        Route::post('/shelters/{shelter_id}/day-pass', [CheckInController::class, 'issueDayPassForShelter'])->whereNumber('shelter_id');
        Route::post('/shelters/{shelter_id}/return-day-pass', [CheckInController::class, 'returnFromDayPassForShelter'])->whereNumber('shelter_id');
        Route::post('/evacuation-logs/{id}/check-out', [CheckInController::class, 'manualCheckOut']);
        Route::post('/evacuation-logs/{id}/day-pass', [CheckInController::class, 'issueDayPass'])->whereNumber('id');
        Route::post('/evacuation-logs/{id}/return-day-pass', [CheckInController::class, 'returnFromDayPass'])->whereNumber('id');

        // 3. Hazard Management, Proactive Zones & Disaster Simulation
        Route::post('/hazards', [HazardController::class, 'reportHazard']);
        Route::put('/hazards/{id}', [HazardController::class, 'updateHazard']);
        Route::post('/hazards/declare-zone', [HazardController::class, 'declareZone']);
        Route::post('/hazards/presets/{key}/toggle', [HazardController::class, 'togglePreset']);
        Route::put('/hazards/{id}/resolve', [HazardController::class, 'resolveHazard']);
        Route::post('/simulation/toggle', [HazardController::class, 'toggleSimulation']);

        // 4. Incident Review Queue (residents' field reports)
        Route::get('/incidents', [IncidentController::class, 'index']);
        Route::post('/incidents/merge', [IncidentController::class, 'merge']);
        Route::post('/incidents/{id}/approve', [IncidentController::class, 'approve']);
        Route::post('/incidents/{id}/validate', [IncidentController::class, 'validateReport']);
        Route::post('/incidents/{id}/dismiss', [IncidentController::class, 'dismiss']);
        Route::post('/incidents/{id}/reject', [IncidentController::class, 'reject']);
        Route::post('/incidents/{id}/archive', [IncidentController::class, 'adminArchive']);
        Route::post('/incidents/{id}/unarchive', [IncidentController::class, 'adminUnarchive']);

        // 5. Road Network Management (LGU can block/unblock segments)
        Route::put('/road-network/edges/{id}/status', [RoadNetworkController::class, 'updateEdgeStatus']);

        // 6. Inventory & Rations
        Route::get('/inventory', [InventoryController::class, 'getItems']);
        Route::post('/inventory', [InventoryController::class, 'storeItem']);
        Route::put('/inventory/{id}/adjust', [InventoryController::class, 'adjustStock']);
        Route::get('/rations/templates', [InventoryController::class, 'getTemplates']);
        Route::post('/rations/template', [InventoryController::class, 'storeTemplate']);
        Route::put('/rations/templates/{id}', [InventoryController::class, 'updateTemplate']);
        Route::delete('/rations/templates/{id}', [InventoryController::class, 'destroyTemplate']);
        Route::put('/rations/templates/{id}/active', [InventoryController::class, 'activateTemplate']);

        // 7. Phase 2 Relief Claim (QR scan at distribution point)
        Route::post('/relief/claim', [ReliefClaimController::class, 'claim']);
        Route::get('/relief/status', [ReliefClaimController::class, 'status']);

        // 8. Evacuation Logs
        Route::get('/evacuation-logs', [CheckInController::class, 'getLogs']);
        Route::post('/evacuation-logs/{id}/archive', [CheckInController::class, 'archiveLog']);
        Route::post('/evacuation-logs/{id}/unarchive', [CheckInController::class, 'unarchiveLog']);
        Route::post('/evacuation-logs/archive-checked-out', [CheckInController::class, 'archiveCheckedOutLogs']);
        Route::get('/residents', [ResidentRegistryController::class, 'index']);

        // 10. Broadcast Warning Alerts
        Route::post('/alerts', [BroadcastAlertController::class, 'store']);
        Route::delete('/alerts/{id}', [BroadcastAlertController::class, 'destroy']);
        Route::post('/alerts/{id}/archive', [BroadcastAlertController::class, 'archive']);
        Route::post('/alerts/{id}/unarchive', [BroadcastAlertController::class, 'unarchive']);

        // 11. Dispatch Orders (Relief logistics tracking)
        Route::get('/dispatch-orders', [DispatchOrderController::class, 'index']);
        Route::post('/dispatch-orders', [DispatchOrderController::class, 'store']);
        Route::post('/dispatch-orders/{id}/depart', [DispatchOrderController::class, 'depart']);
        Route::post('/dispatch-orders/{id}/deliver', [DispatchOrderController::class, 'deliver']);
        Route::post('/dispatch-orders/{id}/cancel', [DispatchOrderController::class, 'cancel']);
        Route::post('/dispatch-orders/{id}/archive', [DispatchOrderController::class, 'archive']);
        Route::post('/dispatch-orders/{id}/unarchive', [DispatchOrderController::class, 'unarchive']);

        // 12. DRRM Rescue Unit & Responder Dispatch
        Route::get('/rescue/units', [RescueMissionController::class, 'units']);
        Route::get('/rescue/units/{id}', [RescueMissionController::class, 'showUnit']);
        Route::post('/rescue/units', [RescueMissionController::class, 'storeUnit']);
        Route::put('/rescue/units/{id}', [RescueMissionController::class, 'updateUnit']);
        Route::delete('/rescue/units/{id}', [RescueMissionController::class, 'destroyUnit']);
        Route::get('/rescue/missions', [RescueMissionController::class, 'missions']);
        Route::post('/rescue/missions', [RescueMissionController::class, 'store']);
        Route::post('/rescue/hotline-intake', [RescueMissionController::class, 'hotlineIntake']);
        Route::put('/rescue/missions/{id}/status', [RescueMissionController::class, 'updateStatus'])->whereNumber('id');
        Route::patch('/rescue/missions/{id}', [RescueMissionController::class, 'updateStatus'])->whereNumber('id');
        Route::patch('/rescue/missions/{id}/shelter', [RescueMissionController::class, 'updateStatus'])->whereNumber('id');
        Route::post('/rescue/missions/{id}/archive', [RescueMissionController::class, 'archiveMission'])->whereNumber('id');
        Route::post('/rescue/missions/{id}/unarchive', [RescueMissionController::class, 'unarchiveMission'])->whereNumber('id');
        Route::post('/rescue/missions/archive-completed', [RescueMissionController::class, 'archiveCompletedMissions']);

        // 13. System Settings & Per-Evacuation Relief Distribution Report (Readable by all LGU staff and Admin)
        Route::get('/reports/supplies-distributed', [SitRepController::class, 'suppliesDistributed']);
        Route::get('/settings', [SettingController::class, 'index']);

        // Admin Only Settings Mutation
        Route::middleware('role:admin')->group(function () {
            Route::post('/settings', [SettingController::class, 'store']);
            Route::post('/settings/backup', [SettingController::class, 'backupDatabase']);
            Route::post('/settings/housekeeping', [SettingController::class, 'clearOldLogs']);
        });
    });

    // Staff CRUD (Accessible by Admin and LGU Agency Staff)
    Route::middleware(['role:admin,lgu_staff'])->group(function () {
        Route::get('/staff', [AuthController::class, 'getStaff']);
        Route::post('/staff', [AuthController::class, 'storeStaff']);
        Route::put('/staff/{id}', [AuthController::class, 'updateStaff']);
        Route::delete('/staff/{id}', [AuthController::class, 'deleteStaff']);
    });

    // Security, Audit, Telemetry, Partner API Keys & Official SitRep (System Admin Only)
    Route::middleware(['role:admin'])->group(function () {
        Route::get('/audit-logs', [AuditLogController::class, 'index']);
        Route::post('/audit-logs/archive-old', [AuditLogController::class, 'archiveOldLogs']);
        Route::post('/audit-logs/{id}/unarchive', [AuditLogController::class, 'unarchiveLog']);
        Route::get('/reports/sitrep', [SitRepController::class, 'index']);
        Route::get('/system-health', [SystemHealthController::class, 'index']);
        Route::post('/system-health/clear-cache', [SystemHealthController::class, 'clearCache']);

        // Partner API Key Management & Monitoring (Admin Only)
        Route::get('/admin/api-keys', [ApiKeyController::class, 'index']);
        Route::get('/admin/api-keys/logs', [ApiKeyController::class, 'logs']);
        Route::post('/admin/api-keys', [ApiKeyController::class, 'store']);
        Route::patch('/admin/api-keys/{id}/toggle', [ApiKeyController::class, 'toggleStatus'])->whereNumber('id');
        Route::delete('/admin/api-keys/{id}', [ApiKeyController::class, 'destroy'])->whereNumber('id');
    });
});
