import * as SQLite from 'expo-sqlite';

let db = null;

export function getDb() {
  if (!db) {
    try {
      db = SQLite.openDatabaseSync('evac_route.db');
    } catch (e) {
      console.error('Failed to open SQLite database:', e);
    }
  }
  return db;
}

/**
 * Initializes the database schema and sets up indexing for fast routing lookups.
 */
export function initDb() {
  const database = getDb();
  if (!database) return;

  try {
    // 1. Enable WAL mode for concurrency and performance
    database.execSync('PRAGMA journal_mode = WAL;');

    // 2. Create nodes table
    database.execSync(`
      CREATE TABLE IF NOT EXISTS nodes (
        id INTEGER PRIMARY KEY NOT NULL,
        lat REAL NOT NULL,
        lng REAL NOT NULL,
        elevation_meters REAL DEFAULT 0.0
      );
    `);

    // 3. Create edges table (road graph links)
    database.execSync(`
      CREATE TABLE IF NOT EXISTS edges (
        id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
        source_node INTEGER NOT NULL,
        target_node INTEGER NOT NULL,
        distance REAL NOT NULL,
        geometry TEXT NOT NULL,
        flood_susceptibility TEXT DEFAULT 'none',
        min_elevation_meters REAL DEFAULT 0.0,
        FOREIGN KEY(source_node) REFERENCES nodes(id),
        FOREIGN KEY(target_node) REFERENCES nodes(id)
      );
    `);

    // 4. Create shelters table for offline tracking
    database.execSync(`
      CREATE TABLE IF NOT EXISTS shelters (
        id INTEGER PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        lat REAL NOT NULL,
        lng REAL NOT NULL,
        max_capacity INTEGER,
        current_occupancy INTEGER,
        status TEXT NOT NULL,
        facility_type TEXT DEFAULT 'evacuation_center',
        is_secured_facility INTEGER DEFAULT 0,
        emergency_contact TEXT,
        elevation_meters REAL DEFAULT 0.0,
        is_permanent INTEGER DEFAULT 0
      );
    `);

    // 5. Create hazards table for dynamic path avoidance
    database.execSync(`
      CREATE TABLE IF NOT EXISTS hazards (
        id INTEGER PRIMARY KEY NOT NULL,
        name TEXT,
        lat REAL NOT NULL,
        lng REAL NOT NULL,
        radius REAL NOT NULL,
        disaster_category TEXT DEFAULT 'natural',
        hazard_type TEXT DEFAULT 'flood',
        severity_level TEXT DEFAULT 'medium',
        geometry_type TEXT DEFAULT 'circle',
        corridor_coordinates TEXT DEFAULT NULL
      );
    `);

    database.execSync(`
      CREATE TABLE IF NOT EXISTS cache_metadata (
        key TEXT PRIMARY KEY NOT NULL,
        synced_at TEXT NOT NULL
      );
    `);

    // Clean up deprecated road_maintenances table if present
    database.execSync(`DROP TABLE IF EXISTS road_maintenances;`);

    // Ensure columns exist if tables pre-dated these attributes
    try { database.execSync('ALTER TABLE nodes ADD COLUMN elevation_meters REAL DEFAULT 0.0'); } catch (_) {}
    try { database.execSync('ALTER TABLE edges ADD COLUMN flood_susceptibility TEXT DEFAULT "none"'); } catch (_) {}
    try { database.execSync('ALTER TABLE edges ADD COLUMN min_elevation_meters REAL DEFAULT 0.0'); } catch (_) {}
    try { database.execSync('ALTER TABLE shelters ADD COLUMN elevation_meters REAL DEFAULT 0.0'); } catch (_) {}
    try { database.execSync('ALTER TABLE shelters ADD COLUMN is_permanent INTEGER DEFAULT 0'); } catch (_) {}
    try { database.execSync('ALTER TABLE hazards ADD COLUMN hazard_type TEXT DEFAULT "flood"'); } catch (_) {}
    try { database.execSync('ALTER TABLE hazards ADD COLUMN severity_level TEXT DEFAULT "medium"'); } catch (_) {}
    try { database.execSync('ALTER TABLE hazards ADD COLUMN geometry_type TEXT DEFAULT "circle"'); } catch (_) {}
    try { database.execSync('ALTER TABLE hazards ADD COLUMN corridor_coordinates TEXT DEFAULT NULL'); } catch (_) {}

    // 7. Create performance indexes
    database.execSync('CREATE INDEX IF NOT EXISTS idx_nodes_coords ON nodes(lat, lng);');
    database.execSync('CREATE INDEX IF NOT EXISTS idx_edges_source ON edges(source_node);');
    database.execSync('CREATE INDEX IF NOT EXISTS idx_edges_target ON edges(target_node);');
    database.execSync('CREATE INDEX IF NOT EXISTS idx_hazards_coords ON hazards(lat, lng);');

    console.log('SQLite schemas and indexes initialized successfully.');
    
    // Seed the database if nodes are empty
    seedDb();
  } catch (e) {
    console.error('Error initializing database:', e);
  }

}

function markCacheSynced(key) {
  const database = getDb();
  if (!database) return;
  database.runSync(
    'INSERT OR REPLACE INTO cache_metadata (key, synced_at) VALUES (?, ?)',
    key,
    new Date().toISOString()
  );
}

export function getCacheSyncStatus() {
  const database = getDb();
  if (!database) return {};
  try {
    const rows = database.getAllSync('SELECT key, synced_at FROM cache_metadata');
    return Object.fromEntries(rows.map(row => [row.key, row.synced_at]));
  } catch (e) {
    console.error('Error reading offline cache metadata:', e);
    return {};
  }
}

/**
 * Pre-bundles and seeds a simplified road network graph of Zamboanga City (Tetuan/Tugbungan/Baliwasan).
 */
function seedDb() {
  if (!db) return;

  try {
    const existing = db.getAllSync('SELECT COUNT(*) as count FROM nodes');
    if (existing[0].count > 0) {
      console.log('Database already seeded, skipping seed.');
      return;
    }

    console.log('Seeding pre-bundled road network graph...');

    // Nodes List (with pre-baked topographical elevations based on NASA SRTM / Project NOAH baselines)
    const nodes = [
      { id: 1, lat: 6.9150, lng: 122.0850, elevation: 5.0 }, // User's home 1 (Tetuan residential)
      { id: 2, lat: 6.9170, lng: 122.0850, elevation: 5.5 }, // Intersection A (Tetuan Main Rd)
      { id: 3, lat: 6.9185, lng: 122.0882, elevation: 6.0 }, // Shelter 1 (Tetuan Covered Court)
      { id: 4, lat: 6.9250, lng: 122.0900, elevation: 4.2 }, // Intersection C (Tugbungan Road intersection)
      { id: 5, lat: 6.9312, lng: 122.0954, elevation: 4.0 }, // Shelter 3 (Tugbungan Elementary School)
      { id: 6, lat: 6.9120, lng: 122.0650, elevation: 8.0 }, // Intersection D (Baliwasan crossroads)
      { id: 7, lat: 6.9126, lng: 122.0573, elevation: 7.5 }, // Shelter 2 (Baliwasan Gym)
      { id: 8, lat: 6.9170, lng: 122.0870, elevation: 4.8 }, // Intermediary road node near potential hazard
      { id: 9, lat: 6.9160, lng: 122.0890, elevation: 7.2 }, // Alternative bypass route node avoiding hazard
    ];

    // Seed Nodes with pre-baked elevation
    const insertNode = db.prepareSync('INSERT INTO nodes (id, lat, lng, elevation_meters) VALUES ($id, $lat, $lng, $elevation)');
    for (const node of nodes) {
      insertNode.executeSync({ $id: node.id, $lat: node.lat, $lng: node.lng, $elevation: node.elevation || 0.0 });
    }
    insertNode.finalizeSync();

    // Edges List (with pre-baked slope degrees and flood susceptibility)
    const edges = [
      {
        source: 1, target: 2, distance: 0.22,
        flood_susceptibility: 'medium', min_elevation_meters: 5.0,
        geometry: JSON.stringify([[122.0850, 6.9150], [122.0850, 6.9170]])
      },
      // Road segment through Node 8 (hazard prone)
      {
        source: 2, target: 8, distance: 0.22,
        flood_susceptibility: 'medium', min_elevation_meters: 4.8,
        geometry: JSON.stringify([[122.0850, 6.9170], [122.0870, 6.9170]])
      },
      {
        source: 8, target: 3, distance: 0.20,
        flood_susceptibility: 'medium', min_elevation_meters: 4.8,
        geometry: JSON.stringify([[122.0870, 6.9170], [122.0882, 6.9185]])
      },
      // Alternative Bypass road (safe path)
      {
        source: 1, target: 9, distance: 0.45,
        flood_susceptibility: 'low', min_elevation_meters: 5.0,
        geometry: JSON.stringify([[122.0850, 6.9150], [122.0870, 6.9155], [122.0890, 6.9160]])
      },
      {
        source: 9, target: 3, distance: 0.28,
        flood_susceptibility: 'low', min_elevation_meters: 6.0,
        geometry: JSON.stringify([[122.0890, 6.9160], [122.0882, 6.9185]])
      },
      // Road to Tugbungan
      {
        source: 2, target: 4, distance: 1.0,
        flood_susceptibility: 'high', min_elevation_meters: 4.2,
        geometry: JSON.stringify([[122.0850, 6.9170], [122.0880, 6.9210], [122.0900, 6.9250]])
      },
      {
        source: 4, target: 5, distance: 0.9,
        flood_susceptibility: 'high', min_elevation_meters: 4.0,
        geometry: JSON.stringify([[122.0900, 6.9250], [122.0920, 6.9280], [122.0954, 6.9312]])
      },
      // Road to Baliwasan
      {
        source: 1, target: 6, distance: 2.2,
        flood_susceptibility: 'medium', min_elevation_meters: 5.0,
        geometry: JSON.stringify([[122.0850, 6.9150], [122.0750, 6.9130], [122.0650, 6.9120]])
      },
      {
        source: 6, target: 7, distance: 0.8,
        flood_susceptibility: 'low', min_elevation_meters: 7.5,
        geometry: JSON.stringify([[122.0650, 6.9120], [122.0600, 6.9123], [122.0573, 6.9126]])
      }
    ];

    // Seed Edges (Both directions to support undirected graph traversal)
    const insertEdge = db.prepareSync('INSERT INTO edges (source_node, target_node, distance, geometry, flood_susceptibility, min_elevation_meters) VALUES ($source, $target, $distance, $geometry, $flood_susc, $min_elev)');
    for (const edge of edges) {
      // Forward
      insertEdge.executeSync({
        $source: edge.source,
        $target: edge.target,
        $distance: edge.distance,
        $geometry: edge.geometry,
        $flood_susc: edge.flood_susceptibility || 'none',
        $min_elev: edge.min_elevation_meters || 0.0,
      });
      // Backward
      insertEdge.executeSync({
        $source: edge.target,
        $target: edge.source,
        $distance: edge.distance,
        // Reverse coordinates for backward geometry traversal
        $geometry: JSON.stringify([...JSON.parse(edge.geometry)].reverse()),
        $flood_susc: edge.flood_susceptibility || 'none',
        $min_elev: edge.min_elevation_meters || 0.0,
      });
    }
    insertEdge.finalizeSync();

    console.log('Seeded SQLite road network successfully.');
  } catch (e) {
    console.error('Failed to seed SQLite database:', e);
  }
}

/**
 * Caches a fresh list of active shelters from the server to SQLite.
 */
export function saveShelters(sheltersList) {
  if (!db || !sheltersList) return;

  try {
    try { db.execSync('ALTER TABLE shelters ADD COLUMN elevation_meters REAL DEFAULT 0.0'); } catch (_) {}
    try { db.execSync('ALTER TABLE shelters ADD COLUMN is_permanent INTEGER DEFAULT 0'); } catch (_) {}

    db.execSync('DELETE FROM shelters');
    const stmt = db.prepareSync(`
      INSERT INTO shelters (id, name, lat, lng, max_capacity, current_occupancy, status, facility_type, is_secured_facility, emergency_contact, elevation_meters, is_permanent)
      VALUES ($id, $name, $lat, $lng, $max_cap, $cur_occ, $status, $fac_type, $is_sec, $contact, $elevation, $is_perm)
    `);
    
    for (const s of sheltersList) {
      stmt.executeSync({
        $id: s.id,
        $name: s.name,
        $lat: parseFloat(s.latitude),
        $lng: parseFloat(s.longitude),
        $max_cap: s.max_capacity,
        $cur_occ: s.current_occupancy,
        $status: s.status,
        $fac_type: s.facility_type || 'evacuation_center',
        $is_sec: s.is_secured_facility ? 1 : 0,
        $contact: s.emergency_contact || null,
        $elevation: parseFloat(s.elevation_meters || s.elevation || 0),
        $is_perm: (s.is_permanent || s.facility_type === 'permanent_shelter') ? 1 : 0
      });
    }
    stmt.finalizeSync();
    markCacheSynced('shelters');
  } catch (e) {
    console.error('Error saving shelters to SQLite:', e);
  }
}

/**
 * Returns all offline cached shelters.
 */
export function getOfflineShelters() {
  if (!db) return [];
  try {
    return db.getAllSync('SELECT id, name, lat AS latitude, lng AS longitude, max_capacity, current_occupancy, status, facility_type, is_secured_facility, emergency_contact, elevation_meters, is_permanent FROM shelters');
  } catch (e) {
    // Fallback for legacy tables
    try {
      return db.getAllSync('SELECT id, name, lat AS latitude, lng AS longitude, max_capacity, current_occupancy, status, facility_type, is_secured_facility, emergency_contact FROM shelters');
    } catch (err) {
      console.error('Error fetching offline shelters:', err);
      return [];
    }
  }
}

/**
 * Caches active hazards from the server to SQLite.
 */
export function saveHazards(hazardsList) {
  if (!db || !hazardsList) return;

  try {
    try {
      db.execSync('ALTER TABLE hazards ADD COLUMN geometry_type TEXT DEFAULT "circle"');
      db.execSync('ALTER TABLE hazards ADD COLUMN corridor_coordinates TEXT DEFAULT NULL');
    } catch (_) {
      // Columns already exist
    }

    db.execSync('DELETE FROM hazards');
    const stmt = db.prepareSync(`
      INSERT INTO hazards (id, name, lat, lng, radius, disaster_category, hazard_type, severity_level, geometry_type, corridor_coordinates)
      VALUES ($id, $name, $lat, $lng, $radius, $category, $type, $severity, $geomType, $corridorCoords)
    `);
    
    for (const h of hazardsList) {
      const serializedCoords = h.corridor_coordinates
        ? (typeof h.corridor_coordinates === 'string'
            ? h.corridor_coordinates
            : JSON.stringify(h.corridor_coordinates))
        : null;
      stmt.executeSync({
        $id: h.id,
        $name: h.name || 'Hazard Zone',
        $lat: parseFloat(h.latitude),
        $lng: parseFloat(h.longitude),
        $radius: Number.isFinite(parseFloat(h.radius_meters)) ? parseFloat(h.radius_meters) : 150,
        $category: h.disaster_category || 'natural',
        $type: h.hazard_type || 'flood',
        $severity: h.severity_level || 'medium',
        $geomType: h.geometry_type ?? 'circle',
        $corridorCoords: serializedCoords,
      });
    }
    stmt.finalizeSync();
    markCacheSynced('hazards');
  } catch (e) {
    console.error('Error saving hazards to SQLite:', e);
  }
}

/**
 * Returns all offline cached hazards.
 */
export function getOfflineHazards() {
  if (!db) return [];
  try {
    return db.getAllSync('SELECT id, name, lat AS latitude, lng AS longitude, radius AS radius_meters, disaster_category, hazard_type, severity_level, geometry_type, corridor_coordinates, 1 AS is_active FROM hazards');
  } catch (e) {
    console.error('Error fetching offline hazards:', e);
    return [];
  }
}

/**
 * Returns all offline cached nodes.
 */
export function getOfflineNodes() {
  if (!db) return [];
  try {
    return db.getAllSync('SELECT * FROM nodes');
  } catch (e) {
    console.error('Error fetching offline nodes:', e);
    return [];
  }
}

/**
 * Returns all offline cached edges.
 */
export function getOfflineEdges() {
  if (!db) return [];
  try {
    return db.getAllSync('SELECT * FROM edges');
  } catch (e) {
    console.error('Error fetching offline edges:', e);
    return [];
  }
}

/**
 * Loads cached SQLite road network nodes and edges into an in-memory A* lookup graph.
 * Returns null if the graph is empty or unavailable.
 */
export function loadInMemoryRoadGraph() {
  const dbNodes = getOfflineNodes();
  const dbEdges = getOfflineEdges();
  if (!dbNodes.length || !dbEdges.length) return null;

  const nodesMap = {};
  for (const n of dbNodes) {
    nodesMap[n.id] = { id: n.id, lat: parseFloat(n.lat), lng: parseFloat(n.lng) };
  }

  const edgesBySource = {};
  for (const e of dbEdges) {
    if (!edgesBySource[e.source_node]) {
      edgesBySource[e.source_node] = [];
    }
    try {
      edgesBySource[e.source_node].push({
        target_node: e.target_node,
        distance: parseFloat(e.distance),
        geometry: typeof e.geometry === 'string' ? JSON.parse(e.geometry) : e.geometry,
        flood_susceptibility: e.flood_susceptibility || 'none',
        min_elevation_meters: parseFloat(e.min_elevation_meters || 0),
      });
    } catch (_err) {
      // Skip malformed edge geometry
    }
  }

  return { nodesMap, edgesBySource };
}

/**
 * Dynamically syncs the road network graph from the backend API.
 * Replaces the static seed with live server data including edge statuses (open/blocked/danger).
 * Called on app start when network is available.
 *
 * @param {object} networkData  Response from GET /api/road-network { nodes: [], edges: [] }
 */
export function syncRoadNetworkFromApi(networkData) {
  if (!db || !networkData) return;

  const { nodes, edges } = networkData;
  if (!Array.isArray(nodes) || !Array.isArray(edges)) return;
  if (nodes.length === 0) return; // Don't wipe existing graph for empty response

  try {
    try { db.execSync('ALTER TABLE nodes ADD COLUMN elevation_meters REAL DEFAULT 0.0'); } catch (_) {}
    try { db.execSync('ALTER TABLE edges ADD COLUMN flood_susceptibility TEXT DEFAULT "none"'); } catch (_) {}
    try { db.execSync('ALTER TABLE edges ADD COLUMN min_elevation_meters REAL DEFAULT 0.0'); } catch (_) {}

    // Wipe existing graph and replace with server data
    db.execSync('DELETE FROM edges');
    db.execSync('DELETE FROM nodes');

    // Insert fresh nodes with pre-baked elevation
    const insertNode = db.prepareSync('INSERT INTO nodes (id, lat, lng, elevation_meters) VALUES ($id, $lat, $lng, $elevation)');
    for (const node of nodes) {
      insertNode.executeSync({
        $id: node.id,
        $lat: parseFloat(node.lat),
        $lng: parseFloat(node.lng),
        $elevation: parseFloat(node.elevation_meters || 0.0),
      });
    }
    insertNode.finalizeSync();

    // Insert fresh edges — skip blocked/danger edges so A* naturally avoids them
    // Edges with status 'danger' are inserted with an extreme cost multiplier via a flag
    const insertEdge = db.prepareSync(
      'INSERT INTO edges (source_node, target_node, distance, geometry, flood_susceptibility, min_elevation_meters) VALUES ($source, $target, $distance, $geometry, $flood_susc, $min_elev)'
    );
    for (const edge of edges) {
      const isBlocked = edge.status === 'blocked';
      if (isBlocked) continue; // Hard-block: completely excluded from graph

      // For 'danger' edges, triple the distance so A* strongly prefers safer routes
      const cost = edge.status === 'danger'
        ? parseFloat(edge.distance_meters) * 3
        : parseFloat(edge.distance_meters);

      const geometry = typeof edge.geometry === 'string'
        ? edge.geometry
        : JSON.stringify(edge.geometry);

      const floodSusc = edge.flood_susceptibility || 'none';
      const minElev = parseFloat(edge.min_elevation_meters || 0.0);

      // Forward direction
      insertEdge.executeSync({
        $source: edge.source_node_id,
        $target: edge.target_node_id,
        $distance: cost,
        $geometry: geometry,
        $flood_susc: floodSusc,
        $min_elev: minElev,
      });
      // Reverse direction (undirected graph)
      const reversedGeometry = typeof edge.geometry === 'string'
        ? JSON.stringify([...JSON.parse(edge.geometry)].reverse())
        : JSON.stringify([...edge.geometry].reverse());

      insertEdge.executeSync({
        $source: edge.target_node_id,
        $target: edge.source_node_id,
        $distance: cost,
        $geometry: reversedGeometry,
        $flood_susc: floodSusc,
        $min_elev: minElev,
      });
    }
    insertEdge.finalizeSync();
    markCacheSynced('road_network');

    console.log(`Road network synced: ${nodes.length} nodes, ${edges.length} edges from server.`);
  } catch (e) {
    console.error('Failed to sync road network from API:', e);
  }
}

/**
 * Saves an extended hazard list that includes hazard_type and severity_level.
 * Upgrades the hazards table if the columns don't exist yet.
 */
export function saveHazardsExtended(hazardsList) {
  if (!db || !hazardsList) return;

  try {
    // Attempt to add columns if they don't exist (safe no-op if already present)
    try {
      db.execSync('ALTER TABLE hazards ADD COLUMN hazard_type TEXT DEFAULT "flood"');
      db.execSync('ALTER TABLE hazards ADD COLUMN severity_level TEXT DEFAULT "medium"');
    } catch (_) {
      // Columns already exist — ignore error
    }
    try {
      db.execSync('ALTER TABLE hazards ADD COLUMN geometry_type TEXT DEFAULT "circle"');
      db.execSync('ALTER TABLE hazards ADD COLUMN corridor_coordinates TEXT DEFAULT NULL');
    } catch (_) {
      // Columns already exist — ignore error
    }

    db.execSync('DELETE FROM hazards');
    const stmt = db.prepareSync(
      'INSERT INTO hazards (id, name, lat, lng, radius, disaster_category, geometry_type, corridor_coordinates, hazard_type, severity_level) VALUES ($id, $name, $lat, $lng, $radius, $category, $geomType, $corridorCoords, $type, $severity)'
    );
    for (const h of hazardsList) {
      const serializedCoords = h.corridor_coordinates
        ? (typeof h.corridor_coordinates === 'string'
            ? h.corridor_coordinates
            : JSON.stringify(h.corridor_coordinates))
        : null;
      stmt.executeSync({
        $id: h.id,
        $name: h.name || 'Hazard Zone',
        $lat: parseFloat(h.latitude),
        $lng: parseFloat(h.longitude),
        $radius: Number.isFinite(parseFloat(h.radius_meters)) ? parseFloat(h.radius_meters) : 150,
        $category: h.disaster_category || 'natural',
        $geomType: h.geometry_type ?? 'circle',
        $corridorCoords: serializedCoords,
        $type: h.hazard_type ?? 'flood',
        $severity: h.severity_level ?? 'medium',
      });
    }
    stmt.finalizeSync();
    markCacheSynced('hazards');
  } catch (e) {
    console.error('Error saving extended hazards to SQLite:', e);
  }
}

/**
 * Returns all offline cached hazards with type and severity (extended schema).
 */
export function getOfflineHazardsExtended() {
  if (!db) return [];
  try {
    return db.getAllSync(
      'SELECT id, name, lat AS latitude, lng AS longitude, radius AS radius_meters, disaster_category, geometry_type, corridor_coordinates, hazard_type, severity_level, 1 AS is_active FROM hazards'
    );
  } catch {
    // Fallback to basic schema
    return getOfflineHazards();
  }
}


/**
 * Performs a fast SQLite coordinate check to see if a specific lat/lng lies within
 * any active hazard circle. Used for pre-routing checks.
 */
export function isCoordinateUnsafe(lat, lng) {
  if (!db) return false;

  try {
    // Quick bounding box + haversine distance filtering inside query
    const active = db.getAllSync('SELECT lat, lng, radius FROM hazards');
    for (const h of active) {
      if (getDistanceMeters(lat, lng, h.lat, h.lng) <= h.radius) {
        return true;
      }
    }
    return false;
  } catch (e) {
    console.error('Error in SQLite hazard overlap check:', e);
    return false;
  }
}

/**
 * Utility helper to calculate Haversine distance in meters.
 */
export function getDistanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371e3; // metres
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c; // in meters
}
