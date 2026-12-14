<?php

use App\Models\EvacuationLog;
use App\Models\FamilyProfile;
use App\Models\Shelter;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(RefreshDatabase::class);

test('resident registration persists disaggregated sex and PWD demographics', function () {
    $res = $this->postJson('/api/register/family', [
        'name' => 'Maria Santos',
        'headcount' => 5,
        'contact_number' => '+639171234567',
        'barangay' => 'Tumaga',
        'transportation_mode' => 'pedestrian',
        'head_sex' => 'female',
        'male_count' => 2,
        'female_count' => 3,
        'pwd_count' => 1,
        'senior_count' => 1,
        'infant_count' => 1,
        'pregnant_lactating_count' => 1,
    ]);

    $res->assertStatus(201);
    $res->assertJsonPath('family.head_sex', 'female');
    $res->assertJsonPath('family.male_count', 2);
    $res->assertJsonPath('family.female_count', 3);
    $res->assertJsonPath('family.pwd_count', 1);
    $res->assertJsonPath('family.senior_count', 1);
    $res->assertJsonPath('family.infant_count', 1);
    $res->assertJsonPath('family.pregnant_lactating_count', 1);
});

test('resident profile update rejects demographic counts exceeding household headcount', function () {
    $user = User::factory()->create(['role' => 'resident']);
    FamilyProfile::create([
        'user_id' => $user->id,
        'headcount' => 4,
        'contact_number' => '09170001111',
        'barangay' => 'Tetuan',
        'qr_code_hash' => 'hash_demo_1',
        'transportation_mode' => 'pedestrian',
    ]);

    // Male + Female = 5 > headcount 4 -> 422
    $badSex = $this->actingAs($user)->putJson('/api/user/profile', [
        'headcount' => 4,
        'head_sex' => 'male',
        'male_count' => 3,
        'female_count' => 2,
        'pwd_count' => 0,
    ]);
    $badSex->assertStatus(422);

    // PWD = 5 > headcount 4 -> 422
    $badPwd = $this->actingAs($user)->putJson('/api/user/profile', [
        'headcount' => 4,
        'head_sex' => 'male',
        'male_count' => 2,
        'female_count' => 2,
        'pwd_count' => 5,
    ]);
    $badPwd->assertStatus(422);

    // Valid update -> 200
    $ok = $this->actingAs($user)->putJson('/api/user/profile', [
        'headcount' => 4,
        'head_sex' => 'female',
        'male_count' => 1,
        'female_count' => 3,
        'pwd_count' => 2,
        'senior_count' => 1,
        'infant_count' => 0,
        'pregnant_lactating_count' => 1,
    ]);
    $ok->assertStatus(200);
    $ok->assertJsonPath('data.female_count', 3);
    $ok->assertJsonPath('data.pwd_count', 2);
});

test('resident registry filters by PWD and sex and exposes demographics summary', function () {
    $admin = User::factory()->create(['role' => 'admin']);

    $u1 = User::factory()->create(['role' => 'resident', 'name' => 'Dela Cruz Family']);
    FamilyProfile::create([
        'user_id' => $u1->id,
        'headcount' => 4,
        'head_sex' => 'female',
        'male_count' => 1,
        'female_count' => 3,
        'pwd_count' => 1,
        'senior_count' => 1,
        'contact_number' => '09171111111',
        'barangay' => 'Tumaga',
        'qr_code_hash' => 'hash_f1',
        'transportation_mode' => 'pedestrian',
    ]);

    $u2 = User::factory()->create(['role' => 'resident', 'name' => 'Reyes Family']);
    FamilyProfile::create([
        'user_id' => $u2->id,
        'headcount' => 3,
        'head_sex' => 'male',
        'male_count' => 3,
        'female_count' => 0,
        'pwd_count' => 0,
        'senior_count' => 0,
        'contact_number' => '09172222222',
        'barangay' => 'Tetuan',
        'qr_code_hash' => 'hash_f2',
        'transportation_mode' => '2_wheel',
    ]);

    $pwdFiltered = $this->actingAs($admin)->getJson('/api/residents?has_pwd=1');
    $pwdFiltered->assertStatus(200);
    expect($pwdFiltered->json('data.data'))->toHaveCount(1);
    expect($pwdFiltered->json('data.data.0.name'))->toBe('Dela Cruz Family');
    expect($pwdFiltered->json('demographics_summary.total_pwd'))->toBe(1);
    expect($pwdFiltered->json('demographics_summary.total_female'))->toBe(3);

    $maleFiltered = $this->actingAs($admin)->getJson('/api/residents?sex=male');
    $maleFiltered->assertStatus(200);
    expect($maleFiltered->json('data.data'))->toHaveCount(2); // both have male_count > 0 or head_sex=male

    $femaleFiltered = $this->actingAs($admin)->getJson('/api/residents?sex=female');
    $femaleFiltered->assertStatus(200);
    expect($femaleFiltered->json('data.data'))->toHaveCount(1);
});

test('SitRep aggregates disaggregated male, female, and PWD counts for active checked-in IDPs', function () {
    $admin = User::factory()->create(['role' => 'admin']);
    $shelter = Shelter::create([
        'name' => 'Tumaga Evacuation Center',
        'barangay' => 'Tumaga',
        'latitude' => 6.935,
        'longitude' => 122.075,
        'max_capacity' => 200,
        'current_occupancy' => 7,
        'status' => 'open',
    ]);

    $u1 = User::factory()->create(['role' => 'resident']);
    $f1 = FamilyProfile::create([
        'user_id' => $u1->id,
        'headcount' => 4,
        'head_sex' => 'female',
        'male_count' => 1,
        'female_count' => 3,
        'pwd_count' => 1,
        'senior_count' => 1,
        'infant_count' => 1,
        'pregnant_lactating_count' => 1,
        'contact_number' => '09173333333',
        'barangay' => 'Tumaga',
        'qr_code_hash' => 'hash_sr1',
        'transportation_mode' => 'pedestrian',
    ]);

    $u2 = User::factory()->create(['role' => 'resident']);
    $f2 = FamilyProfile::create([
        'user_id' => $u2->id,
        'headcount' => 3,
        'head_sex' => 'male',
        'male_count' => 2,
        'female_count' => 1,
        'pwd_count' => 2,
        'senior_count' => 0,
        'infant_count' => 0,
        'pregnant_lactating_count' => 0,
        'contact_number' => '09174444444',
        'barangay' => 'Tumaga',
        'qr_code_hash' => 'hash_sr2',
        'transportation_mode' => 'pedestrian',
    ]);

    EvacuationLog::create([
        'family_profile_id' => $f1->id,
        'shelter_id' => $shelter->id,
        'checked_in_at' => now()->subHour(),
        'recorded_headcount' => 4,
    ]);
    EvacuationLog::create([
        'family_profile_id' => $f2->id,
        'shelter_id' => $shelter->id,
        'checked_in_at' => now()->subMinutes(30),
        'recorded_headcount' => 3,
    ]);

    $res = $this->actingAs($admin)->getJson('/api/reports/sitrep');
    $res->assertStatus(200);
    $res->assertJsonPath('data.population_demographics.male_count', 3);
    $res->assertJsonPath('data.population_demographics.female_count', 4);
    $res->assertJsonPath('data.population_demographics.pwd_count', 3);
    $res->assertJsonPath('data.population_demographics.senior_count', 1);
    $res->assertJsonPath('data.population_demographics.infant_count', 1);
    $res->assertJsonPath('data.population_demographics.pregnant_lactating_count', 1);
});
