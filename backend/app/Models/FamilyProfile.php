<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

#[Fillable([
    'user_id',
    'headcount',
    'head_sex',
    'male_count',
    'female_count',
    'pwd_count',
    'senior_count',
    'infant_count',
    'pregnant_lactating_count',
    'contact_number',
    'barangay',
    'qr_code_hash',
    'transportation_mode',
])]
class FamilyProfile extends Model
{
    protected $casts = [
        'headcount' => 'integer',
        'male_count' => 'integer',
        'female_count' => 'integer',
        'pwd_count' => 'integer',
        'senior_count' => 'integer',
        'infant_count' => 'integer',
        'pregnant_lactating_count' => 'integer',
    ];

    protected $appends = ['name', 'family_name'];

    public function getNameAttribute()
    {
        return $this->user?->name;
    }

    public function getFamilyNameAttribute()
    {
        return $this->user?->name;
    }

    public function user()
    {
        return $this->belongsTo(User::class);
    }

    public function evacuationLogs()
    {
        return $this->hasMany(EvacuationLog::class);
    }

    /**
     * Resolve effective female count for per-female relief allocations (e.g. dignity kits).
     * Uses explicit disaggregated demographic profile when recorded; falls back to ceil(headcount / 2)
     * when neither male_count nor female_count has been entered yet.
     */
    public function resolveFemaleRationCount(?int $presentHeadcount = null): int
    {
        $headcount = max(1, (int) ($presentHeadcount ?? $this->headcount ?? 1));
        $hasDisaggregatedSex = ((int) ($this->male_count ?? 0) > 0 || (int) ($this->female_count ?? 0) > 0);
        if ($hasDisaggregatedSex) {
            return min($headcount, max(0, (int) $this->female_count));
        }

        return (int) ceil($headcount / 2);
    }

    public static function verifyTotpPayload($payload, $lock = false, bool $allowExpiredForOfflineSync = false)
    {
        $payload = trim((string) $payload);
        $parts = explode(':', $payload);
        $qrHeadcount = null;

        if (count($parts) === 4) {
            [$familyId, $timestamp, $hmac, $qrHeadcount] = $parts;
        } elseif (count($parts) === 3) {
            [$familyId, $timestamp, $hmac] = $parts;
        } else {
            // Fallback for static QR codes or manual hash entry
            $query = self::where('qr_code_hash', $payload);
            if ($lock) {
                $query->lockForUpdate();
            }

            return $query->firstOrFail();
        }

        $candidates = [];

        // 1. Primary lookup by family_profiles.id
        $byIdQuery = self::where('id', $familyId);
        if ($lock) {
            $byIdQuery->lockForUpdate();
        }
        $byId = $byIdQuery->first();
        if ($byId) {
            $candidates[] = $byId;
        }

        // 2. Fallback lookup by user_id (handles mobile clients that signed using user.id)
        $byUserQuery = self::where('user_id', $familyId);
        if ($lock) {
            $byUserQuery->lockForUpdate();
        }
        $byUser = $byUserQuery->first();
        if ($byUser && (! $byId || $byUser->id !== $byId->id)) {
            $candidates[] = $byUser;
        }

        if (empty($candidates)) {
            throw (new self)->newModelNotFoundException();
        }

        $matchedFamily = null;
        foreach ($candidates as $candidate) {
            $validSecrets = array_filter([
                $candidate->qr_code_hash,
                // Allow legacy fallback hash only when candidate's user_id matches the signed ID
                (string) $candidate->user_id === (string) $familyId ? 'hash_'.$familyId : null,
                (string) $candidate->user_id === (string) $familyId ? 'family_hash_'.$familyId : null,
            ]);

            foreach ($validSecrets as $secret) {
                $expectedHmac4 = hash('sha256', $familyId.':'.$timestamp.':'.$qrHeadcount.$secret);
                $expectedHmac3 = hash('sha256', $familyId.':'.$timestamp.$secret);
                if (hash_equals($expectedHmac4, $hmac) || hash_equals($expectedHmac3, $hmac)) {
                    $matchedFamily = $candidate;
                    if ($qrHeadcount !== null) {
                        $matchedFamily->scanned_headcount = max(1, (int) $qrHeadcount);
                    }
                    break 2;
                }
            }
        }

        if (! $matchedFamily) {
            throw new \Exception('Invalid QR Signature');
        }

        $maxAgeSeconds = $allowExpiredForOfflineSync ? 86400 : 300;
        if (abs(now()->timestamp - (int) $timestamp) > $maxAgeSeconds) {
            throw new \Exception('QR Code Expired. Please refresh your app.');
        }

        return $matchedFamily;
    }
}
