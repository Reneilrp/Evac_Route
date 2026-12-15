<?php

namespace Tests\Feature;

use App\Events\HazardCreated;
use App\Models\Hazard;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class AreaPerimeterHazardTest extends TestCase
{
    use RefreshDatabase;

    public function test_operator_can_report_area_perimeter_hazard_and_open_ring_is_auto_closed(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        Sanctum::actingAs($admin);

        $openRing = [
            [122.0750, 6.9200],
            [122.0800, 6.9200],
            [122.0780, 6.9240],
        ];

        $response = $this->postJson('/api/hazards', [
            'name' => 'Tetuan Flooded Block Perimeter',
            'latitude' => 6.9214,
            'longitude' => 122.0775,
            'radius_meters' => 280,
            'geometry_type' => 'perimeter',
            'corridor_coordinates' => $openRing,
            'hazard_type' => 'road_block',
            'severity_level' => 'high',
        ]);

        $response->assertStatus(201);
        $response->assertJsonPath('status', 'success');
        $response->assertJsonPath('data.geometry_type', 'perimeter');
        $response->assertJsonPath('data.hazard_type', 'road_block');

        $saved = Hazard::findOrFail($response->json('data.id'));
        $this->assertSame('perimeter', $saved->geometry_type);
        $this->assertIsArray($saved->corridor_coordinates);
        $this->assertCount(4, $saved->corridor_coordinates);
        $this->assertEquals($saved->corridor_coordinates[0], $saved->corridor_coordinates[3]);
    }

    public function test_perimeter_hazard_rejects_fewer_than_three_vertices(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        Sanctum::actingAs($admin);

        $response = $this->postJson('/api/hazards', [
            'name' => 'Invalid Two-Point Perimeter',
            'latitude' => 6.9214,
            'longitude' => 122.0775,
            'radius_meters' => 200,
            'geometry_type' => 'perimeter',
            'corridor_coordinates' => [
                [122.0750, 6.9200],
                [122.0800, 6.9200],
            ],
            'hazard_type' => 'flood',
            'severity_level' => 'high',
        ]);

        $response->assertStatus(422);
        $response->assertJsonValidationErrors(['corridor_coordinates']);

        // Degenerate duplicate-vertex ring [A, A, B] must also be rejected
        $dupResponse = $this->postJson('/api/hazards', [
            'name' => 'Degenerate Duplicate Vertices',
            'latitude' => 6.9214,
            'longitude' => 122.0775,
            'radius_meters' => 200,
            'geometry_type' => 'perimeter',
            'corridor_coordinates' => [
                [122.0750, 6.9200],
                [122.0750, 6.9200],
                [122.0800, 6.9200],
            ],
            'hazard_type' => 'flood',
            'severity_level' => 'high',
        ]);
        $dupResponse->assertStatus(422);
        $dupResponse->assertJsonValidationErrors(['corridor_coordinates']);
    }

    public function test_hazard_created_broadcast_payload_includes_geometry_type_and_corridor_coordinates(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        $ring = [
            [122.0750, 6.9200],
            [122.0800, 6.9200],
            [122.0780, 6.9240],
            [122.0750, 6.9200],
        ];

        $hazard = Hazard::create([
            'name' => 'Broadcast Perimeter Test',
            'latitude' => 6.9214,
            'longitude' => 122.0775,
            'radius_meters' => 300,
            'geometry_type' => 'perimeter',
            'corridor_coordinates' => $ring,
            'hazard_type' => 'flood',
            'severity_level' => 'high',
            'is_active' => true,
            'reported_by' => $admin->id,
        ]);

        $payload = (new HazardCreated($hazard))->broadcastWith();

        $this->assertSame('perimeter', $payload['geometry_type'] ?? null);
        $this->assertEquals($ring, $payload['corridor_coordinates'] ?? null);
    }

    public function test_cdrrmo_can_validate_incident_as_area_perimeter_hazard(): void
    {
        $resident = User::factory()->create(['role' => 'resident']);
        $admin = User::factory()->create(['role' => 'admin']);

        Sanctum::actingAs($resident);
        $createRes = $this->postJson('/api/incidents', [
            'hazard_type' => 'flood',
            'severity_level' => 'high',
            'latitude' => 6.9214,
            'longitude' => 122.0775,
            'barangay' => 'Tetuan',
        ]);
        $createRes->assertStatus(201);
        $incidentId = $createRes->json('data.id');

        Sanctum::actingAs($admin);
        $openRing = [
            [122.0750, 6.9200],
            [122.0800, 6.9200],
            [122.0780, 6.9240],
        ];

        $validateRes = $this->postJson("/api/incidents/{$incidentId}/validate", [
            'name' => 'Validated Flood Perimeter',
            'hazard_type' => 'flood',
            'severity_level' => 'high',
            'radius_meters' => 300,
            'geometry_type' => 'perimeter',
            'corridor_coordinates' => $openRing,
            'note' => 'Approved as road-snapped perimeter.',
        ]);

        $validateRes->assertStatus(200);

        $hazard = Hazard::where('pending_incident_id', $incidentId)->firstOrFail();
        $this->assertSame('perimeter', $hazard->geometry_type);
        $this->assertIsArray($hazard->corridor_coordinates);
        $this->assertCount(4, $hazard->corridor_coordinates);
        $this->assertEquals($hazard->corridor_coordinates[0], $hazard->corridor_coordinates[3]);
    }

    public function test_invalid_perimeter_validation_does_not_mark_incident_as_approved(): void
    {
        $resident = User::factory()->create(['role' => 'resident']);
        $admin = User::factory()->create(['role' => 'admin']);

        Sanctum::actingAs($resident);
        $createRes = $this->postJson('/api/incidents', [
            'hazard_type' => 'flood',
            'severity_level' => 'high',
            'latitude' => 6.9214,
            'longitude' => 122.0775,
            'barangay' => 'Tetuan',
        ]);
        $incidentId = $createRes->json('data.id');

        Sanctum::actingAs($admin);
        $badRes = $this->postJson("/api/incidents/{$incidentId}/validate", [
            'name' => 'Broken Perimeter',
            'geometry_type' => 'perimeter',
            'corridor_coordinates' => [
                [122.0750, 6.9200],
                [122.0800, 6.9200],
            ],
        ]);

        $badRes->assertStatus(422);
        $badRes->assertJsonValidationErrors(['corridor_coordinates']);

        // Incident must NOT have been prematurely committed as approved!
        $this->assertDatabaseHas('pending_incidents', [
            'id' => $incidentId,
            'status' => 'pending',
            'validation_status' => 'community_active',
        ]);
    }

    public function test_operator_can_expand_circle_hazard_to_area_perimeter_in_place(): void
    {
        $resident = User::factory()->create(['role' => 'resident']);
        $admin = User::factory()->create(['role' => 'admin']);

        Sanctum::actingAs($resident);
        $createRes = $this->postJson('/api/incidents', [
            'hazard_type' => 'building_fire',
            'severity_level' => 'low',
            'latitude' => 6.9214,
            'longitude' => 122.0775,
            'radius_meters' => 75,
            'geometry_type' => 'circle',
            'barangay' => 'Tetuan',
        ]);
        $createRes->assertStatus(201);
        $incidentId = $createRes->json('data.id');
        $hazard = Hazard::where('pending_incident_id', $incidentId)->firstOrFail();

        Sanctum::actingAs($admin);
        $openRing = [
            [122.0750, 6.9200],
            [122.0800, 6.9200],
            [122.0780, 6.9240],
        ];

        $expandRes = $this->putJson("/api/hazards/{$hazard->id}", [
            'name' => 'Tetuan Expanding Fire Block',
            'hazard_type' => 'building_fire',
            'severity_level' => 'high',
            'radius_meters' => 300,
            'geometry_type' => 'perimeter',
            'corridor_coordinates' => $openRing,
        ]);

        $expandRes->assertStatus(200);
        $expandRes->assertJsonPath('status', 'success');
        $expandRes->assertJsonPath('data.id', $hazard->id);
        $expandRes->assertJsonPath('data.geometry_type', 'perimeter');
        $expandRes->assertJsonPath('data.severity_level', 'high');

        // Zero duplicate hazards created — upgraded strictly in place
        $this->assertSame(1, Hazard::count());
        $hazard->refresh();
        $this->assertSame('perimeter', $hazard->geometry_type);
        $this->assertCount(4, $hazard->corridor_coordinates);
        $this->assertEquals($hazard->corridor_coordinates[0], $hazard->corridor_coordinates[3]);

        // Linked pending_incident stays in sync for resident IncidentReportCard
        $this->assertDatabaseHas('pending_incidents', [
            'id' => $incidentId,
            'geometry_type' => 'perimeter',
            'radius_meters' => 300,
        ]);
    }

    public function test_operator_can_expand_road_corridor_hazard_to_area_perimeter_in_place(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        Sanctum::actingAs($admin);

        $hazard = Hazard::create([
            'name' => 'Gov. Alvarez Flooded Street',
            'latitude' => 6.9180,
            'longitude' => 122.0760,
            'radius_meters' => 180,
            'geometry_type' => 'road_corridor',
            'corridor_coordinates' => [[122.0750, 6.9180], [122.0770, 6.9180]],
            'hazard_type' => 'flood',
            'severity_level' => 'medium',
            'is_active' => true,
            'reported_by' => $admin->id,
        ]);

        $expandRes = $this->putJson("/api/hazards/{$hazard->id}", [
            'radius_meters' => 350,
            'geometry_type' => 'perimeter',
            'corridor_coordinates' => [
                [122.0740, 6.9165],
                [122.0785, 6.9165],
                [122.0785, 6.9195],
                [122.0740, 6.9195],
            ],
            'severity_level' => 'high',
        ]);

        $expandRes->assertStatus(200);
        $this->assertSame(1, Hazard::count());
        $hazard->refresh();
        $this->assertSame('perimeter', $hazard->geometry_type);
        $this->assertCount(5, $hazard->corridor_coordinates);
        $this->assertEquals($hazard->corridor_coordinates[0], $hazard->corridor_coordinates[4]);
    }

    public function test_invalid_expand_to_perimeter_rejects_with_422_and_preserves_original_hazard(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        Sanctum::actingAs($admin);

        $hazard = Hazard::create([
            'name' => 'Original Circle Hazard',
            'latitude' => 6.9214,
            'longitude' => 122.0775,
            'radius_meters' => 100,
            'geometry_type' => 'circle',
            'hazard_type' => 'flood',
            'severity_level' => 'medium',
            'is_active' => true,
            'reported_by' => $admin->id,
        ]);

        $badRes = $this->putJson("/api/hazards/{$hazard->id}", [
            'geometry_type' => 'perimeter',
            'corridor_coordinates' => [
                [122.0750, 6.9200],
                [122.0750, 6.9200],
            ],
        ]);

        $badRes->assertStatus(422);
        $badRes->assertJsonValidationErrors(['corridor_coordinates']);

        $hazard->refresh();
        $this->assertSame('circle', $hazard->geometry_type);
        $this->assertNull($hazard->corridor_coordinates);
        $this->assertEquals(100, (int) $hazard->radius_meters);
    }
}
