<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Mail\EmailVerificationOtpMail;
use App\Mail\PasswordResetOtpMail;
use App\Models\AuditLog;
use App\Models\AuthOtp;
use App\Models\FamilyProfile;
use App\Models\RescueUnit;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

class AuthController extends Controller
{
    public function login(Request $request)
    {
        $request->validate([
            'email' => 'required|string',
            'password' => 'required|string',
        ]);

        $loginInput = trim((string) $request->email);
        $loginInputLower = strtolower($loginInput);

        // 1. Primary lookup by case-insensitive, whitespace-trimmed email
        $user = User::whereRaw('LOWER(TRIM(email)) = ?', [$loginInputLower])->first();

        // 2. Fallback lookup by staff / resident full name or username identifier
        if (! $user) {
            $user = User::whereRaw('LOWER(TRIM(name)) = ?', [$loginInputLower])->first();
        }

        // 3. Fallback lookup by household contact number
        if (! $user) {
            $user = User::whereHas('familyProfile', function ($q) use ($loginInput) {
                $q->where('contact_number', $loginInput);
            })->first();
        }

        if (! $user || ! Hash::check($request->password, $user->password)) {
            return response()->json(['message' => 'Invalid credentials'], 401);
        }

        if ($user->status === 'inactive') {
            return response()->json(['message' => 'Your account is deactivated. Please contact an administrator.'], 403);
        }

        $token = $user->createToken('auth_token')->plainTextToken;

        if ($request->hasSession()) {
            \Illuminate\Support\Facades\Auth::guard('web')->login($user);
            $request->session()->regenerate();
        }

        $user->load(['familyProfile', 'assignedRescueUnit', 'rescueUnits', 'assignedShelter']);

        return response()->json([
            'access_token' => $token,
            'user' => $user,
        ]);
    }

    public function registerFamily(Request $request)
    {
        if ($request->filled('email')) {
            $request->merge(['email' => strtolower(trim((string) $request->input('email')))]);
        }

        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'headcount' => 'required|integer|min:1|max:50',
            'head_sex' => 'nullable|in:male,female,other,unspecified',
            'male_count' => 'nullable|integer|min:0|max:50',
            'female_count' => 'nullable|integer|min:0|max:50',
            'pwd_count' => 'nullable|integer|min:0|max:50',
            'senior_count' => 'nullable|integer|min:0|max:50',
            'infant_count' => 'nullable|integer|min:0|max:50',
            'pregnant_lactating_count' => 'nullable|integer|min:0|max:50',
            'contact_number' => ['required', 'string', 'unique:family_profiles,contact_number', 'regex:/^\+?[0-9\s\-]+$/'],
            'barangay' => 'required|string|max:255',
            'transportation_mode' => 'required|in:pedestrian,2_wheel,4_wheel',
            'email' => 'nullable|email|unique:users,email',
            'password' => 'required_with:email|nullable|string|min:8',
        ], [
            'contact_number.unique' => 'This mobile / contact number is already registered to an existing household.',
            'email.unique' => 'This email address is already registered. Try signing in or resetting your password.',
        ]);

        if ($demoError = $this->validateDemographicBounds((int) $validated['headcount'], $validated)) {
            return response()->json([
                'status' => 'error',
                'message' => $demoError,
                'errors' => ['demographics' => [$demoError]],
            ], 422);
        }

        $hasRealEmail = ! empty($validated['email']);
        $verificationOtpCode = null;

        DB::beginTransaction();
        try {
            $qrHash = 'hash_'.bin2hex(random_bytes(8));
            $email = $hasRealEmail
                ? $validated['email']
                : 'resident_'.time().'_'.Str::random(5).'@evacroute.local';

            $user = User::create([
                'name' => trim($validated['name']),
                'email' => $email,
                'password' => $hasRealEmail ? $validated['password'] : Hash::make(Str::random(16)),
                'role' => 'resident',
            ]);

            $family = FamilyProfile::create([
                'user_id' => $user->id,
                'headcount' => $validated['headcount'],
                'head_sex' => $validated['head_sex'] ?? 'unspecified',
                'male_count' => (int) ($validated['male_count'] ?? 0),
                'female_count' => (int) ($validated['female_count'] ?? 0),
                'pwd_count' => (int) ($validated['pwd_count'] ?? 0),
                'senior_count' => (int) ($validated['senior_count'] ?? 0),
                'infant_count' => (int) ($validated['infant_count'] ?? 0),
                'pregnant_lactating_count' => (int) ($validated['pregnant_lactating_count'] ?? 0),
                'contact_number' => trim($validated['contact_number']),
                'barangay' => trim($validated['barangay']),
                'transportation_mode' => $validated['transportation_mode'],
                'qr_code_hash' => $qrHash,
            ]);

            if ($hasRealEmail) {
                $verificationOtpCode = $this->issueOtp(
                    email: $email,
                    purpose: AuthOtp::PURPOSE_EMAIL_VERIFICATION,
                    userId: $user->id,
                    ttlMinutes: 15,
                );
            }

            $user->setRelation('familyProfile', $family);
            $token = $user->createToken('auth_token')->plainTextToken;

            DB::commit();

            $verificationEmailSent = false;
            if ($hasRealEmail && $verificationOtpCode !== null) {
                try {
                    Mail::to($email)->send(new EmailVerificationOtpMail(
                        recipientName: $user->name,
                        otpCode: $verificationOtpCode,
                        barangay: $family->barangay,
                        qrCodeHash: $qrHash,
                        expiresInMinutes: 15,
                    ));
                    $verificationEmailSent = true;
                } catch (\Throwable $mailError) {
                    Log::warning('Verification OTP email failed during registration: '.$mailError->getMessage());
                }
            }

            return response()->json([
                'access_token' => $token,
                'qr_code_hash' => $qrHash,
                'user' => $user,
                'family' => $family,
                'requires_email_verification' => $hasRealEmail,
                'verification_email_sent' => $verificationEmailSent,
            ], 201);
        } catch (\Exception $e) {
            DB::rollBack();
            Log::error('Family registration failed: '.$e->getMessage());

            return response()->json(['message' => 'Registration failed. Please try again.'], 500);
        }
    }

    public function forgotPassword(Request $request)
    {
        $request->merge(['email' => strtolower(trim((string) $request->input('email')))]);

        $validated = $request->validate([
            'email' => 'required|email',
        ]);

        $email = $validated['email'];
        $cooldown = $this->getOtpCooldownSeconds($email, AuthOtp::PURPOSE_PASSWORD_RESET);
        if ($cooldown > 0) {
            return response()->json([
                'status' => 'error',
                'message' => "Please wait {$cooldown} seconds before requesting another reset code.",
                'retry_after' => $cooldown,
            ], 429);
        }

        $user = User::whereRaw('LOWER(TRIM(email)) = ?', [$email])->first();

        if ($user && $user->status !== 'inactive' && ! str_ends_with(strtolower($user->email), '@evacroute.local')) {
            $otpCode = $this->issueOtp(
                email: $email,
                purpose: AuthOtp::PURPOSE_PASSWORD_RESET,
                userId: $user->id,
                ttlMinutes: 10,
            );

            try {
                Mail::to($email)->send(new PasswordResetOtpMail(
                    recipientName: $user->name,
                    otpCode: $otpCode,
                    expiresInMinutes: 10,
                ));
            } catch (\Throwable $mailError) {
                Log::error('Password reset OTP email failed: '.$mailError->getMessage());

                return response()->json([
                    'status' => 'error',
                    'message' => 'Unable to send reset email right now. Please try again shortly.',
                ], 503);
            }
        }

        return response()->json([
            'status' => 'success',
            'message' => 'If an active account matches that email, a 6-digit reset code has been sent.',
            'expires_in_minutes' => 10,
        ]);
    }

    public function verifyResetOtp(Request $request)
    {
        $request->merge(['email' => strtolower(trim((string) $request->input('email')))]);

        $validated = $request->validate([
            'email' => 'required|email',
            'code' => 'required|digits:6',
        ]);

        $result = $this->validateOtpCode($validated['email'], AuthOtp::PURPOSE_PASSWORD_RESET, $validated['code']);
        if ($result['error'] !== null) {
            return response()->json([
                'status' => 'error',
                'message' => $result['error'],
            ], $result['status']);
        }

        return response()->json([
            'status' => 'success',
            'message' => 'Reset code verified.',
        ]);
    }

    public function resetPassword(Request $request)
    {
        $request->merge(['email' => strtolower(trim((string) $request->input('email')))]);

        $validated = $request->validate([
            'email' => 'required|email',
            'code' => 'required|digits:6',
            'password' => 'required|string|min:8|confirmed',
        ]);

        $result = $this->validateOtpCode($validated['email'], AuthOtp::PURPOSE_PASSWORD_RESET, $validated['code']);
        if ($result['error'] !== null) {
            return response()->json([
                'status' => 'error',
                'message' => $result['error'],
            ], $result['status']);
        }

        /** @var AuthOtp $otp */
        $otp = $result['otp'];
        $user = User::whereRaw('LOWER(TRIM(email)) = ?', [$validated['email']])->first();

        if (! $user || $user->status === 'inactive') {
            return response()->json([
                'status' => 'error',
                'message' => 'Account unavailable for password reset.',
            ], 403);
        }

        DB::transaction(function () use ($user, $otp, $validated, $request) {
            $user->update(['password' => $validated['password']]);
            $otp->update(['consumed_at' => now()]);
            $user->tokens()->delete();

            AuditLog::create([
                'user_id' => $user->id,
                'action' => 'password_reset',
                'ip_address' => $request->ip(),
                'old_values' => null,
                'new_values' => ['email' => $user->email],
            ]);
        });

        return response()->json([
            'status' => 'success',
            'message' => 'Password updated successfully. Please sign in with your new password.',
        ]);
    }

    public function sendEmailVerificationOtp(Request $request)
    {
        $user = $request->user();

        if ($request->filled('email')) {
            $request->merge(['email' => strtolower(trim((string) $request->input('email')))]);
            $validated = $request->validate([
                'email' => 'required|email|unique:users,email,'.$user->id,
            ]);

            if (strtolower($user->email) !== $validated['email']) {
                $user->email = $validated['email'];
                $user->email_verified_at = null;
                $user->save();
            }
        }

        if ($user->email_verified_at !== null) {
            return response()->json([
                'status' => 'already_verified',
                'message' => 'Your email address is already verified.',
                'user' => $user->load(['familyProfile', 'assignedRescueUnit', 'rescueUnits', 'assignedShelter']),
            ]);
        }

        if (str_ends_with(strtolower($user->email), '@evacroute.local')) {
            return response()->json([
                'status' => 'error',
                'message' => 'Please enter a valid personal email address to verify your account.',
            ], 422);
        }

        $email = strtolower(trim($user->email));
        $cooldown = $this->getOtpCooldownSeconds($email, AuthOtp::PURPOSE_EMAIL_VERIFICATION);
        if ($cooldown > 0) {
            return response()->json([
                'status' => 'error',
                'message' => "Please wait {$cooldown} seconds before requesting another verification code.",
                'retry_after' => $cooldown,
            ], 429);
        }

        $otpCode = $this->issueOtp(
            email: $email,
            purpose: AuthOtp::PURPOSE_EMAIL_VERIFICATION,
            userId: $user->id,
            ttlMinutes: 15,
        );

        $family = $user->familyProfile;

        try {
            Mail::to($email)->send(new EmailVerificationOtpMail(
                recipientName: $user->name,
                otpCode: $otpCode,
                barangay: $family?->barangay,
                qrCodeHash: $family?->qr_code_hash,
                expiresInMinutes: 15,
            ));
        } catch (\Throwable $mailError) {
            Log::error('Verification OTP email failed: '.$mailError->getMessage());

            return response()->json([
                'status' => 'error',
                'message' => 'Unable to send verification email right now. Please try again shortly.',
            ], 503);
        }

        return response()->json([
            'status' => 'success',
            'message' => 'Verification code sent to your email.',
            'email' => $email,
            'expires_in_minutes' => 15,
        ]);
    }

    public function verifyEmailOtp(Request $request)
    {
        $validated = $request->validate([
            'code' => 'required|digits:6',
        ]);

        $user = $request->user();
        $email = strtolower(trim($user->email));

        if ($user->email_verified_at !== null) {
            return response()->json([
                'status' => 'success',
                'message' => 'Your email address is already verified.',
                'user' => $user->load(['familyProfile', 'assignedRescueUnit', 'rescueUnits', 'assignedShelter']),
            ]);
        }

        $result = $this->validateOtpCode($email, AuthOtp::PURPOSE_EMAIL_VERIFICATION, $validated['code']);
        if ($result['error'] !== null) {
            return response()->json([
                'status' => 'error',
                'message' => $result['error'],
            ], $result['status']);
        }

        /** @var AuthOtp $otp */
        $otp = $result['otp'];

        DB::transaction(function () use ($user, $otp) {
            $user->forceFill(['email_verified_at' => now()])->save();
            $otp->update(['consumed_at' => now()]);
        });

        return response()->json([
            'status' => 'success',
            'message' => 'Email verified successfully.',
            'user' => $user->fresh()->load(['familyProfile', 'assignedRescueUnit', 'rescueUnits', 'assignedShelter']),
        ]);
    }

    public function changePassword(Request $request)
    {
        $validated = $request->validate([
            'current_password' => 'required|string',
            'password' => 'required|string|min:8|confirmed',
        ]);

        $user = $request->user();

        if (! Hash::check($validated['current_password'], $user->password)) {
            return response()->json([
                'status' => 'error',
                'message' => 'Current password is incorrect.',
            ], 422);
        }

        $currentTokenId = $user->currentAccessToken()?->id;

        DB::transaction(function () use ($user, $validated, $currentTokenId, $request) {
            $user->update(['password' => $validated['password']]);

            if ($currentTokenId) {
                $user->tokens()->where('id', '!=', $currentTokenId)->delete();
            }

            AuditLog::create([
                'user_id' => $user->id,
                'action' => 'password_change',
                'ip_address' => $request->ip(),
                'old_values' => null,
                'new_values' => ['email' => $user->email],
            ]);
        });

        return response()->json([
            'status' => 'success',
            'message' => 'Password updated successfully.',
        ]);
    }

    private function issueOtp(string $email, string $purpose, ?int $userId, int $ttlMinutes): string
    {
        AuthOtp::where('email', $email)
            ->where('purpose', $purpose)
            ->whereNull('consumed_at')
            ->update(['consumed_at' => now()]);

        $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);

        AuthOtp::create([
            'user_id' => $userId,
            'email' => $email,
            'purpose' => $purpose,
            'code_hash' => Hash::make($code),
            'attempts' => 0,
            'expires_at' => now()->addMinutes($ttlMinutes),
        ]);

        return $code;
    }

    private function getOtpCooldownSeconds(string $email, string $purpose, int $cooldownSeconds = 60): int
    {
        $latest = AuthOtp::where('email', $email)
            ->where('purpose', $purpose)
            ->latest('created_at')
            ->first();

        if (! $latest || ! $latest->created_at) {
            return 0;
        }

        $elapsed = (int) $latest->created_at->diffInSeconds(now());
        $remaining = $cooldownSeconds - $elapsed;

        return $remaining > 0 ? $remaining : 0;
    }

    /**
     * @return array{otp: ?AuthOtp, error: ?string, status: int}
     */
    private function validateOtpCode(string $email, string $purpose, string $code): array
    {
        $otp = AuthOtp::where('email', $email)
            ->where('purpose', $purpose)
            ->whereNull('consumed_at')
            ->latest('id')
            ->first();

        if (! $otp) {
            return [
                'otp' => null,
                'error' => 'Invalid or expired verification code. Please request a new code.',
                'status' => 422,
            ];
        }

        if ($otp->isExpired()) {
            $otp->update(['consumed_at' => now()]);

            return [
                'otp' => null,
                'error' => 'This verification code has expired. Please request a new code.',
                'status' => 422,
            ];
        }

        if ($otp->isExhausted()) {
            return [
                'otp' => null,
                'error' => 'Too many incorrect attempts. Please request a new verification code.',
                'status' => 429,
            ];
        }

        if (! Hash::check($code, $otp->code_hash)) {
            $otp->increment('attempts');
            $remaining = max(0, AuthOtp::MAX_ATTEMPTS - $otp->fresh()->attempts);

            return [
                'otp' => null,
                'error' => $remaining > 0
                    ? "Incorrect verification code. {$remaining} attempt(s) remaining."
                    : 'Too many incorrect attempts. Please request a new verification code.',
                'status' => $remaining > 0 ? 422 : 429,
            ];
        }

        return ['otp' => $otp, 'error' => null, 'status' => 200];
    }

    public function getStaff(Request $request)
    {
        $query = User::with([
            'rescueUnits:id,name,call_sign,unit_type,status,assigned_personnel_id',
            'assignedRescueUnit:id,name,call_sign,unit_type,status,capacity_persons,contact_number',
            'assignedShelter:id,name,barangay,status,max_capacity,current_occupancy'
        ])
            ->whereIn('role', ['admin', 'lgu_staff']);

        $agency = $request->query('agency');
        if ($agency === 'cdrmo' || $agency === 'cdrrmo') {
            $query->where(function ($q) {
                $q->whereIn('operator_type', ['rescue', 'cdrrmo']);
            });
        } elseif ($agency === 'cswdo') {
            $query->whereIn('operator_type', ['logistics', 'scanner']);
        }

        $staff = $query->orderBy('name')->get();

        return response()->json(['status' => 'success', 'data' => $staff]);
    }

    public function storeStaff(Request $request)
    {
        // Normalize email and name before validation
        if ($request->has('email')) {
            $request->merge(['email' => strtolower(trim((string) $request->email))]);
        }
        if ($request->has('name')) {
            $request->merge(['name' => trim((string) $request->name)]);
        }

        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'email' => 'required|email|unique:users,email',
            'password' => 'required|string|min:6',
            'role' => 'required|in:admin,lgu_staff',
            'operator_type' => 'nullable|string|in:admin,general,rescue,scanner,logistics',
            'status' => 'required|in:active,inactive',
            'assigned_rescue_unit_id' => 'nullable|exists:rescue_units,id',
            'assigned_shelter_id' => 'nullable|exists:shelters,id',
            'rescue_role' => 'nullable|string|max:50',
            'create_rescue_unit' => 'nullable|boolean',
            'rescue_unit_name' => 'nullable|required_if:create_rescue_unit,true|string|max:255',
            'rescue_call_sign' => 'nullable|required_if:create_rescue_unit,true|string|max:50|unique:rescue_units,call_sign',
            'rescue_unit_type' => 'nullable|required_if:create_rescue_unit,true|in:water_rescue,medical_ambulance,high_clearance_truck',
            'rescue_capacity' => 'nullable|integer|min:1|max:100',
            'rescue_contact' => 'nullable|string|max:50',
            'existing_rescue_unit_id' => 'nullable|exists:rescue_units,id',
        ]);

        if (($validated['role'] ?? '') === 'admin' || ($validated['operator_type'] ?? '') === 'admin') {
            return response()->json([
                'status' => 'error',
                'message' => 'System administrator accounts are exempted from operator registration.',
            ], 422);
        }

        $operatorType = $validated['operator_type'] ?? 'general';
        $assignedRescueUnitId = $validated['assigned_rescue_unit_id'] ?? $validated['existing_rescue_unit_id'] ?? null;
        $assignedShelterId = $operatorType === 'scanner' ? ($validated['assigned_shelter_id'] ?? null) : null;
        $rescueRole = $validated['rescue_role'] ?? ($operatorType === 'rescue' ? 'crew' : null);

        $staff = User::create([
            'name' => trim($validated['name']),
            'email' => strtolower(trim($validated['email'])),
            'password' => $validated['password'], // User model automatically casts password => 'hashed'
            'role' => $validated['role'],
            'operator_type' => $operatorType,
            'assigned_rescue_unit_id' => $assignedRescueUnitId,
            'assigned_shelter_id' => $assignedShelterId,
            'rescue_role' => $rescueRole,
            'status' => $validated['status'],
        ]);

        // If rescue operator and creating a new unit on the fly
        if ($operatorType === 'rescue') {
            if (!empty($validated['create_rescue_unit']) && !empty($validated['rescue_call_sign'])) {
                $newUnit = RescueUnit::create([
                    'name' => $validated['rescue_unit_name'],
                    'call_sign' => strtoupper($validated['rescue_call_sign']),
                    'unit_type' => $validated['rescue_unit_type'] ?? 'water_rescue',
                    'capacity_persons' => $validated['rescue_capacity'] ?? 6,
                    'contact_number' => $validated['rescue_contact'] ?? null,
                    'assigned_personnel_id' => $staff->id,
                    'status' => 'standby',
                    'current_latitude' => 6.9214,
                    'current_longitude' => 122.0790,
                ]);

                $staff->update(['assigned_rescue_unit_id' => $newUnit->id]);
            } elseif ($assignedRescueUnitId) {
                // Link if unit doesn't have assigned_personnel_id
                $unit = RescueUnit::find($assignedRescueUnitId);
                if ($unit && empty($unit->assigned_personnel_id)) {
                    $unit->update(['assigned_personnel_id' => $staff->id]);
                }
            }
        }

        AuditLog::create([
            'user_id' => auth()->id(),
            'action' => 'staff_create',
            'ip_address' => $request->ip(),
            'old_values' => null,
            'new_values' => [
                'id' => $staff->id,
                'name' => $staff->name,
                'email' => $staff->email,
                'role' => $staff->role,
                'operator_type' => $staff->operator_type,
                'assigned_rescue_unit_id' => $staff->assigned_rescue_unit_id,
                'assigned_shelter_id' => $staff->assigned_shelter_id,
                'rescue_role' => $staff->rescue_role,
                'status' => $staff->status,
            ],
        ]);

        return response()->json([
            'status' => 'success',
            'message' => 'Staff operator created successfully.',
            'data' => $staff->load(['rescueUnits', 'assignedRescueUnit', 'assignedShelter']),
        ], 201);
    }

    public function updateStaff(Request $request, $id)
    {
        $user = User::findOrFail($id);

        if ($user->role === 'admin' && auth()->user()->role !== 'admin') {
            return response()->json(['status' => 'error', 'message' => 'Only System Administrators can manage administrator accounts.'], 403);
        }

        $oldValues = [
            'id' => $user->id,
            'name' => $user->name,
            'email' => $user->email,
            'role' => $user->role,
            'operator_type' => $user->operator_type,
            'assigned_rescue_unit_id' => $user->assigned_rescue_unit_id,
            'assigned_shelter_id' => $user->assigned_shelter_id,
            'rescue_role' => $user->rescue_role,
            'status' => $user->status,
        ];

        // Normalize email and name before validation
        if ($request->has('email')) {
            $request->merge(['email' => strtolower(trim((string) $request->email))]);
        }
        if ($request->has('name')) {
            $request->merge(['name' => trim((string) $request->name)]);
        }

        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'email' => 'required|email|unique:users,email,'.$user->id,
            'password' => 'nullable|string|min:6',
            'role' => 'required|in:admin,lgu_staff',
            'operator_type' => 'nullable|string|in:admin,general,rescue,scanner,logistics',
            'status' => 'required|in:active,inactive',
            'assigned_rescue_unit_id' => 'nullable|exists:rescue_units,id',
            'assigned_shelter_id' => 'nullable|exists:shelters,id',
            'rescue_role' => 'nullable|string|max:50',
            'existing_rescue_unit_id' => 'nullable|exists:rescue_units,id',
        ]);

        $operatorType = $validated['operator_type'] ?? ($validated['role'] === 'admin' ? 'admin' : ($user->operator_type ?? 'general'));
        if ($validated['role'] === 'admin') {
            $operatorType = 'admin';
        }

        $assignedRescueUnitId = array_key_exists('assigned_rescue_unit_id', $validated)
            ? $validated['assigned_rescue_unit_id']
            : ($validated['existing_rescue_unit_id'] ?? $user->assigned_rescue_unit_id);

        $assignedShelterId = $operatorType === 'scanner'
            ? ($validated['assigned_shelter_id'] ?? $user->assigned_shelter_id)
            : null;

        $rescueRole = array_key_exists('rescue_role', $validated)
            ? $validated['rescue_role']
            : $user->rescue_role;

        $updateData = [
            'name' => trim($validated['name']),
            'email' => strtolower(trim($validated['email'])),
            'role' => $validated['role'],
            'operator_type' => $operatorType,
            'assigned_rescue_unit_id' => $assignedRescueUnitId,
            'assigned_shelter_id' => $assignedShelterId,
            'rescue_role' => $operatorType === 'rescue' ? $rescueRole : null,
            'status' => $validated['status'],
        ];

        if (! empty($validated['password'])) {
            $updateData['password'] = $validated['password'];
        }

        $user->update($updateData);

        if ($operatorType === 'rescue' && !empty($assignedRescueUnitId)) {
            $unit = RescueUnit::find($assignedRescueUnitId);
            if ($unit && empty($unit->assigned_personnel_id)) {
                $unit->update(['assigned_personnel_id' => $user->id]);
            }
        }

        AuditLog::create([
            'user_id' => auth()->id(),
            'action' => 'staff_update',
            'ip_address' => $request->ip(),
            'old_values' => $oldValues,
            'new_values' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'role' => $user->role,
                'operator_type' => $user->operator_type,
                'assigned_rescue_unit_id' => $user->assigned_rescue_unit_id,
                'assigned_shelter_id' => $user->assigned_shelter_id,
                'rescue_role' => $user->rescue_role,
                'status' => $user->status,
            ],
        ]);

        return response()->json([
            'status' => 'success',
            'message' => 'Staff operator updated successfully.',
            'data' => $user->load(['rescueUnits', 'assignedRescueUnit', 'assignedShelter']),
        ]);
    }

    public function deleteStaff($id)
    {
        $user = User::findOrFail($id);

        // Prevent deleting yourself
        if (auth()->id() == $user->id) {
            return response()->json(['status' => 'error', 'message' => 'Cannot revoke your own account.'], 400);
        }

        // Prevent non-admin users from revoking an admin account
        if ($user->role === 'admin' && auth()->user()->role !== 'admin') {
            return response()->json(['status' => 'error', 'message' => 'Only System Administrators can manage administrator accounts.'], 403);
        }

        $oldValues = [
            'id' => $user->id,
            'name' => $user->name,
            'email' => $user->email,
            'role' => $user->role,
            'status' => $user->status,
        ];

        // Revoke tokens
        $user->tokens()->delete();
        $user->update(['status' => 'inactive']);

        AuditLog::create([
            'user_id' => auth()->id(),
            'action' => 'staff_deactivate',
            'ip_address' => request()->ip(),
            'old_values' => $oldValues,
            'new_values' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'role' => $user->role,
                'status' => 'inactive',
            ],
        ]);

        return response()->json(['status' => 'success', 'message' => 'Staff operator revoked successfully.']);
    }

    /**
     * Store or update the Expo Push Token for the authenticated user.
     * Called on every mobile app launch — idempotent via update().
     * Allows the backend to send server-initiated push notifications via Expo's Push API.
     */
    public function storePushToken(Request $request)
    {
        $validated = $request->validate([
            'push_token' => 'required|string|max:255',
        ]);

        $request->user()->update(['push_token' => $validated['push_token']]);

        return response()->json([
            'status' => 'success',
            'message' => 'Push token registered successfully.',
        ]);
    }

    private function validateDemographicBounds(int $headcount, array $data): ?string
    {
        $male = (int) ($data['male_count'] ?? 0);
        $female = (int) ($data['female_count'] ?? 0);
        if (($male + $female) > $headcount) {
            return "Male ({$male}) + Female ({$female}) count cannot exceed total household headcount ({$headcount}).";
        }

        foreach ([
            'pwd_count' => 'PWD',
            'senior_count' => 'Senior citizen',
            'infant_count' => 'Infant',
            'pregnant_lactating_count' => 'Pregnant / lactating',
        ] as $field => $label) {
            $val = (int) ($data[$field] ?? 0);
            if ($val > $headcount) {
                return "{$label} count ({$val}) cannot exceed total household headcount ({$headcount}).";
            }
        }

        return null;
    }

    /**
     * Resident updates their household profile and disaggregated demographic counts.
     * Route: PUT|PATCH /api/user/profile  (auth:sanctum)
     */
    public function updateFamilyProfile(Request $request)
    {
        $user = $request->user();
        $family = $user->familyProfile;

        if (! $family) {
            return response()->json([
                'status' => 'error',
                'message' => 'Household profile not found for this account.',
            ], 404);
        }

        $validated = $request->validate([
            'name' => 'nullable|string|max:255',
            'headcount' => 'nullable|integer|min:1|max:50',
            'barangay' => 'nullable|string|max:255',
            'transportation_mode' => 'nullable|in:pedestrian,2_wheel,4_wheel',
            'head_sex' => 'nullable|in:male,female,other,unspecified',
            'male_count' => 'nullable|integer|min:0|max:50',
            'female_count' => 'nullable|integer|min:0|max:50',
            'pwd_count' => 'nullable|integer|min:0|max:50',
            'senior_count' => 'nullable|integer|min:0|max:50',
            'infant_count' => 'nullable|integer|min:0|max:50',
            'pregnant_lactating_count' => 'nullable|integer|min:0|max:50',
        ]);

        $effectiveHeadcount = (int) ($validated['headcount'] ?? $family->headcount ?? 1);
        $mergedCounts = [
            'male_count' => array_key_exists('male_count', $validated) ? (int) $validated['male_count'] : (int) ($family->male_count ?? 0),
            'female_count' => array_key_exists('female_count', $validated) ? (int) $validated['female_count'] : (int) ($family->female_count ?? 0),
            'pwd_count' => array_key_exists('pwd_count', $validated) ? (int) $validated['pwd_count'] : (int) ($family->pwd_count ?? 0),
            'senior_count' => array_key_exists('senior_count', $validated) ? (int) $validated['senior_count'] : (int) ($family->senior_count ?? 0),
            'infant_count' => array_key_exists('infant_count', $validated) ? (int) $validated['infant_count'] : (int) ($family->infant_count ?? 0),
            'pregnant_lactating_count' => array_key_exists('pregnant_lactating_count', $validated) ? (int) $validated['pregnant_lactating_count'] : (int) ($family->pregnant_lactating_count ?? 0),
        ];

        if ($demoError = $this->validateDemographicBounds($effectiveHeadcount, $mergedCounts)) {
            return response()->json([
                'status' => 'error',
                'message' => $demoError,
                'errors' => ['demographics' => [$demoError]],
            ], 422);
        }

        if (! empty($validated['name'])) {
            $user->update(['name' => trim($validated['name'])]);
        }

        $family->update(array_merge(
            array_filter([
                'headcount' => $effectiveHeadcount,
                'barangay' => isset($validated['barangay']) ? trim($validated['barangay']) : null,
                'transportation_mode' => $validated['transportation_mode'] ?? null,
                'head_sex' => $validated['head_sex'] ?? null,
            ], fn ($v) => $v !== null),
            $mergedCounts
        ));

        $family->refresh();
        $user->load(['familyProfile', 'assignedRescueUnit', 'rescueUnits', 'assignedShelter']);

        return response()->json([
            'status' => 'success',
            'message' => 'Household demographic profile updated successfully.',
            'data' => $family,
            'user' => $user,
        ]);
    }

    public function updateLocation(Request $request)
    {
        $validated = $request->validate([
            'latitude' => 'required|numeric',
            'longitude' => 'required|numeric',
        ]);

        $user = $request->user();
        $user->update([
            'last_latitude' => $validated['latitude'],
            'last_longitude' => $validated['longitude'],
        ]);

        if ($user->assigned_rescue_unit_id) {
            \App\Models\RescueUnit::where('id', $user->assigned_rescue_unit_id)->update([
                'current_latitude' => $validated['latitude'],
                'current_longitude' => $validated['longitude'],
            ]);
        }
        \App\Models\RescueUnit::where('assigned_personnel_id', $user->id)->update([
            'current_latitude' => $validated['latitude'],
            'current_longitude' => $validated['longitude'],
        ]);

        return response()->json([
            'status' => 'success',
            'message' => 'Location updated successfully.',
        ]);
    }
}
