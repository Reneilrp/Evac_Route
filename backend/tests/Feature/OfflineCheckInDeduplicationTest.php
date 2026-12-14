<?php

use App\Models\EvacuationLog;
use App\Models\FamilyProfile;
use App\Models\Shelter;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(RefreshDatabase::class);

test('duplicate offline check-in scan at same shelter does not double-count or trigger accidental checkout', function () {
    $staff = User::factory()->create(['role' => 'lgu_staff']);
    $resident = User::factory()->create(['role' => 'resident']);

    $shelter = Shelter::create([
        'name' => 'Tumaga Elementary School',
        'barangay' => 'Tumaga',
        'latitude' => 6.935,
        'longitude' => 122.075,
        'max_capacity' => 200,
        'current_occupancy' => 0,
        'status' => 'open',
    ]);

    $secret = 'secret_hash_42';
    $family = FamilyProfile::create([
        'user_id' => $resident->id,
        'headcount' => 4,
        'contact_number' => '09171234567',
        'barangay' => 'Tumaga',
        'qr_code_hash' => $secret,
    ]);

    $ts1 = (string) time();
    $hmac1 = hash('sha256', "{$family->id}:{$ts1}:4{$secret}");
    $qr1 = "{$family->id}:{$ts1}:{$hmac1}:4";

    // First offline-synced check-in admits household
    $res1 = $this->actingAs($staff)->postJson("/api/shelters/{$shelter->id}/check-in", [
        'qr_code_hash' => $qr1,
        'is_offline_sync' => true,
        'client_scan_uuid' => 'scan_uuid_1',
    ]);
    $res1->assertSuccessful();

    $shelter->refresh();
    expect($shelter->current_occupancy)->toBe(4);
    expect(EvacuationLog::where('family_profile_id', $family->id)->whereNull('checked_out_at')->count())->toBe(1);

    // Second offline-synced check-in 6 seconds later with ROTATED TOTP hash is blocked idempotently
    $ts2 = (string) (time() + 6);
    $hmac2 = hash('sha256', "{$family->id}:{$ts2}:4{$secret}");
    $qr2 = "{$family->id}:{$ts2}:{$hmac2}:4";

    $res2 = $this->actingAs($staff)->postJson("/api/shelters/{$shelter->id}/check-in", [
        'qr_code_hash' => $qr2,
        'is_offline_sync' => true,
        'client_scan_uuid' => 'scan_uuid_2',
    ]);
    $res2->assertSuccessful();
    $res2->assertJsonPath('data.action', 'duplicate_blocked');
    $res2->assertJsonPath('data.is_duplicate_scan', true);

    $shelter->refresh();
    expect($shelter->current_occupancy)->toBe(4);
    expect(EvacuationLog::where('family_profile_id', $family->id)->whereNull('checked_out_at')->count())->toBe(1);
});
