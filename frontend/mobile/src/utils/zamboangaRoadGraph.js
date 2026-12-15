import { getDistanceMeters } from './astarRouter.js';

/**
 * Zamboanga City Arterial & Barangay Connector Offline Road Graph
 * Covers major highways and barangay road corridors across West Coast, Central Urban,
 * Northern Pasonanca-Tumaga-Muruk-Capisan-Dulian ridge, and East Coast MCLL Highway.
 * Coordinates follow real road junctions [lng, lat] with curved multi-point geometries.
 */
const ZAMBOANGA_NODES = [
  // Central / Urban Core
  { id: 1001, lat: 6.9052, lng: 122.0752, label: 'Poblacion / City Hall' },
  { id: 1002, lat: 6.9110, lng: 122.0762, label: 'Camino Nuevo Junction' },
  { id: 1003, lat: 6.9150, lng: 122.0850, label: 'Tetuan Residential' },
  { id: 1004, lat: 6.9175, lng: 122.0858, label: 'Tetuan Highway' },
  { id: 1005, lat: 6.9185, lng: 122.0882, label: 'Tetuan Covered Court' },
  { id: 1006, lat: 6.9165, lng: 122.0696, label: 'Canelar Junction' },
  { id: 1007, lat: 6.9126, lng: 122.0650, label: 'Baliwasan Crossroads' },
  { id: 1008, lat: 6.9159, lng: 122.0599, label: 'Baliwasan / San Jose Rd' },
  { id: 1009, lat: 6.9197, lng: 122.0532, label: 'San Jose Gusu / Armor Village' },
  { id: 1010, lat: 6.9145, lng: 122.0462, label: 'Campo Islam / Calarian East' },
  { id: 1011, lat: 6.9177, lng: 122.0388, label: 'Calarian / Westmincom' },
  { id: 1012, lat: 6.9245, lng: 122.0246, label: 'Upper Calarian / Flamingo' },

  // Sta. Maria, Tumaga, Pasonanca, Cabatangan, Dulian, Capisan, Muruk
  { id: 1013, lat: 6.9245, lng: 122.0715, label: 'Sta. Maria Governor Ramos' },
  { id: 1014, lat: 6.9310, lng: 122.0725, label: 'Tumaga Bridge / Junction' },
  { id: 1015, lat: 6.9388, lng: 122.0715, label: 'Pasonanca Park Entrance' },
  { id: 1016, lat: 6.9471, lng: 122.0728, label: 'Dulian-Pasonanca Rd' },
  { id: 1017, lat: 6.9440, lng: 122.0544, label: 'Cabatangan South' },
  { id: 1018, lat: 6.9500, lng: 122.0636, label: 'Cabatangan Proper' },
  { id: 1019, lat: 6.9655, lng: 122.0510, label: 'Upper Cabatangan Rd' },
  { id: 1020, lat: 6.9809, lng: 122.0398, label: 'Capisan Ridge Rd' },
  { id: 1021, lat: 6.9365, lng: 122.0835, label: 'Lunzuran Lower' },
  { id: 1022, lat: 6.9495, lng: 122.0875, label: 'Lunzuran Upper' },
  { id: 1023, lat: 6.9590, lng: 122.0965, label: 'Muruk Junction West' },
  { id: 1024, lat: 6.9685, lng: 122.1045, label: 'Muruk Court / Upper Muruk' },
  { id: 1025, lat: 6.9585, lng: 122.0785, label: 'Upper Pasonanca / Dulian East' },

  // Guiwan, Tugbungan, Putik, Divisoria, Boalan (MCLL Highway Corridor)
  { id: 1026, lat: 6.9250, lng: 122.0900, label: 'Tugbungan South' },
  { id: 1027, lat: 6.9312, lng: 122.0954, label: 'Tugbungan Proper' },
  { id: 1028, lat: 6.9289, lng: 122.0922, label: 'Guiwan Highway' },
  { id: 1029, lat: 6.9360, lng: 122.0975, label: 'Putik Junction' },
  { id: 1030, lat: 6.9473, lng: 122.1018, label: 'Divisoria Highway' },
  { id: 1031, lat: 6.9481, lng: 122.1119, label: 'Boalan Highway' },
  { id: 1032, lat: 6.9595, lng: 122.1260, label: 'Zambowood / Mercedes West' },
  { id: 1033, lat: 6.9615, lng: 122.1425, label: 'Mercedes Proper' },
  { id: 1034, lat: 6.9714, lng: 122.1454, label: 'Culianan Junction' },

  // South-East Coast (Kasanyangan, Talon-Talon, Mampang, Arena Blanco)
  { id: 1035, lat: 6.9077, lng: 122.0934, label: 'Kasanyangan' },
  { id: 1036, lat: 6.9125, lng: 122.1045, label: 'Talon-Talon' },
  { id: 1037, lat: 6.9165, lng: 122.1225, label: 'Mampang' },
  { id: 1038, lat: 6.9184, lng: 122.1568, label: 'Arena Blanco' },

  // West Coast Corridor (Sinunuc, Maasin, Cawit, Ayala, Baluno, La Paz, Labuan)
  { id: 1039, lat: 6.9355, lng: 122.0085, label: 'Sinunuc Highway' },
  { id: 1040, lat: 6.9475, lng: 121.9920, label: 'Maasin Highway' },
  { id: 1041, lat: 6.9556, lng: 121.9739, label: 'Cawit Highway' },
  { id: 1042, lat: 6.9592, lng: 121.9498, label: 'Ayala Town Center' },
  { id: 1043, lat: 6.9775, lng: 121.9926, label: 'Baluno Rd' },
  { id: 1044, lat: 7.0247, lng: 121.9915, label: 'La Paz Mountain Rd' },
  { id: 1045, lat: 7.0185, lng: 121.9255, label: 'San Ramon / Talisayan' },
  { id: 1046, lat: 7.0918, lng: 121.9027, label: 'Labuan Highway' },

  // Far East Coast Corridor (Cabaluay, Lanzones, Guisao, Lapakan, Lamisahan, Bunguiao, Bolong, Dita, Busay)
  { id: 1047, lat: 6.9963, lng: 122.1784, label: 'Cabaluay Highway' },
  { id: 1048, lat: 7.0069, lng: 122.1357, label: 'Lanzones Rd' },
  { id: 1049, lat: 6.9990, lng: 122.1565, label: 'Guisao Rd' },
  { id: 1050, lat: 7.0284, lng: 122.1598, label: 'Lapakan Rd' },
  { id: 1051, lat: 7.0581, lng: 122.1815, label: 'Lamisahan Highway' },
  { id: 1052, lat: 7.1031, lng: 122.1955, label: 'Bunguiao Junction' },
  { id: 1053, lat: 7.0980, lng: 122.2404, label: 'Bolong Coastal Highway' },
  { id: 1054, lat: 7.1590, lng: 122.2436, label: 'Dita / Quiniput Highway' },
  { id: 1055, lat: 6.9845, lng: 122.2407, label: 'Busay / Sangali East' },
];

// Undirected road segments [nodeA, nodeB, flood_susceptibility, min_elevation_meters, optionalWaypoints([lng,lat][])]
const ZAMBOANGA_EDGES = [
  // Central Urban Core
  [1001, 1002, 'low', 6, [[122.0756, 6.9082]]],
  [1001, 1007, 'medium', 5, [[122.0702, 6.9088]]],
  [1001, 1035, 'high', 3.5, [[122.0845, 6.9062]]],
  [1002, 1003, 'medium', 4.8, [[122.0805, 6.9136]]],
  [1002, 1006, 'low', 6, [[122.0728, 6.9145]]],
  [1003, 1004, 'medium', 4.5, []],
  [1004, 1005, 'medium', 5.2, []],
  [1003, 1035, 'medium', 4.2, [[122.0890, 6.9114]]],
  [1005, 1026, 'high', 3.8, [[122.0892, 6.9218]]],
  [1006, 1007, 'low', 6.5, []],
  [1006, 1013, 'low', 7.0, [[122.0706, 6.9205]]],
  [1007, 1008, 'low', 7.0, []],
  [1008, 1009, 'low', 6.5, []],
  [1008, 1013, 'low', 7.2, [[122.0658, 6.9204]]],
  [1009, 1010, 'medium', 5.0, []],
  [1009, 1017, 'low', 12.0, [[122.0538, 6.9315]]],
  [1010, 1011, 'medium', 4.5, []],
  [1011, 1012, 'low', 6.5, [[122.0318, 6.9212]]],

  // Sta. Maria -> Tumaga -> Pasonanca -> Dulian -> Cabatangan -> Capisan -> Muruk
  [1013, 1014, 'high', 3.6, [[122.0720, 6.9278]]],
  [1013, 1004, 'medium', 4.5, [[122.0785, 6.9210]]],
  [1014, 1015, 'high', 4.0, [[122.0722, 6.9350]]],
  [1014, 1021, 'high', 3.8, [[122.0782, 6.9338]]],
  [1014, 1026, 'high', 3.5, [[122.0812, 6.9280]]],
  [1015, 1016, 'low', 18.0, [[122.0722, 6.9430]]],
  [1015, 1018, 'low', 16.0, [[122.0675, 6.9445]]],
  [1015, 1021, 'medium', 8.0, [[122.0775, 6.9378]]],
  [1016, 1018, 'low', 22.0, [[122.0680, 6.9488]]],
  [1016, 1025, 'low', 32.0, [[122.0758, 6.9532]]],
  [1016, 1022, 'low', 24.0, [[122.0805, 6.9482]]],
  [1017, 1018, 'low', 20.0, [[122.0588, 6.9472]]],
  [1017, 1012, 'low', 14.0, [[122.0392, 6.9340]]],
  [1018, 1019, 'low', 35.0, [[122.0575, 6.9578]]],
  [1019, 1020, 'low', 65.0, [[122.0452, 6.9735]]],
  [1021, 1022, 'low', 14.0, [[122.0856, 6.9430]]],
  [1021, 1029, 'medium', 6.0, [[122.0905, 6.9362]]],
  [1022, 1023, 'low', 28.0, [[122.0920, 6.9545]]],
  [1022, 1030, 'low', 16.0, [[122.0948, 6.9482]]],
  [1023, 1024, 'low', 42.0, [[122.1008, 6.9638]]],
  [1023, 1025, 'low', 36.0, [[122.0875, 6.9588]]],
  [1023, 1030, 'low', 20.0, [[122.0992, 6.9532]]],
  [1024, 1031, 'low', 26.0, [[122.1088, 6.9585]]],

  // Guiwan -> Tugbungan -> Putik -> Divisoria -> Boalan -> Mercedes -> Culianan
  [1026, 1028, 'high', 3.6, []],
  [1028, 1027, 'high', 3.8, []],
  [1027, 1029, 'high', 3.9, []],
  [1029, 1030, 'medium', 5.5, [[122.0996, 6.9416]]],
  [1030, 1031, 'medium', 6.0, [[122.1068, 6.9478]]],
  [1031, 1032, 'low', 8.0, [[122.1190, 6.9538]]],
  [1032, 1033, 'low', 9.0, [[122.1342, 6.9606]]],
  [1033, 1034, 'low', 10.0, [[122.1440, 6.9665]]],

  // South-East Coast
  [1035, 1036, 'high', 3.5, [[122.0990, 6.9100]]],
  [1036, 1026, 'high', 3.8, [[122.0972, 6.9188]]],
  [1036, 1037, 'medium', 4.0, [[122.1135, 6.9145]]],
  [1037, 1038, 'medium', 4.0, [[122.1395, 6.9175]]],
  [1037, 1031, 'medium', 5.0, [[122.1170, 6.9325]]],
  [1038, 1033, 'low', 6.0, [[122.1502, 6.9400]]],

  // West Coast Corridor
  [1012, 1039, 'low', 6.5, [[122.0165, 6.9302]]],
  [1039, 1040, 'low', 7.0, [[122.0005, 6.9416]]],
  [1040, 1041, 'low', 6.0, [[121.9830, 6.9516]]],
  [1041, 1042, 'low', 6.0, [[121.9618, 6.9574]]],
  [1040, 1043, 'low', 18.0, [[121.9922, 6.9625]]],
  [1043, 1044, 'low', 45.0, [[121.9920, 7.0010]]],
  [1042, 1045, 'low', 6.0, [[121.9375, 6.9888]]],
  [1045, 1046, 'low', 6.5, [[121.9140, 7.0550]]],

  // Far East Coast Corridor
  [1034, 1048, 'low', 14.0, [[122.1405, 6.9890]]],
  [1034, 1049, 'low', 12.0, [[122.1510, 6.9852]]],
  [1048, 1049, 'low', 16.0, []],
  [1049, 1047, 'low', 10.0, [[122.1675, 6.9978]]],
  [1049, 1050, 'low', 15.0, [[122.1582, 7.0138]]],
  [1047, 1051, 'low', 10.0, [[122.1800, 7.0272]]],
  [1047, 1055, 'low', 8.0, [[122.2095, 6.9905]]],
  [1050, 1051, 'low', 14.0, [[122.1705, 7.0432]]],
  [1051, 1052, 'low', 12.0, [[122.1885, 7.0806]]],
  [1052, 1053, 'low', 10.0, [[122.2180, 7.1005]]],
  [1053, 1054, 'low', 10.0, [[122.2420, 7.1285]]],
];

let cachedBaselineGraph = null;

function computePolylineKm(coords) {
  let totalMeters = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    totalMeters += getDistanceMeters(coords[i][1], coords[i][0], coords[i + 1][1], coords[i + 1][0]);
  }
  return Math.max(0.01, totalMeters / 1000);
}

/**
 * Returns the pre-compiled Zamboanga City arterial road graph ({ nodesMap, edgesBySource }).
 */
export function getZamboangaBaselineRoadGraph() {
  if (cachedBaselineGraph) return cachedBaselineGraph;

  const nodesMap = {};
  const edgesBySource = {};

  for (const n of ZAMBOANGA_NODES) {
    nodesMap[n.id] = { id: n.id, lat: n.lat, lng: n.lng, label: n.label };
    edgesBySource[n.id] = [];
  }

  for (const [srcId, dstId, floodSusc, minElev, mids = []] of ZAMBOANGA_EDGES) {
    const src = nodesMap[srcId];
    const dst = nodesMap[dstId];
    if (!src || !dst) continue;

    const fwdGeom = [[src.lng, src.lat], ...mids, [dst.lng, dst.lat]];
    const revGeom = [...fwdGeom].reverse();
    const distKm = computePolylineKm(fwdGeom);

    edgesBySource[srcId].push({
      target_node: dstId,
      distance: distKm,
      geometry: fwdGeom,
      flood_susceptibility: floodSusc,
      min_elevation_meters: minElev,
    });
    edgesBySource[dstId].push({
      target_node: srcId,
      distance: distKm,
      geometry: revGeom,
      flood_susceptibility: floodSusc,
      min_elevation_meters: minElev,
    });
  }

  cachedBaselineGraph = { nodesMap, edgesBySource };
  return cachedBaselineGraph;
}
