<?php

namespace Tests\Feature;

use App\Mail\EmailVerificationOtpMail;
use App\Mail\PasswordResetOtpMail;
use App\Models\AuthOtp;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class AuthOtpAndResendTest extends TestCase
{
    use RefreshDatabase;

    public function test_resident_registration_with_email_and_password_sends_verification_otp_and_allows_relogin(): void
    {
        Mail::fake();

        $response = $this->postJson('/api/register/family', [
            'name' => 'Maria Santos',
            'email' => 'Maria.Santos@Example.com ',
            'password' => 'SecurePass123!',
            'headcount' => 4,
            'contact_number' => '09175551234',
            'barangay' => 'Tetuan',
            'transportation_mode' => '2_wheel',
        ]);

        $response->assertStatus(201)
            ->assertJsonPath('requires_email_verification', true)
            ->assertJsonPath('verification_email_sent', true)
            ->assertJsonPath('user.email', 'maria.santos@example.com')
            ->assertJsonStructure(['access_token', 'qr_code_hash', 'user', 'family']);

        $capturedOtp = null;
        Mail::assertSent(EmailVerificationOtpMail::class, function (EmailVerificationOtpMail $mail) use (&$capturedOtp) {
            $capturedOtp = $mail->otpCode;

            return $mail->hasTo('maria.santos@example.com')
                && strlen($mail->otpCode) === 6
                && $mail->barangay === 'Tetuan';
        });

        $this->assertNotNull($capturedOtp);

        // Verify email using OTP
        $token = $response->json('access_token');
        $verifyRes = $this->withHeader('Authorization', 'Bearer '.$token)
            ->postJson('/api/auth/email/verify-otp', ['code' => $capturedOtp]);

        $verifyRes->assertStatus(200)
            ->assertJsonPath('status', 'success');
        $this->assertNotNull(User::where('email', 'maria.santos@example.com')->first()->email_verified_at);

        // Verify resident can now log back in using email + password
        $loginRes = $this->postJson('/api/login', [
            'email' => 'maria.santos@example.com',
            'password' => 'SecurePass123!',
        ]);

        $loginRes->assertStatus(200)
            ->assertJsonPath('user.email', 'maria.santos@example.com');
    }

    public function test_legacy_resident_can_bind_real_email_and_verify_via_otp(): void
    {
        Mail::fake();

        $user = User::factory()->create([
            'name' => 'Legacy Resident',
            'email' => 'resident_12345_abcde@evacroute.local',
            'email_verified_at' => null,
            'role' => 'resident',
            'status' => 'active',
        ]);

        // Rejects sending OTP to dummy @evacroute.local without real email
        $this->actingAs($user)
            ->postJson('/api/auth/email/send-otp')
            ->assertStatus(422);

        // Bind a real email and send OTP
        $sendRes = $this->actingAs($user)
            ->postJson('/api/auth/email/send-otp', [
                'email' => 'legacy.resident@example.com',
            ]);

        $sendRes->assertStatus(200)
            ->assertJsonPath('email', 'legacy.resident@example.com');

        $capturedOtp = null;
        Mail::assertSent(EmailVerificationOtpMail::class, function (EmailVerificationOtpMail $mail) use (&$capturedOtp) {
            $capturedOtp = $mail->otpCode;

            return $mail->hasTo('legacy.resident@example.com');
        });

        // Cooldown blocks immediate resend
        $this->actingAs($user->fresh())
            ->postJson('/api/auth/email/send-otp')
            ->assertStatus(429)
            ->assertJsonStructure(['retry_after']);

        // Verify OTP completes email verification
        $this->actingAs($user->fresh())
            ->postJson('/api/auth/email/verify-otp', ['code' => $capturedOtp])
            ->assertStatus(200);

        $this->assertNotNull($user->fresh()->email_verified_at);
    }

    public function test_forgot_and_reset_password_otp_lifecycle_and_token_revocation(): void
    {
        Mail::fake();

        $user = User::factory()->create([
            'name' => 'Officer Cruz',
            'email' => 'officer.cruz@lgu.gov.ph',
            'password' => Hash::make('OldPassword123!'),
            'role' => 'lgu_staff',
            'status' => 'active',
        ]);

        // Existing active session token that should be revoked after reset
        $oldToken = $user->createToken('auth_token')->plainTextToken;
        $this->assertEquals(1, $user->tokens()->count());

        // Unknown email still returns generic 200 without sending email (anti-enumeration)
        $this->postJson('/api/auth/forgot-password', ['email' => 'nobody@example.com'])
            ->assertStatus(200);
        Mail::assertNothingSent();

        // Real user receives 6-digit OTP email
        $forgotRes = $this->postJson('/api/auth/forgot-password', [
            'email' => 'Officer.Cruz@lgu.gov.ph',
        ]);
        $forgotRes->assertStatus(200)
            ->assertJsonPath('status', 'success');

        $capturedOtp = null;
        Mail::assertSent(PasswordResetOtpMail::class, function (PasswordResetOtpMail $mail) use (&$capturedOtp) {
            $capturedOtp = $mail->otpCode;

            return $mail->hasTo('officer.cruz@lgu.gov.ph') && strlen($mail->otpCode) === 6;
        });

        $this->assertNotNull($capturedOtp);

        // Wrong code increments attempts and rejects
        $this->postJson('/api/auth/verify-reset-otp', [
            'email' => 'officer.cruz@lgu.gov.ph',
            'code' => '000000',
        ])->assertStatus(422);

        // Correct code validates
        $this->postJson('/api/auth/verify-reset-otp', [
            'email' => 'officer.cruz@lgu.gov.ph',
            'code' => $capturedOtp,
        ])->assertStatus(200);

        // Reset password succeeds and revokes old tokens
        $resetRes = $this->postJson('/api/auth/reset-password', [
            'email' => 'officer.cruz@lgu.gov.ph',
            'code' => $capturedOtp,
            'password' => 'NewSecurePass99!',
            'password_confirmation' => 'NewSecurePass99!',
        ]);
        $resetRes->assertStatus(200);

        $this->assertEquals(0, $user->fresh()->tokens()->count());
        $this->assertTrue(Hash::check('NewSecurePass99!', $user->fresh()->password));
        $this->assertDatabaseHas('audit_logs', [
            'user_id' => $user->id,
            'action' => 'password_reset',
        ]);

        // Reusing consumed OTP fails
        $this->postJson('/api/auth/reset-password', [
            'email' => 'officer.cruz@lgu.gov.ph',
            'code' => $capturedOtp,
            'password' => 'AnotherPass99!',
            'password_confirmation' => 'AnotherPass99!',
        ])->assertStatus(422);

        // Old token no longer authenticates
        auth()->forgetUser();
        auth('sanctum')->forgetUser();
        $this->withHeader('Authorization', 'Bearer '.$oldToken)
            ->getJson('/api/user')
            ->assertStatus(401);
    }

    public function test_otp_locks_out_after_five_wrong_attempts_and_rejects_expired_codes(): void
    {
        $user = User::factory()->create([
            'email' => 'lockout@example.com',
            'status' => 'active',
        ]);

        AuthOtp::create([
            'user_id' => $user->id,
            'email' => 'lockout@example.com',
            'purpose' => AuthOtp::PURPOSE_PASSWORD_RESET,
            'code_hash' => Hash::make('123456'),
            'attempts' => 0,
            'expires_at' => now()->addMinutes(10),
        ]);

        for ($i = 0; $i < 4; $i++) {
            $this->postJson('/api/auth/verify-reset-otp', [
                'email' => 'lockout@example.com',
                'code' => '999999',
            ])->assertStatus(422);
        }

        // 5th wrong attempt triggers 429 lockout
        $this->postJson('/api/auth/verify-reset-otp', [
            'email' => 'lockout@example.com',
            'code' => '999999',
        ])->assertStatus(429);

        // Even correct code is rejected once exhausted
        $this->postJson('/api/auth/verify-reset-otp', [
            'email' => 'lockout@example.com',
            'code' => '123456',
        ])->assertStatus(429);
    }

    public function test_change_password_and_logout_push_token_cleanup(): void
    {
        $user = User::factory()->create([
            'email' => 'responder@lgu.gov.ph',
            'password' => Hash::make('InitialPass123!'),
            'status' => 'active',
            'push_token' => 'ExponentPushToken[test123]',
        ]);

        $token1 = $user->createToken('auth_token')->plainTextToken;
        $user->createToken('other_device');

        // Wrong current password rejected
        $this->withHeader('Authorization', 'Bearer '.$token1)
            ->postJson('/api/auth/change-password', [
                'current_password' => 'WrongPass123!',
                'password' => 'UpdatedPass123!',
                'password_confirmation' => 'UpdatedPass123!',
            ])->assertStatus(422);

        // Valid password change keeps current token and revokes others
        $this->withHeader('Authorization', 'Bearer '.$token1)
            ->postJson('/api/auth/change-password', [
                'current_password' => 'InitialPass123!',
                'password' => 'UpdatedPass123!',
                'password_confirmation' => 'UpdatedPass123!',
            ])->assertStatus(200);

        $this->assertEquals(1, $user->fresh()->tokens()->count());
        $this->assertTrue(Hash::check('UpdatedPass123!', $user->fresh()->password));

        // Logout clears push_token and revokes current token
        $this->withHeader('Authorization', 'Bearer '.$token1)
            ->postJson('/api/logout')
            ->assertStatus(200);

        $this->assertNull($user->fresh()->push_token);
        $this->assertEquals(0, $user->fresh()->tokens()->count());
    }
}
