<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class PendingIncident extends Model
{
    protected $fillable = [
        'reported_by', 'name', 'latitude', 'longitude',
        'hazard_type', 'severity_level', 'headcount', 'modifiers', 'description',
        'photo_path', 'photos', 'status', 'read_at', 'archived_at', 'reviewed_by', 'reviewed_at', 'review_note',
        'hazard_id', 'merged_into_id', 'report_count', 'reporter_ids', 'merged_descriptions',
        'validation_status', 'geometry_type', 'radius_meters', 'corridor_coordinates',
    ];

    protected $casts = [
        'reviewed_at' => 'datetime',
        'read_at' => 'datetime',
        'archived_at' => 'datetime',
        'photos' => 'array',
        'modifiers' => 'array',
        'corridor_coordinates' => 'array',
        'reporter_ids' => 'array',
        'merged_descriptions' => 'array',
        'headcount' => 'integer',
        'radius_meters' => 'integer',
        'report_count' => 'integer',
    ];

    protected $appends = ['is_read', 'is_archived'];

    /**
     * Check if the incident has been archived by the resident.
     */
    public function getIsArchivedAttribute(): bool
    {
        return $this->archived_at !== null;
    }

    public function reporter()
    {
        return $this->belongsTo(User::class, 'reported_by');
    }

    public function reviewer()
    {
        return $this->belongsTo(User::class, 'reviewed_by');
    }

    public function hazard()
    {
        return $this->belongsTo(Hazard::class, 'hazard_id');
    }

    /**
     * Check if the incident has been read/opened by LGU officials.
     */
    public function getIsReadAttribute(): bool
    {
        return $this->read_at !== null || $this->reviewed_at !== null || $this->status !== 'pending';
    }

    /**
     * Get array of public URLs for all incident photos (up to 4).
     */
    public function getPhotoUrlsAttribute(): array
    {
        $urls = [];

        if (! empty($this->photos) && is_array($this->photos)) {
            foreach ($this->photos as $path) {
                if ($path) {
                    $urls[] = url('storage/'.$path);
                }
            }
        } elseif ($this->photo_path) {
            $urls[] = url('storage/'.$this->photo_path);
        }

        return $urls;
    }

    /**
     * Get the primary public URL for the incident photo.
     */
    public function getPhotoUrlAttribute(): ?string
    {
        $urls = $this->photo_urls;

        return $urls[0] ?? null;
    }
}
