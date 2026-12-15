import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator, Dimensions, Linking, Alert, Platform, Animated, PanResponder, Vibration, Modal, Pressable } from 'react-native';
import { AlertTriangle, Navigation, Phone, X, User, ChevronDown, ChevronUp, Info, Layers, ShieldAlert, Activity, CheckCircle2, Footprints, Bike, Car, Home } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Mapbox from '@rnmapbox/maps';
import { triggerCasualHaptic } from '../../utils/haptics';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Constants from 'expo-constants';
import api from '../../services/api';
import { getStyles } from '../../styles/EvacMap.styles';
import { useResidentStore } from '../../context/useResidentStore';
import PrimaryButton from '../../components/common/PrimaryButton';
import EmergencySOSModal from '../../components/disaster/EmergencySOSModal';
import ShelterInPlaceModal from '../../components/map/modals/ShelterInPlaceModal';
import DestinationProximityModal from '../../components/map/modals/DestinationProximityModal';
import EarthquakeWarningModal from '../../components/map/modals/EarthquakeWarningModal';
import PinLocationDetailsModal from '../../components/map/modals/PinLocationDetailsModal';
import { useTheme, useThemedStyles } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useActiveSos } from '../../context/ActiveSosContext';
import ResidentRescueHud from '../../components/rescue/ResidentRescueHud';
import QuickEmergency911Modal from '../../components/common/QuickEmergency911Modal';
import NavigationTurnBanner from '../../components/map/NavigationTurnBanner';
import ActiveThreatBanner from '../../components/map/ActiveThreatBanner';
import EvacMapHeaderBar from '../../components/map/EvacMapHeaderBar';
import EvacMapControlButtons from '../../components/map/EvacMapControlButtons';
import ShelterBottomSheet from '../../components/map/ShelterBottomSheet';
import FacilityDetailsModal from '../../components/map/modals/FacilityDetailsModal';
import { getEcho } from '../../services/echo';

import {
  initDb,
  saveShelters,
  saveHazardsExtended,
  syncRoadNetworkFromApi,
  getOfflineShelters,
  getOfflineHazardsExtended,
  loadInMemoryRoadGraph,
  getCacheSyncStatus,
  getDistanceMeters,
} from '../../services/offlineDb';
import { calculateOfflineRoute, fetchMapboxDirectionsRoute, determineTargetFacility } from '../../utils/astarRouter';
import { AUTO_RECALC_MOVE_METERS, getRouteFreshnessState, shouldAutoRecalculateRoute } from '../../utils/routeFreshness';
import {
  MAPBOX_PUBLIC_TOKEN,
  clampToZamboanga,
  ZAMBOANGA_WMSU,
  buildHazardGeoJSONFeature,
  isPointInHazard,
} from '../../utils/zamboangaGeo';
import {
  classifyResidentHazardAlert,
  shouldBypassDestinationProximityModal,
  doesCachedRouteViolateActiveHazards,
} from '../../utils/perimeterAlertHelper';
import NavigationPuck from '../../components/rescue/NavigationPuck';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

// ─── ETA Calculator ───
function getETAMinutes(distanceMeters, mode) {
  const speeds = { pedestrian: 80, '2_wheel': 250, '4_wheel': 400 }; // metres per minute
  const mPerMin = speeds[mode] || 80;
  const minutes = Math.ceil(distanceMeters / mPerMin);
  if (minutes < 1) return '< 1 min';
  if (minutes >= 60) return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return `${minutes} min`;
}

// ─── Dynamic Render Radius based on Height Bar / Map Scale (Zoom Level) ───
function getScaleRenderRadius(zoom) {
  if (zoom >= 16) return 1500;  // 1.5 km (~100m - 200m scale bar)
  if (zoom >= 15) return 2500;  // 2.5 km (~500m scale bar)
  if (zoom >= 14) return 4500;  // 4.5 km (~1 km scale bar)
  if (zoom >= 13) return 8000;  // 8 km (~2 km scale bar)
  if (zoom >= 12) return 16000; // 16 km (~5 km scale bar)
  return 40000;                 // 40 km (city-wide overview)
}

// Read Mapbox token from config or fallback, and initialize immediately
const MAPBOX_TOKEN = MAPBOX_PUBLIC_TOKEN || Constants.expoConfig?.extra?.mapboxToken || process.env.EXPO_PUBLIC_MAPBOX_TOKEN || '';
if (MAPBOX_TOKEN) {
  try {
    Mapbox.setAccessToken(MAPBOX_TOKEN);
    Mapbox.setTelemetryEnabled(false);
  } catch (_e) {}
}

export default function EvacMap({ navigation, route }) {
  const { user: authUser } = useAuth();
  const isOfflineGuest = Boolean(authUser?.offlineGuest);
  const { colors, isDarkMode } = useTheme();
  const styles = useThemedStyles(getStyles);
  const insets = useSafeAreaInsets();
  const bottomDockClearance = Math.max(insets.bottom + 94, 108);
  const SHEET_COLLAPSED = Math.max(304, 198 + bottomDockClearance);
  const SHEET_EXPANDED = Math.min(Math.round(SCREEN_HEIGHT * 0.68), 540);
  const queryClient = useQueryClient();
  const [location, setLocation] = useState(null);
  const [isPinningHomeMode, setIsPinningHomeMode] = useState(false);
  const [showSOSModal, setShowSOSModal] = useState(false);
  const [activePinDetails, setActivePinDetails] = useState(null); // 'user' | 'home' | null

  useEffect(() => {
    if (route?.params?.pinHome) {
      setTimeout(() => setIsPinningHomeMode(true), 0);
    }
  }, [route?.params?.pinHome]);

  // Local cache fallback state
  const [offlineShelters, setOfflineShelters] = useState([]);
  const [offlineHazards, setOfflineHazards] = useState([]);
  const [isOffline, setIsOffline] = useState(false);
  const [cacheSyncStatus, setCacheSyncStatus] = useState({});

  // Optimized in-memory Graph Caching and Route Throttle states
  const [preloadedGraph, setPreloadedGraph] = useState(null);
  const [cachedRoute, setCachedRoute] = useState(null);
  const [lastRoutingLocation, setLastRoutingLocation] = useState(null);
  const [isRouteBlocked, setIsRouteBlocked] = useState(false);
  const [routeWarnings, setRouteWarnings] = useState([]);
  const [routeCalculatedAt, setRouteCalculatedAt] = useState(null);
  const [routeAgeTick, setRouteAgeTick] = useState(() => Date.now());
  const [routeRefreshNonce, setRouteRefreshNonce] = useState(0);
  const lastProcessedRefreshNonceRef = useRef(0);
  const isRecalculatingRouteRef = useRef(false);
  const lastFailedRouteAttemptAtRef = useRef(0);
  const simulatedStalePreviewRef = useRef(false);
  const prevOfflineRef = useRef(false);

  // Map style switcher (defaults to dark in Dark Mode, standard streets in Light Mode)
  const [overrideStyleMode, setOverrideStyleMode] = useState(null);
  const mapStyleMode = overrideStyleMode || (isDarkMode ? 'dark' : 'streets');
  const setMapStyleMode = (mode) => setOverrideStyleMode(mode === (isDarkMode ? 'dark' : 'streets') ? null : mode);
  const [currentZoom, setCurrentZoom] = useState(14);
  const MAP_STYLE_URLS = {
    dark:      Mapbox?.StyleURL?.Dark || 'mapbox://styles/mapbox/dark-v11',
    satellite: Mapbox?.StyleURL?.SatelliteStreet || 'mapbox://styles/mapbox/satellite-streets-v12',
    streets:   Mapbox?.StyleURL?.Street || 'mapbox://styles/mapbox/streets-v12',
  };

  const isExpoGo = Constants.appOwnership === 'expo' || !Mapbox?.MapView;

  // High Contrast, Sub-tab, and Heading States
  const [isHighContrast, setIsHighContrast] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState('info'); // 'info' | 'checklist'
  const [deviceHeading, setDeviceHeading] = useState(0);

  // REV-03: Layer filter and facility details modal states
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState('all');
  const [selectedDisasterFilter, setSelectedDisasterFilter] = useState('all'); // 'all' | 'flood' | 'fire' | 'earthquake' | 'siege' | 'chemical'
  const [selectedFacilityDetails, setSelectedFacilityDetails] = useState(null);
  const [isFilterExpanded, setIsFilterExpanded] = useState(false);
  const [isDisasterFilterExpanded, setIsDisasterFilterExpanded] = useState(false);
  const [isStyleMenuOpen, setIsStyleMenuOpen] = useState(false);
  const [showSituationBrief, setShowSituationBrief] = useState(false);
  const [show911Modal, setShow911Modal] = useState(false);
  const { activeSos } = useActiveSos();
  
  // Navigation & Selection states
  const cameraRef = useRef(null);
  const currentZoomRef = useRef(14);
  const cameraChangeTimerRef = useRef(null);
  const [mapCenter, setMapCenter] = useState(null);
  const [selectedShelter, setSelectedShelter] = useState(null);
  const [isNavigating, setIsNavigating] = useState(false);
  const [isSiegeModalVisible, setIsSiegeModalVisible] = useState(false);
  const [pendingNavShelter, setPendingNavShelter] = useState(null);

  // Turn-by-Turn Navigation States (Google Maps Style)
  const [routeSteps, setRouteSteps] = useState([]);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [isActiveTurnByTurn, setIsActiveTurnByTurn] = useState(false);

  // Destination Proximity Warning Modal State
  const [showDestinationProximityModal, setShowDestinationProximityModal] = useState(false);
  const [proximityTargetFacility, setProximityTargetFacility] = useState(null);
  const [nearSiegeHazardInfo, setNearSiegeHazardInfo] = useState(null);

  const checkDestinationNearHazard = (targetFacility) => {
    if (!targetFacility || !hazards || hazards.length === 0) return null;
    const destLat = parseFloat(targetFacility.latitude);
    const destLng = parseFloat(targetFacility.longitude);

    for (const h of hazards) {
      if (h.is_active === true || h.is_active === 1 || h.is_active === '1' || h.is_active === undefined) {
        if (isPointInHazard([destLng, destLat], h, 500)) {
          const hLat = parseFloat(h.latitude);
          const hLng = parseFloat(h.longitude);
          const rad = parseFloat(h.radius_meters || 150);
          const distToDest = getDistanceMeters(destLat, destLng, hLat, hLng);
          return { hazard: h, distToDest: Math.round(distToDest), rad };
        }
      }
    }
    return null;
  };

  // Compass Bearing Calculation Helper
  const getBearing = (lat1, lon1, lat2, lon2) => {
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const lat1Rad = (lat1 * Math.PI) / 180;
    const lat2Rad = (lat2 * Math.PI) / 180;
    const y = Math.sin(dLon) * Math.cos(lat2Rad);
    const x =
      Math.cos(lat1Rad) * Math.sin(lat2Rad) -
      Math.sin(lat1Rad) * Math.cos(lat2Rad) * Math.cos(dLon);
    let brng = (Math.atan2(y, x) * 180) / Math.PI;
    return (brng + 360) % 360;
  };

  const handleStartActiveNavigation = () => {
    setIsActiveTurnByTurn(true);
    if (cameraRef.current && activeUserLocation) {
      const nextPoint = (cachedRoute && cachedRoute.length > 1) ? cachedRoute[1] : targetShelterCoords;
      const forwardBearing = (nextPoint && activeUserLocation)
        ? getBearing(activeUserLocation[1], activeUserLocation[0], nextPoint[1], nextPoint[0])
        : 0;

      cameraRef.current.setCamera({
        centerCoordinate: activeUserLocation,
        zoomLevel: 17.5,
        pitch: 0, // Eagle View: Top-down vertical perspective directly above user location
        heading: forwardBearing,
        animationDuration: 1000,
      });
    }
    Vibration.vibrate([0, 100, 50, 100]);
  };

  // Panic flash state
  const [showPanicFlash, setShowPanicFlash] = useState(false);
  const panicOpacityRef = useRef(new Animated.Value(0));
  const previousStatusRef = useRef(null);

  // Bottom sheet animation & state tracking
  const isSheetExpandedRef = useRef(false);
  const [isSheetExpanded, setIsSheetExpanded] = useState(false);
  const currentSheetHeightRef = useRef(SHEET_COLLAPSED);
  const startSheetHeightRef = useRef(SHEET_COLLAPSED);
  const sheetHeightRef = useRef(new Animated.Value(SHEET_COLLAPSED));

  const toggleSheet = useCallback((forceState) => {
    const nextState = typeof forceState === 'boolean' ? forceState : !isSheetExpandedRef.current;
    const target = nextState ? SHEET_EXPANDED : SHEET_COLLAPSED;
    isSheetExpandedRef.current = nextState;
    setIsSheetExpanded(nextState);
    triggerCasualHaptic(40);
    Animated.spring(sheetHeightRef.current, {
      toValue: target,
      useNativeDriver: false,
      speed: 15,
      bounciness: 3,
    }).start(() => {
      currentSheetHeightRef.current = target;
    });
  }, [SHEET_EXPANDED, SHEET_COLLAPSED]);

  // Keep sheet heights in sync if dimensions or safe insets update
  const sheetBoundsRef = useRef({ collapsed: SHEET_COLLAPSED, expanded: SHEET_EXPANDED, toggle: toggleSheet });
  sheetBoundsRef.current = { collapsed: SHEET_COLLAPSED, expanded: SHEET_EXPANDED, toggle: toggleSheet };

  useEffect(() => {
    const target = isSheetExpandedRef.current ? SHEET_EXPANDED : SHEET_COLLAPSED;
    currentSheetHeightRef.current = target;
    sheetHeightRef.current.setValue(target);
  }, [SHEET_COLLAPSED, SHEET_EXPANDED]);

  // Read/write routing mode globally from Zustand store
  const user = useResidentStore(state => state.user);
  const homeLocation = useResidentStore(state => state.homeLocation);
  const setHomeLocation = useResidentStore(state => state.setHomeLocation);
  const transportationMode = useResidentStore(state => state.transportationMode || 'pedestrian');
  const setTransportationMode = useResidentStore(state => state.setTransportationMode);
  const status = useResidentStore(state => state.status);
  const setSafeStatus = useResidentStore(state => state.setSafeStatus);

  // ─── Automated Geofence Arrival State ───
  const [geofencePrompt, setGeofencePrompt] = useState(null);
  const [isGeofenceCheckingIn, setIsGeofenceCheckingIn] = useState(false);
  const isGeofenceCheckingInRef = useRef(false);
  const checkedInShelterIdRef = useRef(null);
  const dismissedSheltersRef = useRef(new Set());

  const lastHazardsRef = useRef(null);
  const lastShelterCoordsRef = useRef(null);

  // ─── Panic Flash on first danger detection ───
  useEffect(() => {
    if (status === 'danger' && previousStatusRef.current !== 'danger') {
      setShowPanicFlash(true);
      Vibration.vibrate([0, 300, 100, 300, 100, 300]);
      
      Animated.sequence([
        Animated.timing(panicOpacityRef.current, { toValue: 1, duration: 200, useNativeDriver: true }),
        Animated.delay(1200),
        Animated.timing(panicOpacityRef.current, { toValue: 0, duration: 500, useNativeDriver: true }),
      ]).start(() => setShowPanicFlash(false));
    }
    previousStatusRef.current = status;
  }, [status]);

  // ─── Bottom Sheet Pan Responder ───
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, gestureState) => Math.abs(gestureState.dy) > 3,
      onPanResponderGrant: () => {
        startSheetHeightRef.current = currentSheetHeightRef.current;
      },
      onPanResponderMove: (_, gestureState) => {
        const { collapsed, expanded } = sheetBoundsRef.current;
        const newHeight = startSheetHeightRef.current - gestureState.dy;
        const clampedHeight = Math.max(collapsed, Math.min(expanded, newHeight));
        sheetHeightRef.current.setValue(clampedHeight);
        currentSheetHeightRef.current = clampedHeight;
      },
      onPanResponderRelease: (_, gestureState) => {
        const { collapsed, expanded, toggle } = sheetBoundsRef.current;
        // Quick tap detection on handle
        if (Math.abs(gestureState.dy) < 6 && Math.abs(gestureState.dx) < 6) {
          toggle();
          return;
        }

        let shouldExpand = isSheetExpandedRef.current;
        if (gestureState.vy < -0.4) {
          shouldExpand = true;
        } else if (gestureState.vy > 0.4) {
          shouldExpand = false;
        } else {
          const midpoint = (collapsed + expanded) / 2;
          shouldExpand = currentSheetHeightRef.current > midpoint;
        }

        toggle(shouldExpand);
      },
    })
  ).current;

  // Initialize DB and load cached data on mount
  useEffect(() => {
    initDb();
    try {
      const cachedS = getOfflineShelters();
      const cachedH = getOfflineHazardsExtended(); // P4: use extended schema so offline hazards have type+severity
      setTimeout(() => {
        setCacheSyncStatus(getCacheSyncStatus());
        setOfflineShelters(cachedS);
        setOfflineHazards(cachedH);
      }, 0);

      // Load road graph data from database
      const graph = loadInMemoryRoadGraph();
      if (graph) {
        setTimeout(() => {
          setPreloadedGraph(graph);
        }, 0);
      }
    } catch (e) {
      console.warn('Could not read SQLite database cache on startup:', e);
    }
  }, []);

  // Poll Consolidated Resident Map Data every 30 seconds (active shelters + active hazards)
  // Offline Emergency Guests use public endpoints when online and SQLite cache when offline
  const { data: mapData, isLoading: isLoadingMap, isError: isMapError } = useQuery({
    queryKey: ['resident-map-data', isOfflineGuest ? 'guest' : 'auth'],
    queryFn: async () => {
      if (isOfflineGuest) {
        const [sheltersRes, hazardsRes] = await Promise.all([
          api.get('/shelters/active'),
          api.get('/hazards'),
        ]);
        return {
          shelters: sheltersRes.data?.data ?? sheltersRes.data ?? [],
          hazards: hazardsRes.data?.data ?? hazardsRes.data ?? [],
        };
      }
      return api.get('/resident/map-data').then(res => res.data);
    },
    refetchInterval: 30000,
    staleTime: 20000,
    retry: 1
  });

  // Real-time synchronization for hazard updates from DRRM / EOC
  useEffect(() => {
    const echo = getEcho();
    if (!echo || !echo.channel) return;

    const channel = echo.channel('map-updates');
    const refreshMap = () => {
      queryClient.invalidateQueries({ queryKey: ['resident-map-data'] });
    };

    channel.listen('.hazard.created', refreshMap);
    channel.listen('.hazard.resolved', refreshMap);

    return () => {
      channel.stopListening('.hazard.created');
      channel.stopListening('.hazard.resolved');
    };
  }, [queryClient]);

  const { data: roadNetworkData } = useQuery({
    queryKey: ['road-network'],
    queryFn: () => api.get('/road-network').then(res => res.data),
    staleTime: 5 * 60 * 1000,
    retry: 1,
    gcTime: 10 * 60 * 1000,
  });

  useEffect(() => {
    if (roadNetworkData && roadNetworkData.nodes?.length > 0) {
      syncRoadNetworkFromApi(roadNetworkData);
      try {
        const graph = loadInMemoryRoadGraph();
        setTimeout(() => {
          setCacheSyncStatus(getCacheSyncStatus());
          if (graph) setPreloadedGraph(graph);
        }, 0);
      } catch (e) {
        console.warn('Graph reload after network sync failed:', e);
      }
    }
  }, [roadNetworkData]);

  const sheltersData = mapData?.shelters;
  const hazardsData = mapData?.hazards;
  const isLoadingShelters = isLoadingMap;

  useEffect(() => {
    if (sheltersData) {
      saveShelters(sheltersData);
      setTimeout(() => {
        setCacheSyncStatus(getCacheSyncStatus());
        setOfflineShelters(sheltersData);
        setIsOffline(false);
      }, 0);
    }
  }, [sheltersData]);

  useEffect(() => {
    if (hazardsData) {
      saveHazardsExtended(hazardsData);
      setTimeout(() => {
        setCacheSyncStatus(getCacheSyncStatus());
        setOfflineHazards(hazardsData);
        setIsOffline(false);
      }, 0);
    }
  }, [hazardsData]);

  useEffect(() => {
    if (sheltersData || mapData) {
      setTimeout(() => setIsOffline(false), 0);
    }
  }, [sheltersData, mapData]);

  useEffect(() => {
    if (isMapError && !mapData) {
      setTimeout(() => {
        setIsOffline(true);
      }, 0);
    }
  }, [isMapError, mapData]);

  useEffect(() => {
    let subscription;
    let headingSubscription;
    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        console.warn('Permission to access location was denied');
        return;
      }
      const initial = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.BestForNavigation });
      if (initial?.coords) {
        setLocation(clampToZamboanga([initial.coords.longitude, initial.coords.latitude], ZAMBOANGA_WMSU));
      }
      
      subscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.BestForNavigation,
          distanceInterval: 2,
          timeInterval: 1500,
        },
        (loc) => {
          if (loc?.coords) {
            setLocation(clampToZamboanga([loc.coords.longitude, loc.coords.latitude], ZAMBOANGA_WMSU));
          }
        }
      );

      try {
        let lastHeading = 0;
        let lastUpdateTime = 0;
        headingSubscription = await Location.watchHeadingAsync((data) => {
          const newHeading = Math.round(data.trueHeading || data.magneticHeading || 0);
          const now = Date.now();
          // Filter sensor noise: only update if rotated >= 3 degrees and at least 250ms elapsed
          if (Math.abs(newHeading - lastHeading) >= 3 && now - lastUpdateTime >= 250) {
            lastHeading = newHeading;
            lastUpdateTime = now;
            setDeviceHeading(newHeading);
          }
        });
      } catch (e) {
        console.warn('Failed to start watchHeadingAsync:', e);
      }
    })();
    return () => {
      subscription?.remove();
      headingSubscription?.remove();
    };
  }, []);

  const shelters = useMemo(() => {
    return (Array.isArray(sheltersData) && sheltersData.length > 0)
      ? sheltersData
      : (Array.isArray(sheltersData?.data) ? sheltersData.data : (Array.isArray(offlineShelters) ? offlineShelters : []));
  }, [sheltersData, offlineShelters]);

  const hazards = useMemo(() => {
    const rawHazardsList = (Array.isArray(hazardsData) && hazardsData.length > 0)
      ? hazardsData
      : (Array.isArray(hazardsData?.data) ? hazardsData.data : (Array.isArray(offlineHazards) ? offlineHazards : []));
    return (Array.isArray(rawHazardsList) ? rawHazardsList : []).filter(
      h => h && (h.is_active === true || h.is_active === 1 || h.is_active === '1' || h.is_active === undefined)
    );
  }, [hazardsData, offlineHazards]);

  // Filter active hazards based on Disaster Preset Filter
  const filteredHazards = useMemo(() => {
    if (selectedDisasterFilter === 'all') return hazards;
    return hazards.filter(h => {
      if (!h) return false;
      const hType = (h.hazard_type || '').toLowerCase();
      if (selectedDisasterFilter === 'flood') return ['flood', 'landslide', 'tsunami', 'water'].some(t => hType.includes(t));
      if (selectedDisasterFilter === 'fire') return ['fire', 'wildfire', 'explosion', 'smoke'].some(t => hType.includes(t));
      if (selectedDisasterFilter === 'earthquake') return ['earthquake', 'tremor', 'structural_collapse', 'fault'].some(t => hType.includes(t));
      if (selectedDisasterFilter === 'siege') return ['siege', 'armed', 'conflict', 'civil_unrest', 'security'].some(t => hType.includes(t));
      if (selectedDisasterFilter === 'chemical') return ['chemical', 'biohazard', 'gas', 'toxic', 'decontamination'].some(t => hType.includes(t));
      return true;
    });
  }, [hazards, selectedDisasterFilter]);

  // Filter shelters/places based on Category AND Disaster Preset Filter
  const safeShelters = useMemo(() => (Array.isArray(shelters) ? shelters : []), [shelters]);
  const filteredShelters = useMemo(() => {
    return safeShelters.filter(shelter => {
      if (!shelter) return false;
      // Exclude closed or completely full shelters from pathfinding suggestions
      if (shelter.status === 'closed' || shelter.status === 'full') return false;

      // 1. Facility Category Filter
      if (selectedCategoryFilter === 'shelter' && !(shelter.facility_type === 'evacuation_center' || !shelter.facility_type)) return false;
      if (selectedCategoryFilter === 'safe_zone' && shelter.facility_type !== 'safe_zone') return false;
      if (selectedCategoryFilter === 'assembly_point' && shelter.facility_type !== 'assembly_point') return false;
      if (selectedCategoryFilter === 'security' && !['police_station', 'military_base'].includes(shelter.facility_type)) return false;

      // 2. Disaster Preset Filter Context
      if (selectedDisasterFilter === 'all') return true;
      const fType = (shelter.facility_type || '').toLowerCase();
      if (selectedDisasterFilter === 'flood') return ['safe_zone', 'evacuation_center', 'hospital'].includes(fType);
      if (selectedDisasterFilter === 'fire') return ['assembly_point', 'fire_station', 'evacuation_center'].includes(fType);
      if (selectedDisasterFilter === 'earthquake') return ['assembly_point', 'hospital', 'evacuation_center'].includes(fType);
      if (selectedDisasterFilter === 'siege') return ['police_station', 'military_base', 'evacuation_center', 'safe_zone'].includes(fType);
      if (selectedDisasterFilter === 'chemical') return ['hospital', 'safe_zone', 'evacuation_center'].includes(fType);
      return true;
    });
  }, [safeShelters, selectedCategoryFilter, selectedDisasterFilter]);

  // Default fallback to Zamboanga City (WMSU) if GPS is completely unavailable
  const defaultZamboangaPos = useMemo(() => ZAMBOANGA_WMSU, []);
  const isValidCoordinate = (pos) => {
    if (!pos || !Array.isArray(pos) || pos.length < 2) return false;
    const lng = Number(pos[0]);
    const lat = Number(pos[1]);
    return !isNaN(lng) && !isNaN(lat) && lng !== 0 && lat !== 0;
  };

  // Dynamic User Location Determination:
  // 1. Priority 1: Physical Device GPS (real-time phone location right now)
  // 2. Priority 2: Custom Home Location in Profile (fallback when device GPS is unavailable)
  // 3. Priority 3: Registered profile coordinates / Barangay Center
  // 4. Fallback: Tetuan Barangay Center [122.084, 6.918]
  const activeUserLocation = useMemo(() => {
    // 1. Live device GPS is primary
    if (isValidCoordinate(location)) {
      return location;
    }
    // 2. Home Location fallback if GPS not locked
    if (isValidCoordinate(homeLocation)) {
      return homeLocation;
    }
    
    // 3. User saved profile coordinates
    const userLat = parseFloat(user?.last_latitude || user?.latitude);
    const userLng = parseFloat(user?.last_longitude || user?.longitude);
    if (!isNaN(userLat) && !isNaN(userLng) && isValidCoordinate([userLng, userLat])) {
      return [userLng, userLat];
    }

    // 4. Barangay center fallback
    const barangayName = user?.family_profile?.barangay || user?.barangay;
    if (barangayName) {
      const barangayCoords = {
        'Tetuan': [122.0882, 6.9185],
        'Tumaga': [122.0780, 6.9410],
        'Baliwasan': [122.0573, 6.9126],
        'San Jose': [122.0450, 6.9230],
        'Putik': [122.0950, 6.9350],
      };
      const bCoords = barangayCoords[barangayName];
      if (bCoords) return bCoords;
    }

    return defaultZamboangaPos;
  }, [location, homeLocation, user, defaultZamboangaPos]);

  const homeDistanceKm = useMemo(() => {
    if (!activeUserLocation || !homeLocation) return null;
    const dMeters = getDistanceMeters(activeUserLocation[1], activeUserLocation[0], homeLocation[1], homeLocation[0]);
    return (dMeters / 1000).toFixed(2);
  }, [activeUserLocation, homeLocation]);

  // ─── Initial Map Camera Centering (guarantees view centers on Zamboanga City immediately) ───
  const hasInitialCenteredRef = useRef(false);
  useEffect(() => {
    if (!hasInitialCenteredRef.current && cameraRef.current && activeUserLocation) {
      hasInitialCenteredRef.current = true;
      cameraRef.current.setCamera({
        centerCoordinate: activeUserLocation,
        zoomLevel: 14,
        animationDuration: 800,
      });
    }
  }, [activeUserLocation]);

  // ─── Proximity Hazard & Threat Protocol Analysis (Shape-Aware: Circle, Corridor, Perimeter) ───
  const residentHazardAlert = useMemo(() => {
    return classifyResidentHazardAlert(activeUserLocation, hazards, transportationMode);
  }, [activeUserLocation, hazards, transportationMode]);

  const activeThreatsNearUser = residentHazardAlert.nearbyHazards;

  // ─── Automated Geofence Arrival Detection (<= 80 meters) ───
  useEffect(() => {
    if (!activeUserLocation || !Array.isArray(activeUserLocation) || activeUserLocation.length < 2 || geofencePrompt || isGeofenceCheckingIn) return;
    if (!safeShelters || safeShelters.length === 0) return;

    const userLng = activeUserLocation[0];
    const userLat = activeUserLocation[1];

    for (const s of safeShelters) {
      if (!s.latitude || !s.longitude || s.status === 'closed') continue;
      if (checkedInShelterIdRef.current === s.id) continue;
      if (dismissedSheltersRef.current.has(s.id)) continue;

      const dist = getDistanceMeters(userLat, userLng, Number(s.latitude), Number(s.longitude));
      if (dist <= 80) {
        setTimeout(() => {
          setGeofencePrompt({ shelter: s, distanceMeters: Math.round(dist) });
        }, 0);
        Vibration.vibrate([0, 80, 50, 80]);
        break;
      }
    }
  }, [activeUserLocation, safeShelters, geofencePrompt, isGeofenceCheckingIn]);

  const handleConfirmGeofenceCheckIn = async (targetShelter) => {
    if (!targetShelter || !activeUserLocation || isGeofenceCheckingIn || isGeofenceCheckingInRef.current) return;
    isGeofenceCheckingInRef.current = true;
    setIsGeofenceCheckingIn(true);
    try {
      await api.post(`/shelters/${targetShelter.id}/geofence-checkin`, {
        latitude: activeUserLocation[1],
        longitude: activeUserLocation[0],
      });
      checkedInShelterIdRef.current = targetShelter.id;
      setGeofencePrompt(null);
      setSafeStatus({
        shelter_name: targetShelter.name,
        checked_in_at: new Date().toISOString(),
      });
      Alert.alert(
        '🎉 Check-In Confirmed!',
        `Welcome to ${targetShelter.name}!\n\nYour family has been automatically registered in the system.\n\nPlease proceed inside to the CSWDO relief desk to claim your supplies.`
      );
    } catch (err) {
      const msg = err?.response?.data?.message || 'Geofence check-in could not be completed.';
      Alert.alert('Check-In Notice', msg);
    } finally {
      isGeofenceCheckingInRef.current = false;
      setIsGeofenceCheckingIn(false);
    }
  };

  const activeSiegeThreat = useMemo(() => {
    return activeThreatsNearUser.find(h =>
      ['siege', 'war', 'active_shooter', 'civil_unrest'].includes(h.hazard_type) ||
      (h.disaster_category === 'man_made' && h.severity_level === 'high')
    );
  }, [activeThreatsNearUser]);

  const isResidentInsideSiege = useMemo(() => {
    return (activeUserLocation && hazards && hazards.length > 0)
      ? hazards.some(h => {
          if (!['siege', 'war', 'active_shooter', 'civil_unrest'].includes(h.hazard_type) &&
              !(h.disaster_category === 'man_made' && h.severity_level === 'high')) {
            return false;
          }
          return isPointInHazard(activeUserLocation, h, 300); // Inside siege zone/perimeter or 300m crossfire buffer
        })
      : false;
  }, [activeUserLocation, hazards]);

  const activeDisasterNearUser = useMemo(() => {
    if (residentHazardAlert.hazard) return residentHazardAlert.hazard;
    return activeThreatsNearUser.find(h =>
      ['flood', 'landslide', 'typhoon', 'tsunami', 'fire', 'building_fire', 'explosion', 'road_block'].includes(h.hazard_type) ||
      h.severity_level === 'high' || h.severity_level === 'critical'
    );
  }, [residentHazardAlert, activeThreatsNearUser]);

  // Earthquake Broadcast Warning Detector (Manual Hazards & Live USGS Feed)
  const activeEarthquakeHazard = (hazards && hazards.length > 0)
    ? hazards.find(h =>
        (h.is_active === true || h.is_active === 1 || h.is_active === '1' || h.is_active === undefined) &&
        (h.hazard_type === 'earthquake' || h.name?.toLowerCase().includes('earthquake') || h.name?.toLowerCase().includes('tremor'))
      )
    : null;

  // Live USGS Earthquake feed for seismic events near Zamboanga
  const { data: earthquakeFeed } = useQuery({
    queryKey: ['recent-earthquakes'],
    queryFn: () => api.get('/earthquakes/recent').then(res => res.data),
    refetchInterval: 60000,
    staleTime: 45000,
    retry: 1,
  });

  const { data: serverAcknowledgedData } = useQuery({
    queryKey: ['earthquake-acknowledged-ids'],
    queryFn: () => api.get('/earthquakes/acknowledged-ids').then(r => r.data?.data || []),
    refetchInterval: 60000,  // poll every 60s — same cadence as the earthquake feed
    staleTime: 45000,
    retry: 1,
  });
  const serverAcknowledgedIds = useMemo(() => serverAcknowledgedData || [], [serverAcknowledgedData]);

  const recentQuakes = useMemo(() => earthquakeFeed?.data || [], [earthquakeFeed]);
  const latestSignificantQuake = useMemo(() => {
    if (!recentQuakes || recentQuakes.length === 0) return null;
    return recentQuakes.find(q =>
      // Suppress negligible/informational quakes from opening intrusive alert popup
      (q.guidance_tier ? q.guidance_tier !== 'informational' : (q.magnitude >= 4.0 && (q.distance_km == null || q.distance_km <= 250))) &&
      !serverAcknowledgedIds.includes(q.id)
    ) || null;
  }, [recentQuakes, serverAcknowledgedIds]);

  // Combined Earthquake Alert (either CDRRMO manual hazard or live USGS event)
  const activeEarthquakeEvent = useMemo(() => {
    if (activeEarthquakeHazard) {
      return {
        ...activeEarthquakeHazard,
        guidance_tier: activeEarthquakeHazard.guidance_tier || 'emergency',
        guidance_title: activeEarthquakeHazard.guidance_title || '🚨 CRITICAL: EARTHQUAKE DETECTED',
        guidance_action: activeEarthquakeHazard.guidance_action || 'Duck, Cover & Hold',
        safety_directive: activeEarthquakeHazard.safety_directive || 'Duck, Cover & Hold under a sturdy desk or table.',
        source: 'CDRRMO Advisory Broadcast',
      };
    }
    if (latestSignificantQuake) {
      return {
        id: latestSignificantQuake.id,
        name: latestSignificantQuake.place,
        latitude: latestSignificantQuake.latitude ?? latestSignificantQuake.coordinates?.latitude,
        longitude: latestSignificantQuake.longitude ?? latestSignificantQuake.coordinates?.longitude,
        depth_km: latestSignificantQuake.depth_km ?? latestSignificantQuake.coordinates?.depth_km,
        magnitude: latestSignificantQuake.magnitude,
        severity: latestSignificantQuake.severity,
        distance_km: latestSignificantQuake.distance_km ?? latestSignificantQuake.distance_from_zamboanga_km,
        time: latestSignificantQuake.time,
        tsunami: latestSignificantQuake.tsunami,
        tsunami_threat: latestSignificantQuake.tsunami_threat || (latestSignificantQuake.tsunami === 1),
        guidance_tier: latestSignificantQuake.guidance_tier || ((latestSignificantQuake.distance_km ?? 0) > 40 ? 'advisory' : 'emergency'),
        guidance_title: latestSignificantQuake.guidance_title,
        guidance_action: latestSignificantQuake.guidance_action,
        safety_directive: latestSignificantQuake.safety_directive,
        peis_label: latestSignificantQuake.peis_label,
        source: 'USGS Real-Time Seismic Network',
      };
    }
    return null;
  }, [activeEarthquakeHazard, latestSignificantQuake]);

  const [dismissedEarthquakeIds, setDismissedEarthquakeIds] = useState([]);

  // Load persisted dismissed IDs from AsyncStorage on mount
  useEffect(() => {
    AsyncStorage.getItem('evac_dismissed_earthquake_ids').then(stored => {
      if (stored) {
        try { setDismissedEarthquakeIds(JSON.parse(stored)); } catch {}
      }
    });
  }, []);

  const hasDismissedEarthquakeModal = useMemo(() => {
    if (!activeEarthquakeEvent?.id) return false;
    return (
      dismissedEarthquakeIds.includes(String(activeEarthquakeEvent.id)) ||
      serverAcknowledgedIds.includes(String(activeEarthquakeEvent.id))
    );
  }, [activeEarthquakeEvent, dismissedEarthquakeIds, serverAcknowledgedIds]);

  useEffect(() => {
    if (activeEarthquakeEvent && !hasDismissedEarthquakeModal) {
      if (activeEarthquakeEvent.guidance_tier === 'emergency') {
        Vibration.vibrate([0, 400, 200, 400, 200, 400]);
      } else {
        Vibration.vibrate([0, 250, 150, 250]);
      }
    }
  }, [activeEarthquakeEvent, hasDismissedEarthquakeModal]);

  const activeAlertKey = activeSiegeThreat?.id
    ? `siege-${activeSiegeThreat.id}`
    : residentHazardAlert.hazard?.id
    ? `${residentHazardAlert.tier}-${residentHazardAlert.hazard.id}`
    : activeDisasterNearUser?.id || null;
  const [dismissedAlertKey, setDismissedAlertKey] = useState(null);

  // Auto-launch custom Siege Safety Modal once on app open ONLY if resident is actually inside a siege hazard zone
  const hasAutoPromptedSiegeRef = useRef(false);
  useEffect(() => {
    if ((isResidentInsideSiege || activeSiegeThreat) && !hasAutoPromptedSiegeRef.current) {
      hasAutoPromptedSiegeRef.current = true;
      const timer = setTimeout(() => {
        setIsSiegeModalVisible(true);
        Vibration.vibrate([0, 150, 100, 150]);
      }, 600);
      return () => clearTimeout(timer);
    }
  }, [isResidentInsideSiege, activeSiegeThreat]);

  // Auto-dismiss nearby advisory banners after 8 seconds, but keep Siege and physically-inside Perimeter/Zone banners PERSISTENT
  useEffect(() => {
    if (activeAlertKey && !activeSiegeThreat && !residentHazardAlert.isPersistent) {
      const timer = setTimeout(() => {
        setDismissedAlertKey(activeAlertKey);
      }, 8000);
      return () => clearTimeout(timer);
    }
  }, [activeAlertKey, activeSiegeThreat, residentHazardAlert.isPersistent]);

  const showAlertBanner = Boolean(activeAlertKey && dismissedAlertKey !== activeAlertKey);

  const nearestShelter = useMemo(() => {
    if (activeUserLocation && filteredShelters.length > 0) {
      const targetResult = determineTargetFacility(activeUserLocation[1], activeUserLocation[0], filteredShelters, filteredHazards, selectedCategoryFilter);
      if (targetResult && targetResult.facility) {
        return targetResult.facility;
      }
    }
    return null;
  }, [activeUserLocation, filteredShelters, filteredHazards, selectedCategoryFilter]);

  const activeTargetShelter = selectedShelter || nearestShelter;

  // ─── Scope Rendering to Height Bar / Map Scale ───
  const renderCenter = mapCenter || activeUserLocation;
  const renderRadius = useMemo(() => getScaleRenderRadius(currentZoom), [currentZoom]);

  // Render only shelters within the scale bar / height bar scope
  const visibleShelters = useMemo(() => {
    if (!renderCenter) return filteredShelters;
    return filteredShelters.filter(s => {
      // Always retain active target shelter and selected shelter so navigation is never clipped
      if (activeTargetShelter && s.id === activeTargetShelter.id) return true;
      if (selectedShelter && s.id === selectedShelter.id) return true;
      const sLat = parseFloat(s.latitude);
      const sLng = parseFloat(s.longitude);
      if (isNaN(sLat) || isNaN(sLng)) return false;
      const dist = getDistanceMeters(renderCenter[1], renderCenter[0], sLat, sLng);
      return dist <= renderRadius;
    });
  }, [filteredShelters, renderCenter, renderRadius, activeTargetShelter, selectedShelter]);

  // Render only hazards and floods within the scale bar / height bar scope
  const visibleHazards = useMemo(() => {
    if (!renderCenter || !filteredHazards) return filteredHazards || [];
    return filteredHazards.filter(h => {
      const hLat = parseFloat(h.latitude);
      const hLng = parseFloat(h.longitude);
      if (isNaN(hLat) || isNaN(hLng)) return false;
      const hRadius = parseFloat(h.radius_meters || 50);
      const dist = getDistanceMeters(renderCenter[1], renderCenter[0], hLat, hLng);
      return dist <= renderRadius + hRadius;
    });
  }, [filteredHazards, renderCenter, renderRadius]);

  const targetShelterCoords = activeTargetShelter
    ? [parseFloat(activeTargetShelter.longitude), parseFloat(activeTargetShelter.latitude)]
    : null;
  const targetLng = targetShelterCoords?.[0];
  const targetLat = targetShelterCoords?.[1];

  const distanceMeters = (activeUserLocation && targetShelterCoords)
    ? getDistanceMeters(activeUserLocation[1], activeUserLocation[0], targetShelterCoords[1], targetShelterCoords[0])
    : 0;

  const distanceKm = distanceMeters > 0 ? (distanceMeters / 1000).toFixed(2) : '0.00';

  // Hysteresis Deadband Buffer (1.4 km - 1.6 km) to prevent GPS Jitter UI Flickering
  const prevSiegeStateRef = useRef(false);

  const isShelterNearbyForSiege = (() => {
    if (!nearestShelter || distanceMeters <= 0) {
      prevSiegeStateRef.current = false;
      return false;
    }

    if (distanceMeters <= 1400) {
      prevSiegeStateRef.current = true;
    } else if (distanceMeters >= 1600) {
      prevSiegeStateRef.current = false;
    }

    return prevSiegeStateRef.current;
  })();

  const proceedWithNavigation = (dest) => {
    if (!dest) return;

    if (dest.status === 'closed') {
      Alert.alert(
        '⛔ Shelter Closed',
        `${dest.name || 'This shelter'} is currently closed. Please select an active open shelter.`,
        [{ text: 'Understood' }]
      );
      triggerCasualHaptic(40);
      return;
    }

    const maxCap = Number(dest.max_capacity || dest.capacity || 0);
    const currOcc = Number(dest.current_occupancy || dest.occupancy || 0);
    const surgeLimit = maxCap > 0 ? Math.ceil(maxCap * 1.20) : Infinity;

    // Pillar 2: If exceeded 120% surge capacity limit, redirect to adjacent facility
    if (maxCap > 0 && currOcc >= surgeLimit) {
      const adjacentShelter = safeShelters.find(
        (s) => s.id !== dest.id && s.status !== 'closed' && (Number(s.current_occupancy || 0) < Number(s.max_capacity || 100) * 1.20)
      );

      Alert.alert(
        '⛔ Maximum Surge Limit Exceeded (>120%)',
        `${dest.name || 'This shelter'} has exceeded its authorized 120% emergency surge limit (${currOcc}/${maxCap} persons).\n\n` +
          (adjacentShelter
            ? `Redirecting you to adjacent facility: ${adjacentShelter.name}.`
            : `Please select another evacuation center with available intake capacity.`),
        [
          adjacentShelter
            ? {
                text: `Redirect to ${adjacentShelter.name}`,
                onPress: () => proceedWithNavigation(adjacentShelter),
              }
            : { text: 'Understood' },
        ]
      );
      triggerCasualHaptic(40);
      return;
    }

    // Pillar 2: If between 100% and 120%, notify about authorized emergency surge capacity
    if (dest.status === 'full' || (maxCap > 0 && currOcc >= maxCap && currOcc < surgeLimit)) {
      Alert.alert(
        '⚠️ Authorized Emergency Surge Capacity Active',
        `${dest.name || 'This shelter'} has reached standard capacity (${currOcc}/${maxCap}).\n\nNDRRMC emergency surge protocols (up to 120%) are authorized for incoming families. Proceed to this center or redirect to an adjacent facility?`,
        [
          {
            text: 'Proceed to Shelter (Surge)',
            onPress: () => startNavigationInternal(dest),
          },
          {
            text: 'Find Adjacent Center',
            onPress: () => {
              const adjacent = safeShelters.find(
                (s) => s.id !== dest.id && s.status !== 'closed' && (Number(s.current_occupancy || 0) < Number(s.max_capacity || 100))
              );
              if (adjacent) {
                proceedWithNavigation(adjacent);
              } else {
                startNavigationInternal(dest);
              }
            },
            style: 'cancel',
          },
        ]
      );
      triggerCasualHaptic(40);
      return;
    }

    startNavigationInternal(dest);
  };

  const startNavigationInternal = (dest) => {
    setSelectedShelter(dest);
    setIsNavigating(true);

    const targetCoords = [parseFloat(dest.longitude), parseFloat(dest.latitude)];
    if (cameraRef.current && activeUserLocation && targetCoords) {
      const minLng = Math.min(activeUserLocation[0], targetCoords[0]);
      const maxLng = Math.max(activeUserLocation[0], targetCoords[0]);
      const minLat = Math.min(activeUserLocation[1], targetCoords[1]);
      const maxLat = Math.max(activeUserLocation[1], targetCoords[1]);

      cameraRef.current.setCamera({
        bounds: {
          ne: [maxLng, maxLat],
          sw: [minLng, minLat],
          paddingBottom: 180,
          paddingTop: 100,
          paddingLeft: 60,
          paddingRight: 60,
        },
        animationDuration: 1000,
      });
    }
    Vibration.vibrate([0, 100, 50, 100]);
  };

  const handleOneClickEvacuate = (targetFacility) => {
    const dest = targetFacility || activeTargetShelter || nearestShelter;
    if (!dest) return;

    // Siege Hazard Safety Protocol: Trigger custom dark glassmorphic Armed Threat Modal on any navigation attempt if inside siege zone
    if (isResidentInsideSiege || activeSiegeThreat) {
      setPendingNavShelter(dest);
      setIsSiegeModalVisible(true);
      Vibration.vibrate([0, 100, 50, 100]);
      return;
    }

    // Proximity Warning Protocol: Trigger Warning Modal unless resident is escaping an impassable perimeter via 1-tap Egress
    const bypassProximity = shouldBypassDestinationProximityModal(
      residentHazardAlert,
      dest,
      hazards,
      transportationMode
    );
    if (!bypassProximity) {
      const hazardNearDestInfo = checkDestinationNearHazard(dest);
      if (hazardNearDestInfo) {
        setProximityTargetFacility(dest);
        setNearSiegeHazardInfo(hazardNearDestInfo);
        setShowDestinationProximityModal(true);
        Vibration.vibrate([0, 150, 100, 150]);
        return;
      }
    }

    proceedWithNavigation(dest);
  };

  useEffect(() => {
    if (!isNavigating || !activeUserLocation || !targetShelterCoords) {
      isRecalculatingRouteRef.current = false;
      lastFailedRouteAttemptAtRef.current = 0;
      setTimeout(() => {
        setCachedRoute(null);
        setLastRoutingLocation(null);
        setRouteCalculatedAt(null);
      }, 0);
      return;
    }

    if (isRecalculatingRouteRef.current) {
      return;
    }

    const shelterChanged =
      targetShelterCoords?.[0] !== lastShelterCoordsRef.current?.[0] ||
      targetShelterCoords?.[1] !== lastShelterCoordsRef.current?.[1];
    const getHazardFingerprint = (list) =>
      (list || [])
        .map((h) => {
          const coordLen = typeof h?.corridor_coordinates === 'string'
            ? h.corridor_coordinates.length
            : (h?.corridor_coordinates?.length || 0);
          return `${h?.id}:${h?.geometry_type || 'circle'}:${h?.severity_level || ''}:${h?.radius_meters ?? h?.radius ?? ''}:${h?.is_active !== false ? 1 : 0}:${coordLen}`;
        })
        .join('|');
    const hazardsChanged = getHazardFingerprint(hazards) !== getHazardFingerprint(lastHazardsRef.current);

    const reconnected = prevOfflineRef.current === true && isOffline === false;
    prevOfflineRef.current = isOffline;
    const autoCheck = shouldAutoRecalculateRoute({
      calculatedAtMs: routeCalculatedAt,
      nowMs: routeAgeTick,
      hazardVersionChanged: hazardsChanged,
      reconnected,
    });

    const manualRefreshRequested = routeRefreshNonce !== lastProcessedRefreshNonceRef.current;
    const recentlyFailed = !manualRefreshRequested && !shelterChanged && !hazardsChanged && !reconnected
      && lastFailedRouteAttemptAtRef.current > 0
      && (Date.now() - lastFailedRouteAttemptAtRef.current) < 30_000;

    let shouldRecalculate = false;
    if (shelterChanged || hazardsChanged || reconnected || manualRefreshRequested || (autoCheck.shouldRecalculate && !simulatedStalePreviewRef.current)) {
      shouldRecalculate = true;
      simulatedStalePreviewRef.current = false;
      lastProcessedRefreshNonceRef.current = routeRefreshNonce;
    } else if ((!lastRoutingLocation || !cachedRoute) && !recentlyFailed) {
      shouldRecalculate = true;
    } else if (lastRoutingLocation) {
      const dist = getDistanceMeters(
        activeUserLocation[1],
        activeUserLocation[0],
        lastRoutingLocation[1],
        lastRoutingLocation[0]
      );
      // Offline mode uses AUTO_RECALC_MOVE_METERS (50m) so stationary indoor GPS jitter
      // doesn't prematurely reset the 5-minute offline freshness timer; online uses 25m.
      const moveThresholdMeters = isOffline ? AUTO_RECALC_MOVE_METERS : 25;
      if (dist >= moveThresholdMeters && !recentlyFailed) {
        shouldRecalculate = true;
      }
    }

    let cancelled = false;
    if (shouldRecalculate) {
      isRecalculatingRouteRef.current = true;
      lastHazardsRef.current = hazards;
      lastShelterCoordsRef.current = targetShelterCoords;

      (async () => {
        try {
          const ROUTE_CACHE_KEY = '@evacroute_cached_routes_v1';
          const shelterKey = activeTargetShelter?.id ? String(activeTargetShelter.id) : `${targetShelterCoords[0].toFixed(4)},${targetShelterCoords[1].toFixed(4)}`;

          let result = null;
          let isHazardIntersected = false;

          if (!isOffline) {
            // 1. Try Mapbox Directions API with hazard exclusion when online
            result = await fetchMapboxDirectionsRoute(activeUserLocation, targetShelterCoords, MAPBOX_TOKEN, transportationMode, hazards);

            // 2. If Mapbox with hazard exclusion returns no path, fetch direct Mapbox route to destination
            if (!result || !result.path || result.path.length === 0) {
              result = await fetchMapboxDirectionsRoute(activeUserLocation, targetShelterCoords, MAPBOX_TOKEN, transportationMode, []);
              if (result && result.path && result.path.length > 0) {
                isHazardIntersected = true;
              }
            }

            // Persist clean street-snapped Mapbox route locally for immediate offline reuse
            if (!isHazardIntersected && result && result.path && result.path.length > 2) {
              try {
                const rawCache = await AsyncStorage.getItem(ROUTE_CACHE_KEY);
                const parsedCache = rawCache ? JSON.parse(rawCache) : {};
                parsedCache[shelterKey] = {
                  origin: activeUserLocation,
                  destination: targetShelterCoords,
                  mode: transportationMode,
                  path: result.path,
                  steps: result.steps || [],
                  distanceMeters: result.distanceMeters || 0,
                  savedAt: Date.now(),
                };
                const keys = Object.keys(parsedCache);
                if (keys.length > 10) {
                  keys
                    .sort((a, b) => (parsedCache[a]?.savedAt || 0) - (parsedCache[b]?.savedAt || 0))
                    .slice(0, keys.length - 10)
                    .forEach((k) => delete parsedCache[k]);
                }
                await AsyncStorage.setItem(ROUTE_CACHE_KEY, JSON.stringify(parsedCache));
              } catch (_cacheErr) {}
            }
          } else {
            // When offline, check if we have a recently cached street-snapped Mapbox route from nearby
            try {
              const rawCache = await AsyncStorage.getItem(ROUTE_CACHE_KEY);
              const parsedCache = rawCache ? JSON.parse(rawCache) : {};
              const cachedEntry = parsedCache[shelterKey];
              if (cachedEntry && Array.isArray(cachedEntry.path) && cachedEntry.path.length > 2) {
                const originDrift = getDistanceMeters(
                  activeUserLocation[1],
                  activeUserLocation[0],
                  cachedEntry.origin[1],
                  cachedEntry.origin[0]
                );
                const intersectsActiveHazard = doesCachedRouteViolateActiveHazards(
                  cachedEntry.path,
                  activeUserLocation,
                  hazards,
                  transportationMode
                );
                if (originDrift <= 400 && !intersectsActiveHazard && cachedEntry.mode === transportationMode) {
                  result = {
                    status: 'success',
                    path: [activeUserLocation, ...cachedEntry.path.slice(1)],
                    steps: cachedEntry.steps || [],
                    distanceMeters: cachedEntry.distanceMeters || 0,
                    warnings: ['Using cached road-snapped offline evacuation route'],
                  };
                }
              }
            } catch (_readCacheErr) {}
          }

          // 3. Fall back to offline A* algorithm over Zamboanga arterial road graph if offline or Mapbox API unavailable
          if (!result || !result.path || result.path.length === 0) {
            const data = preloadedGraph ? {
              nodesMap: preloadedGraph.nodesMap,
              edgesBySource: preloadedGraph.edgesBySource,
              hazards: hazards
            } : { hazards };
            result = calculateOfflineRoute(activeUserLocation, targetShelterCoords, data, transportationMode);
          }

          if (cancelled) return;

          if (result && (result.status === 'success' || (result.path && result.path.length > 0))) {
            const resolvedAt = Date.now();
            lastFailedRouteAttemptAtRef.current = 0;
            setCachedRoute(result.path);
            setRouteCalculatedAt(resolvedAt);
            setRouteAgeTick(resolvedAt);
            setRouteSteps(result.steps || []);
            setCurrentStepIndex(0);

            if (isHazardIntersected) {
              setRouteWarnings([`⚠️ WARNING: Your route to ${activeTargetShelter?.name || 'Destination'} passes near an active hazard zone. Proceed with extreme caution.`]);
            } else {
              setRouteWarnings(result.warnings || []);
            }
            setIsRouteBlocked(false);

            if (cameraRef.current && activeUserLocation && targetShelterCoords) {
              const minLng = Math.min(activeUserLocation[0], targetShelterCoords[0]);
              const maxLng = Math.max(activeUserLocation[0], targetShelterCoords[0]);
              const minLat = Math.min(activeUserLocation[1], targetShelterCoords[1]);
              const maxLat = Math.max(activeUserLocation[1], targetShelterCoords[1]);

              cameraRef.current.setCamera({
                bounds: {
                  ne: [maxLng, maxLat],
                  sw: [minLng, minLat],
                  paddingBottom: 180,
                  paddingTop: 100,
                  paddingLeft: 60,
                  paddingRight: 60,
                },
                animationDuration: 1000,
              });
            }

            Vibration.vibrate([0, 80, 100, 80]);
          } else {
            lastFailedRouteAttemptAtRef.current = Date.now();
            setCachedRoute(null);
            setRouteCalculatedAt(null);
            setRouteWarnings(['No safe route available to target facility']);
            setIsRouteBlocked(true);
            Vibration.vibrate([0, 500, 200, 500]);
          }
          setLastRoutingLocation(activeUserLocation);
        } finally {
          isRecalculatingRouteRef.current = false;
        }
      })();
    }

    return () => {
      cancelled = true;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNavigating, activeUserLocation, targetLng, targetLat, hazards, preloadedGraph, transportationMode, activeTargetShelter?.name, cachedRoute, lastRoutingLocation, isOffline, routeAgeTick, routeRefreshNonce]);

  // 30-second route freshness ticker so 5-minute stale offline routes auto-refresh & display age
  useEffect(() => {
    if (!isNavigating || !routeCalculatedAt) return undefined;
    const interval = setInterval(() => setRouteAgeTick(Date.now()), 30_000);
    return () => clearInterval(interval);
  }, [isNavigating, routeCalculatedAt]);

  const routeFreshness = useMemo(
    () => getRouteFreshnessState(routeCalculatedAt, routeAgeTick),
    [routeCalculatedAt, routeAgeTick]
  );

  const handleManualRouteRefresh = useCallback(() => {
    simulatedStalePreviewRef.current = false;
    setRouteCalculatedAt(null);
    setRouteRefreshNonce((n) => n + 1);
  }, []);

  // Defense demo helper: long-press the offline freshness pill to fast-forward route age to 5 mins
  const handleSimulateStaleRoute = useCallback(() => {
    simulatedStalePreviewRef.current = true;
    const now = Date.now();
    setRouteCalculatedAt(now - 5 * 60 * 1000 - 5000);
    setRouteAgeTick(now);
    Vibration.vibrate([0, 90, 60, 90]);
  }, []);

  const routeGeoJSON = useMemo(() => {
    return cachedRoute ? {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: cachedRoute } }]
    } : null;
  }, [cachedRoute]);

  // ─── Build hazard feature: circle → Polygon, road_corridor → LineString (with full road curvature) ───
  const buildHazardFeature = useCallback((hazard) => {
    return buildHazardGeoJSONFeature(hazard);
  }, []);

  const activeHazardsGeoJSON = useMemo(() => ({
    type: 'FeatureCollection',
    features: (visibleHazards || [])
      .filter(h => h.is_active && !h.is_fixed_flood_spot)
      .map(buildHazardFeature)
      .filter(Boolean),
  }), [visibleHazards, buildHazardFeature]);

  const susceptibleGeoJSON = useMemo(() => ({
    type: 'FeatureCollection',
    features: (visibleHazards || [])
      .filter(h => h.is_fixed_flood_spot && !h.is_active)
      .map(buildHazardFeature)
      .filter(Boolean),
  }), [visibleHazards, buildHazardFeature]);

  if (!location || (isLoadingShelters && offlineShelters.length === 0)) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>Acquiring GPS Signal...</Text>
      </View>
    );
  }

  const openExternalNavigation = () => {
    if (!activeTargetShelter) return;
    const destLat = parseFloat(activeTargetShelter.latitude);
    const destLng = parseFloat(activeTargetShelter.longitude);
    const label = encodeURIComponent(activeTargetShelter.name);
    const url = Platform.select({
      ios: `maps:0,0?q=${label}@${destLat},${destLng}`,
      android: `geo:0,0?q=${destLat},${destLng}(${label})`
    }) || `https://www.google.com/maps/search/?api=1&query=${destLat},${destLng}`;

    Linking.canOpenURL(url).then(supported => {
      if (supported) Linking.openURL(url);
      else Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${destLat},${destLng}`);
    }).catch(() => Alert.alert('Navigation Error', 'Could not open maps application.'));
  };

  const callEmergencyHotline = () => {
    const phoneUrl = 'tel:911';
    Linking.canOpenURL(phoneUrl).then(supported => {
      if (supported) Linking.openURL(phoneUrl);
      else Alert.alert('Error', 'Direct calling is not supported on this device.');
    });
  };

  return (
    <View style={styles.container}>
      {showPanicFlash && (
        <Animated.View style={[styles.panicFlash, { opacity: panicOpacityRef.current }]}>
          <Text style={styles.panicText}>⚠️ EVACUATION ORDER</Text>
          <Text style={styles.panicSubText}>Move to safety immediately</Text>
        </Animated.View>
      )}

      {isExpoGo ? (
        <View style={[styles.map, { backgroundColor: '#0f172a', alignItems: 'center', justifyContent: 'center', padding: 24 }]}>
          <AlertTriangle color="#f59e0b" size={48} style={{ marginBottom: 12 }} />
          <Text style={{ color: '#f8fafc', fontWeight: 'bold', fontSize: 16, textAlign: 'center', marginBottom: 8 }}>
            Expo Go Preview Mode
          </Text>
          <Text style={{ color: '#94a3b8', fontSize: 13, textAlign: 'center', lineHeight: 18, marginBottom: 16 }}>
            Mapbox native map rendering is not supported in standard Expo Go because Expo Go lacks native C++ map binaries.
          </Text>
          <View style={{ backgroundColor: '#1e293b', borderRadius: 8, padding: 12, width: '100%' }}>
            <Text style={{ color: '#38bdf8', fontWeight: 'bold', fontSize: 13, marginBottom: 4 }}>
              📍 Active Shelters ({shelters.length}):
            </Text>
            {shelters.slice(0, 3).map(s => (
              <Text key={s.id} style={{ color: '#cbd5e1', fontSize: 12, marginVertical: 2 }}>
                • {s.name} ({s.status || 'open'})
              </Text>
            ))}
          </View>
        </View>
      ) : (
        <Mapbox.MapView
          style={styles.map}
          styleURL={MAP_STYLE_URLS[mapStyleMode]}
          logoEnabled={false}
          attributionEnabled={false}
          scaleBarEnabled={true}
          scaleBarPosition={{ bottom: SHEET_COLLAPSED + 6, left: 16 }}
          compassEnabled={false}
          zoomEnabled={true}
          onCameraChanged={(e) => {
            const zoom = e?.properties?.zoom;
            const center = e?.properties?.center;
            if (zoom != null) {
              currentZoomRef.current = zoom;
            }
            if (cameraChangeTimerRef.current) {
              clearTimeout(cameraChangeTimerRef.current);
            }
            cameraChangeTimerRef.current = setTimeout(() => {
              if (zoom != null) {
                const roundedZoom = Math.round(zoom * 2) / 2;
                setCurrentZoom(prev => (prev !== roundedZoom ? roundedZoom : prev));
              }
              if (center && Array.isArray(center) && center.length >= 2) {
                setMapCenter(prev => {
                  if (!prev || Math.abs(prev[0] - center[0]) > 0.002 || Math.abs(prev[1] - center[1]) > 0.002) {
                    return center;
                  }
                  return prev;
                });
              }
            }, 180);
          }}
          onDidFinishLoadingMap={() => {
            if (cameraRef.current && activeUserLocation) {
              cameraRef.current.setCamera({
                centerCoordinate: activeUserLocation,
                zoomLevel: 14,
                animationDuration: 600,
              });
            }
          }}
          scrollEnabled={true}
          pitchEnabled={true}
          rotateEnabled={true}
          onPress={(feature) => {
            if (isPinningHomeMode) {
              const coords = feature?.geometry?.coordinates;
              if (coords && coords.length >= 2) {
                setHomeLocation([coords[0], coords[1]]);
                setIsPinningHomeMode(false);
                Vibration.vibrate([0, 100, 50, 100]);
                Alert.alert(
                  '📍 Home Address Pinpointed!',
                  `Home location set to [${coords[1].toFixed(4)}, ${coords[0].toFixed(4)}]. System A* evacuation routes will now start from this home address!`,
                  [{ text: 'OK' }]
                );
              }
            }
          }}
        >
        <Mapbox.Camera
          ref={cameraRef}
          centerCoordinate={activeUserLocation}
          zoomLevel={14}
          animationMode="flyTo"
          animationDuration={800}
        />

        {visibleShelters.map(shelter => {
            const sLat = parseFloat(shelter.latitude);
            const sLng = parseFloat(shelter.longitude);
            
            // --- OPTION 1A & 1B: Smart Map Rendering Rules ---
            if (shelter.type === 'secondary' || shelter.facility_type === 'evacuation_center') {
              // Rule 1: Hide secondary shelters when zoomed out (city-level overview)
              if (currentZoom < 12) return null;
            }
            // -------------------------------------------------

            let pinBg = colors.successLight;
            let pinIcon = '🏠';

            if (shelter.type === 'primary') {
              pinBg = '#2563eb'; // Bright blue for primary clusters
              pinIcon = '⭐';
            } else if (shelter.facility_type === 'safe_zone') { pinBg = '#16a34a'; pinIcon = '🛡️'; }
            else if (shelter.facility_type === 'assembly_point') { pinBg = '#f97316'; pinIcon = '🚩'; }
            else if (shelter.facility_type === 'police_station' || shelter.facility_type === 'military_base') { pinBg = '#1d4ed8'; pinIcon = '👮'; }
            else if (shelter.facility_type === 'hospital') { pinBg = '#dc2626'; pinIcon = '🏥'; }
            else if (shelter.facility_type === 'fire_station') { pinBg = '#ea580c'; pinIcon = '🚒'; }

            if (shelter.status === 'closed') {
              pinBg = '#64748b'; // Gray out closed shelters (like secondary courts)
              pinIcon = '🔒';
            } else if (shelter.status === 'full') {
              pinBg = '#e11d48'; // Rose-600 danger for full shelter
              pinIcon = '⛔';
            }

            return (
              <Mapbox.PointAnnotation
                key={`s-${shelter.id}`}
                id={`s-${shelter.id}`}
                coordinate={[sLng, sLat]}
                onSelected={() => {
                  setSelectedShelter(shelter);
                  setSelectedFacilityDetails(shelter);
                  triggerCasualHaptic(40);
                }}
              >
                <View 
                  style={{
                    backgroundColor: pinBg,
                    padding: 6,
                    borderRadius: 16,
                    borderWidth: 2,
                    borderColor: '#ffffff',
                    elevation: 5,
                  }}
                >
                  <Text style={{ fontSize: 13 }}>{pinIcon}</Text>
                </View>
              </Mapbox.PointAnnotation>
            );
          })}

        {/* USGS Earthquake Epicenter Markers */}
        {recentQuakes && recentQuakes.slice(0, 5).map((quake) => {
          const qLng = parseFloat(quake.coordinates?.longitude);
          const qLat = parseFloat(quake.coordinates?.latitude);
          if (isNaN(qLng) || isNaN(qLat)) return null;
          const isHigh = quake.magnitude >= 5.0;
          return (
            <Mapbox.PointAnnotation
              key={`quake-${quake.id}`}
              id={`quake-${quake.id}`}
              coordinate={[qLng, qLat]}
              onSelected={() => {
                triggerCasualHaptic(40);
                Alert.alert(
                  `Seismic Event: M ${quake.magnitude}`,
                  `${quake.place}\n\n• Depth: ${quake.coordinates?.depth_km} km\n• Distance: ${quake.distance_from_zamboanga_km} km from Zamboanga City\n• Time: ${new Date(quake.time).toLocaleTimeString()}`
                );
              }}
            >
              <View style={{ alignItems: 'center', justifyContent: 'center' }}>
                <View style={{
                  backgroundColor: isHigh ? '#ef4444' : '#f59e0b',
                  paddingHorizontal: 6,
                  paddingVertical: 3,
                  borderRadius: 12,
                  borderWidth: 2,
                  borderColor: '#ffffff',
                  alignItems: 'center',
                  justifyContent: 'center',
                  elevation: 6,
                  shadowColor: '#000000',
                  shadowOffset: { width: 0, height: 2 },
                  shadowOpacity: 0.35,
                  shadowRadius: 4,
                }}>
                  <Text style={{ color: '#ffffff', fontSize: 10, fontWeight: '900' }}>
                    {quake.magnitude ? `M${Number(quake.magnitude).toFixed(1)}` : 'EQ'}
                  </Text>
                </View>
              </View>
            </Mapbox.PointAnnotation>
          );
        })}

        {/* Active Emergency Hazards: Circle fill for radius hazards, Road corridor line for road_corridor type */}
        <Mapbox.ShapeSource id="hazardsSource" shape={activeHazardsGeoJSON}>
          {/* ── Circle / Radius hazards: filled polygon ── */}
          <Mapbox.FillLayer
            id="hazardsCircleFill"
            filter={['==', ['geometry-type'], 'Polygon']}
            style={{
              fillColor: [
                'coalesce',
                ['get', 'hazard_fill_color'],
                [
                  'match', ['get', 'hazard_type'],
                  'flood', 'rgba(2, 132, 199, 0.28)',
                  'water', 'rgba(2, 132, 199, 0.28)',
                  'tsunami', 'rgba(2, 132, 199, 0.28)',
                  'fire', 'rgba(220, 38, 38, 0.28)',
                  'wildfire', 'rgba(220, 38, 38, 0.28)',
                  'explosion', 'rgba(220, 38, 38, 0.28)',
                  'landslide', 'rgba(139, 69, 19, 0.28)',
                  'mudslide', 'rgba(139, 69, 19, 0.28)',
                  'rockfall', 'rgba(139, 69, 19, 0.28)',
                  'earthquake', 'rgba(147, 51, 234, 0.28)',
                  'rgba(2, 132, 199, 0.28)',
                ],
              ],
              fillOutlineColor: [
                'coalesce',
                ['get', 'hazard_color'],
                [
                  'match', ['get', 'hazard_type'],
                  'flood', '#0284c7',
                  'water', '#0284c7',
                  'tsunami', '#0284c7',
                  'fire', '#dc2626',
                  'wildfire', '#dc2626',
                  'explosion', '#dc2626',
                  'landslide', '#8B4513',
                  'mudslide', '#8B4513',
                  'rockfall', '#8B4513',
                  'earthquake', '#9333ea',
                  '#0284c7',
                ],
              ],
            }}
          />
          {/* ── Circle outline stroke (dashed border ring) ── */}
          <Mapbox.LineLayer
            id="hazardsCircleOutline"
            filter={['==', ['geometry-type'], 'Polygon']}
            style={{
              lineColor: [
                'coalesce',
                ['get', 'hazard_color'],
                [
                  'match', ['get', 'hazard_type'],
                  'flood', '#0284c7',
                  'water', '#0284c7',
                  'tsunami', '#0284c7',
                  'fire', '#dc2626',
                  'wildfire', '#dc2626',
                  'explosion', '#dc2626',
                  'landslide', '#8B4513',
                  'mudslide', '#8B4513',
                  'rockfall', '#8B4513',
                  'earthquake', '#9333ea',
                  '#0284c7',
                ],
              ],
              lineWidth: isHighContrast ? 3 : 2,
              lineDasharray: [4, 2],
            }}
          />
          {/* ── Road corridor: outer black casing ── */}
          <Mapbox.LineLayer
            id="hazardsLineCasing"
            filter={['==', ['geometry-type'], 'LineString']}
            style={{
              lineColor: '#000000',
              lineWidth: isHighContrast ? 11 : 9,
              lineCap: 'round',
              lineJoin: 'round',
            }}
          />
          {/* ── Road corridor: coloured core ── */}
          <Mapbox.LineLayer
            id="hazardsLineCore"
            filter={['==', ['geometry-type'], 'LineString']}
            style={{
              lineColor: [
                'coalesce',
                ['get', 'hazard_color'],
                [
                  'match', ['get', 'hazard_type'],
                  'flood', '#0284c7',
                  'water', '#0284c7',
                  'tsunami', '#0284c7',
                  'fire', '#dc2626',
                  'wildfire', '#dc2626',
                  'explosion', '#dc2626',
                  'landslide', '#8B4513',
                  'mudslide', '#8B4513',
                  'rockfall', '#8B4513',
                  'earthquake', '#9333ea',
                  '#0284c7',
                ],
              ],
              lineWidth: isHighContrast ? 7 : 5,
              lineCap: 'round',
              lineJoin: 'round',
            }}
          />
          {/* ── Label (both geometry types) ── */}
          <Mapbox.SymbolLayer
            id="hazardLabels"
            style={{
              textField: ['get', 'hazard_type'],
              textSize: 10,
              textColor: '#ffffff',
              textHaloColor: '#000000',
              textHaloWidth: 1.5,
              textTranslate: [0, -14],
              textFont: ['DIN Pro Bold', 'Arial Unicode MS Bold'],
              textTransform: 'uppercase',
            }}
          />
        </Mapbox.ShapeSource>

        {/* Flood Susceptibility Zones: circle fill for radius spots, dashed line for road corridors */}
        <Mapbox.ShapeSource id="susceptibleSource" shape={susceptibleGeoJSON}>
          {/* Circle fill */}
          <Mapbox.FillLayer
            id="susceptibleCircleFill"
            filter={['==', ['geometry-type'], 'Polygon']}
            style={{
              fillColor: 'rgba(56,189,248,0.15)',
              fillOutlineColor: '#38bdf8',
            }}
          />
          {/* Road corridor dashed line */}
          <Mapbox.LineLayer
            id="susceptibleOutlineLayer"
            filter={['==', ['geometry-type'], 'LineString']}
            style={{
              lineColor: '#38bdf8',
              lineWidth: 4,
              lineDasharray: [4, 4],
              lineCap: 'round',
              lineJoin: 'round',
            }}
          />
        </Mapbox.ShapeSource>

        {/* Route line */}
        {routeGeoJSON && (
          <Mapbox.ShapeSource id="routeSource" shape={routeGeoJSON}>
            {/* Route line casing / outline for high-contrast separation */}
            <Mapbox.LineLayer
              id="routeCasing"
              style={{
                lineColor: isHighContrast ? '#000000' : '#0f172a',
                lineWidth: isHighContrast ? 12 : 9,
                lineCap: 'round',
                lineJoin: 'round',
              }}
            />
            {/* Route line core */}
            <Mapbox.LineLayer
              id="routeLayer"
              style={{
                lineColor: isHighContrast ? '#FFFF00' : colors.routeLine,
                lineWidth: isHighContrast ? 8 : 5,
                lineCap: 'round',
                lineJoin: 'round',
              }}
            />
          </Mapbox.ShapeSource>
        )}

        {/* ─── TOP HIERARCHY: Resident Location Marker (Google Maps Style 3D Navigation Puck) ─── */}
        {activeUserLocation && (
          <Mapbox.PointAnnotation
            key="user-location-avatar"
            id="user-location-avatar"
            coordinate={activeUserLocation}
            onSelected={() => {
              triggerCasualHaptic(50);
              setActivePinDetails('user');
            }}
          >
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => {
                triggerCasualHaptic(50);
                setActivePinDetails('user');
              }}
              style={{ alignItems: 'center', justifyContent: 'center' }}
            >
              {/* YOU Pill Badge (ABOVE Puck) */}
              <View style={{
                backgroundColor: '#0f172a',
                paddingHorizontal: 8,
                paddingVertical: 2.5,
                borderRadius: 10,
                marginBottom: 3,
                borderWidth: 1.5,
                borderColor: '#38bdf8',
                elevation: 10,
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 4 },
                shadowOpacity: 0.4,
                shadowRadius: 4,
              }}>
                <Text style={{ color: '#ffffff', fontSize: 10, fontWeight: '900', letterSpacing: 0.5 }}>YOU</Text>
              </View>

              {/* Google Navigation 3D Chevron Puck */}
              <NavigationPuck
                heading={deviceHeading || 0}
                theme="resident"
                size={44}
                showBeam={isActiveTurnByTurn || isNavigating}
                isNavigating={isActiveTurnByTurn || isNavigating}
              />
            </TouchableOpacity>
          </Mapbox.PointAnnotation>
        )}

        {/* Pinpointed Home Address Marker */}
        {homeLocation && (
          <Mapbox.PointAnnotation
            key="home-location-pin"
            id="home-location-pin"
            coordinate={homeLocation}
            onSelected={() => {
              triggerCasualHaptic(50);
              setActivePinDetails('home');
            }}
          >
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => {
                triggerCasualHaptic(50);
                setActivePinDetails('home');
              }}
              style={{ alignItems: 'center', justifyContent: 'center' }}
            >
              {/* HOME Pill Badge (ABOVE house icon) */}
              <View style={{
                backgroundColor: '#0f172a',
                paddingHorizontal: 7,
                paddingVertical: 2,
                borderRadius: 8,
                marginBottom: 3,
                borderWidth: 1.5,
                borderColor: '#38bdf8',
                elevation: 8,
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 2 },
                shadowOpacity: 0.4,
                shadowRadius: 3,
              }}>
                <Text style={{ color: '#38bdf8', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.5 }}>HOME</Text>
              </View>

              {/* House Icon Circle */}
              <View style={{
                backgroundColor: '#0284c7',
                width: 38,
                height: 38,
                borderRadius: 19,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 2.5,
                borderColor: '#ffffff',
                elevation: 10,
                shadowColor: '#0284c7',
                shadowOffset: { width: 0, height: 4 },
                shadowOpacity: 0.6,
                shadowRadius: 8,
              }}>
                <Home size={19} color="#ffffff" strokeWidth={2.5} />
              </View>
            </TouchableOpacity>
          </Mapbox.PointAnnotation>
        )}

        {/* Live Responding Rescue Unit Vehicle Marker */}
        {activeSos?.rescue_unit && activeSos.rescue_unit.current_latitude && activeSos.rescue_unit.current_longitude && (
          <Mapbox.PointAnnotation
            key="active-rescue-unit-pin"
            id="active-rescue-unit-pin"
            coordinate={[
              activeSos.rescue_unit.current_longitude,
              activeSos.rescue_unit.current_latitude,
            ]}
          >
            <View style={{ alignItems: 'center', justifyContent: 'center' }}>
              <View style={{
                backgroundColor: '#dc2626',
                paddingHorizontal: 8,
                paddingVertical: 3,
                borderRadius: 10,
                marginBottom: 2,
                borderWidth: 1.5,
                borderColor: '#ffffff',
                elevation: 8,
              }}>
                <Text style={{ color: '#ffffff', fontSize: 9.5, fontWeight: '900' }}>
                  {activeSos.rescue_unit.call_sign}
                </Text>
              </View>
              <View style={{
                width: 40,
                height: 40,
                borderRadius: 20,
                backgroundColor: '#dc2626',
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 2.5,
                borderColor: '#ffffff',
                elevation: 10,
                shadowColor: '#dc2626',
                shadowOffset: { width: 0, height: 4 },
                shadowOpacity: 0.6,
                shadowRadius: 8,
              }}>
                <Text style={{ fontSize: 18 }}>
                  {activeSos.rescue_unit.unit_type === 'water_rescue' ? '🚤' : activeSos.rescue_unit.unit_type === 'medical_ambulance' ? '🚑' : '🚛'}
                </Text>
              </View>
            </View>
          </Mapbox.PointAnnotation>
        )}
      </Mapbox.MapView>
      )}

      {/* ─── Top Floating Pinpoint Home Location Banner ─── */}
      {isPinningHomeMode && (
        <View style={{
          position: 'absolute',
          top: 60,
          left: 16,
          right: 16,
          backgroundColor: '#0284c7',
          borderRadius: 20,
          padding: 16,
          borderWidth: 2,
          borderColor: '#38bdf8',
          zIndex: 100,
          alignItems: 'center',
          shadowColor: '#0284c7',
          shadowOffset: { width: 0, height: 8 },
          shadowOpacity: 0.6,
          shadowRadius: 12,
          elevation: 12,
        }}>
          <Text style={{ color: '#ffffff', fontWeight: '900', fontSize: 13.5, textAlign: 'center', letterSpacing: 0.5 }}>
            📍 TAP ANYWHERE ON THE MAP TO PINPOINT YOUR HOME ADDRESS
          </Text>
          <Text style={{ color: '#e0f2fe', fontSize: 11.5, textAlign: 'center', marginTop: 4, fontWeight: '600' }}>
            Tap your house, building, or street in Zamboanga City to set your evacuation starting point.
          </Text>
          <TouchableOpacity
            onPress={() => setIsPinningHomeMode(false)}
            style={{ marginTop: 10, backgroundColor: 'rgba(15, 23, 42, 0.7)', paddingHorizontal: 16, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.2)' }}
          >
            <Text style={{ color: '#ffffff', fontSize: 11, fontWeight: 'bold' }}>Cancel Pinning</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* ─── GOOGLE MAPS STYLE TURN-BY-TURN TOP NAVIGATION BANNER ─── */}
      <NavigationTurnBanner
        isActiveTurnByTurn={isActiveTurnByTurn}
        setIsActiveTurnByTurn={setIsActiveTurnByTurn}
        setIsNavigating={setIsNavigating}
        setCachedRoute={setCachedRoute}
        setSelectedShelter={setSelectedShelter}
        triggerCasualHaptic={triggerCasualHaptic}
        insets={insets}
        routeSteps={routeSteps}
        currentStepIndex={currentStepIndex}
        activeTargetShelter={activeTargetShelter}
        distanceKm={distanceKm}
        distanceMeters={distanceMeters}
        transportationMode={transportationMode}
        getETAMinutes={getETAMinutes}
        cameraRef={cameraRef}
        activeUserLocation={activeUserLocation}
        cachedRoute={cachedRoute}
        targetShelterCoords={targetShelterCoords}
        getBearing={getBearing}
        isNavigating={isNavigating}
        isOffline={isOffline}
        sheetHeightRef={sheetHeightRef}
        handleStartActiveNavigation={handleStartActiveNavigation}
      />

      {/* ─── CRITICAL THREAT & PROXIMITY ALERT BANNER ─── */}
      <ActiveThreatBanner
        insets={insets}
        isRouteBlocked={isRouteBlocked}
        styles={styles}
        colors={colors}
        callEmergencyHotline={callEmergencyHotline}
        showAlertBanner={showAlertBanner}
        activeSiegeThreat={activeSiegeThreat}
        isShelterNearbyForSiege={isShelterNearbyForSiege}
        distanceKm={distanceKm}
        distanceMeters={distanceMeters}
        nearestShelter={nearestShelter}
        handleOneClickEvacuate={handleOneClickEvacuate}
        activeTargetShelter={activeTargetShelter}
        setDismissedAlertKey={setDismissedAlertKey}
        activeAlertKey={activeAlertKey}
        activeDisasterNearUser={activeDisasterNearUser}
        residentHazardAlert={residentHazardAlert}
        onOpenSOS={() => setShowSOSModal(true)}
        geofencePrompt={geofencePrompt}
        setGeofencePrompt={setGeofencePrompt}
        dismissedSheltersRef={dismissedSheltersRef}
        isGeofenceCheckingIn={isGeofenceCheckingIn}
        handleConfirmGeofenceCheckIn={handleConfirmGeofenceCheckIn}
      />

      {/* ─── TOP BRANDING & LIVE STATUS OVERLAY ─── */}
      <EvacMapHeaderBar
        insets={insets}
        showSituationBrief={showSituationBrief}
        setShowSituationBrief={setShowSituationBrief}
        setIsDisasterFilterExpanded={setIsDisasterFilterExpanded}
        isDisasterFilterExpanded={isDisasterFilterExpanded}
        setIsFilterExpanded={setIsFilterExpanded}
        isFilterExpanded={isFilterExpanded}
        isStyleMenuOpen={isStyleMenuOpen}
        setIsStyleMenuOpen={setIsStyleMenuOpen}
        triggerCasualHaptic={triggerCasualHaptic}
        isHighContrast={isHighContrast}
        isDarkMode={isDarkMode}
        colors={colors}
        hazards={hazards}
        shelters={shelters}
        selectedDisasterFilter={selectedDisasterFilter}
        setSelectedDisasterFilter={setSelectedDisasterFilter}
        selectedCategoryFilter={selectedCategoryFilter}
        setSelectedCategoryFilter={setSelectedCategoryFilter}
        isOffline={isOffline}
        cacheSyncStatus={cacheSyncStatus}
        onOpen911Modal={() => setShow911Modal(true)}
      />

      {/* ─── ROUTE FRESHNESS INDICATOR / 5-MINUTE STALE ALERT BANNER ─── */}
      {isNavigating && routeFreshness.status !== 'none' && (
        routeFreshness.isStale || routeFreshness.status === 'aging' ? (
          <View
            style={{
              position: 'absolute',
              top: (isActiveTurnByTurn ? Math.max(insets.top + 158, 198) : Math.max(insets.top + 54, 98)) + (isOffline ? 38 : 0) + (!isActiveTurnByTurn && selectedDisasterFilter !== 'all' ? 42 : 0),
              left: 16,
              right: 16,
              zIndex: 95,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              backgroundColor: routeFreshness.isStale ? '#F59E0B' : 'rgba(15, 23, 42, 0.94)',
              borderRadius: 14,
              paddingHorizontal: 14,
              paddingVertical: 8,
              minHeight: 56,
              borderWidth: 1,
              borderColor: routeFreshness.isStale ? '#D97706' : 'rgba(56, 189, 248, 0.35)',
              shadowColor: '#000',
              shadowOpacity: 0.25,
              shadowRadius: 6,
              elevation: 8,
            }}
          >
            <Text
              style={{
                flex: 1,
                color: routeFreshness.isStale ? '#0F172A' : '#F8FAFC',
                fontSize: 12.5,
                fontWeight: '800',
                marginRight: 10,
              }}
            >
              {routeFreshness.label}
            </Text>
            <TouchableOpacity
              onPress={handleManualRouteRefresh}
              accessibilityLabel="Refresh offline evacuation route"
              style={{
                backgroundColor: routeFreshness.isStale ? '#0F172A' : '#0284C7',
                paddingHorizontal: 14,
                paddingVertical: 10,
                borderRadius: 10,
                minHeight: 56,
                minWidth: 84,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '800' }}>Refresh</Text>
            </TouchableOpacity>
          </View>
        ) : (isOffline && !isActiveTurnByTurn) ? (
          <View
            style={{
              position: 'absolute',
              top: Math.max(insets.top + 54, 98) + 38 + (selectedDisasterFilter !== 'all' ? 42 : 0),
              left: 14,
              zIndex: 45,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              backgroundColor: 'rgba(15, 23, 42, 0.90)',
              borderRadius: 999,
              paddingLeft: 12,
              paddingRight: 6,
              paddingVertical: 5,
              borderWidth: 1,
              borderColor: 'rgba(56, 189, 248, 0.35)',
              elevation: 5,
            }}
          >
            <TouchableOpacity
              onLongPress={handleSimulateStaleRoute}
              delayLongPress={600}
              activeOpacity={0.8}
              accessibilityLabel="Offline route freshness status. Long press to test 5-minute stale alert."
            >
              <Text style={{ color: '#E2E8F0', fontSize: 11, fontWeight: '700' }}>
                {routeFreshness.label}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleManualRouteRefresh}
              accessibilityLabel="Refresh offline evacuation route"
              style={{
                backgroundColor: '#0284C7',
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 999,
              }}
            >
              <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '800' }}>Refresh</Text>
            </TouchableOpacity>
          </View>
        ) : null
      )}
      <EvacMapControlButtons
        styles={styles}
        sheetHeightRef={sheetHeightRef}
        isStyleMenuOpen={isStyleMenuOpen}
        setIsStyleMenuOpen={setIsStyleMenuOpen}
        setIsDisasterFilterExpanded={setIsDisasterFilterExpanded}
        setIsFilterExpanded={setIsFilterExpanded}
        setShowSituationBrief={setShowSituationBrief}
        triggerCasualHaptic={triggerCasualHaptic}
        isHighContrast={isHighContrast}
        setIsHighContrast={setIsHighContrast}
        isDarkMode={isDarkMode}
        colors={colors}
        mapStyleMode={mapStyleMode}
        setMapStyleMode={setMapStyleMode}
        currentZoomRef={currentZoomRef}
        cameraRef={cameraRef}
        activeUserLocation={activeUserLocation}
        deviceHeading={deviceHeading}
        targetShelterCoords={targetShelterCoords}
        getBearing={getBearing}
      />

      {/* ─── BOTTOM INTERACTIVE SLIDING SHEET ─── */}
      <ShelterBottomSheet
        styles={styles}
        sheetHeightRef={sheetHeightRef}
        isHighContrast={isHighContrast}
        panResponder={panResponder}
        isSheetExpanded={isSheetExpanded}
        setIsSheetExpanded={setIsSheetExpanded}
        triggerCasualHaptic={triggerCasualHaptic}
        nearestShelter={nearestShelter}
        colors={colors}
        isDarkMode={isDarkMode}
        distanceMeters={distanceMeters}
        shelters={shelters}
        activeSubTab={activeSubTab}
        setActiveSubTab={setActiveSubTab}
        transportationMode={transportationMode}
        setTransportationMode={setTransportationMode}
        getETAMinutes={getETAMinutes}
        routeWarnings={routeWarnings}
        isNavigating={isNavigating}
        setIsNavigating={setIsNavigating}
        handleOneClickEvacuate={handleOneClickEvacuate}
        openExternalNavigation={openExternalNavigation}
        bottomDockClearance={bottomDockClearance}
      />

      {/* ─── FACILITY DETAILS & EMERGENCY BRIEFING MODALS ─── */}
      <FacilityDetailsModal
        selectedFacilityDetails={selectedFacilityDetails}
        setSelectedFacilityDetails={setSelectedFacilityDetails}
        sheetHeightRef={sheetHeightRef}
        triggerCasualHaptic={triggerCasualHaptic}
        isDarkMode={isDarkMode}
        colors={colors}
        handleOneClickEvacuate={handleOneClickEvacuate}
        shelters={shelters}
        setGeofencePrompt={setGeofencePrompt}
        showSituationBrief={showSituationBrief}
        setShowSituationBrief={setShowSituationBrief}
        hazards={hazards}
      />

      {/* ─── CUSTOM STYLED ARMED THREAT: SHELTER IN PLACE MODAL ─── */}
      <ShelterInPlaceModal
        visible={isSiegeModalVisible}
        onClose={() => setIsSiegeModalVisible(false)}
        activeSiegeThreat={activeSiegeThreat}
        onOverrideNavigate={() => {
          setIsSiegeModalVisible(false);
          if (pendingNavShelter) {
            setSelectedShelter(pendingNavShelter);
            setIsNavigating(true);
          }
        }}
      />

      {/* ─── Destination Near Siege/Disaster Warning Modal ─── */}
      <DestinationProximityModal
        visible={showDestinationProximityModal}
        onClose={() => setShowDestinationProximityModal(false)}
        targetFacility={proximityTargetFacility}
        hazardInfo={nearSiegeHazardInfo}
        isInsideActiveHazard={
          residentHazardAlert.tier === 'inside_impassable' ||
          residentHazardAlert.tier === 'inside_caution'
        }
        onProceedAnyway={() => {
          if (proximityTargetFacility) {
            proceedWithNavigation(proximityTargetFacility);
          }
        }}
      />

      {/* ─── Earthquake Warning Broadcast & Epicenter Modal ─── */}
      <EarthquakeWarningModal
        visible={Boolean(activeEarthquakeEvent && !hasDismissedEarthquakeModal)}
        onDismiss={() => {
          if (activeEarthquakeEvent?.id) {
            const newIds = Array.from(new Set([...dismissedEarthquakeIds, String(activeEarthquakeEvent.id)]));
            setDismissedEarthquakeIds(newIds);
            AsyncStorage.setItem('evac_dismissed_earthquake_ids', JSON.stringify(newIds)).catch(() => {});
          }
        }}
        activeEarthquakeHazard={activeEarthquakeEvent}
        activeUserLocation={activeUserLocation}
        userBarangay={user?.family_profile?.barangay || user?.barangay}
      />

      {/* ─── PIN LOCATION DETAILS MODAL (YOU & HOME) ─── */}
      <PinLocationDetailsModal
        activePinDetails={activePinDetails}
        onClose={() => setActivePinDetails(null)}
        activeUserLocation={activeUserLocation}
        homeLocation={homeLocation}
        homeDistanceKm={homeDistanceKm}
        user={user}
        transportationMode={transportationMode}
        onRecenterOnMe={() => {
          if (cameraRef.current && activeUserLocation) {
            cameraRef.current.setCamera({
              centerCoordinate: activeUserLocation,
              zoomLevel: 16,
              animationDuration: 700,
            });
          }
        }}
        onNavigateToQR={() => {
          navigation.navigate('Profile');
        }}
        onRepinHomeAddress={() => {
          setIsPinningHomeMode(true);
        }}
        onCenterOnHome={() => {
          if (cameraRef.current && homeLocation) {
            cameraRef.current.setCamera({
              centerCoordinate: homeLocation,
              zoomLevel: 16,
              animationDuration: 700,
            });
          }
        }}
      />

      {/* Ordering-System Style Emergency SOS Modal */}
      <EmergencySOSModal
        visible={showSOSModal}
        onClose={() => setShowSOSModal(false)}
        initialCoords={activeUserLocation ? { latitude: activeUserLocation[1], longitude: activeUserLocation[0] } : null}
      />

      {/* Live Rescue Dispatch HUD */}
      <ResidentRescueHud
        onOpen911Modal={() => setShow911Modal(true)}
      />

      {/* 1-Tap Emergency Hotlines Modal */}
      <QuickEmergency911Modal
        visible={show911Modal}
        onClose={() => setShow911Modal(false)}
      />
    </View>
  );
}
