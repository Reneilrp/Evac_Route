import { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  FlatList,
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  RefreshControl,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Location from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import { Camera, MapPin, AlertTriangle, X, Plus, Eye, Clock, CheckCircle2, XCircle, ShieldAlert, LifeBuoy, Archive, ArchiveRestore } from 'lucide-react-native';
import api from '../../services/api';
import ChipSelector from '../../components/common/ChipSelector';
import PrimaryButton from '../../components/common/PrimaryButton';
import ConfirmationModal from '../../components/common/ConfirmationModal';
import CreateIncidentModal from '../../components/incident/modals/CreateIncidentModal';
import IncidentReportCard from '../../components/incident/IncidentReportCard';
import EmergencySOSModal from '../../components/disaster/EmergencySOSModal';
import { useActiveSos } from '../../context/ActiveSosContext';
import ResidentRescueHud from '../../components/rescue/ResidentRescueHud';
import QuickEmergency911Modal, { Quick911FloatingPill } from '../../components/common/QuickEmergency911Modal';
import { useTheme, useThemedStyles } from '../../context/ThemeContext';
import { getStyles } from '../../styles/ReportIncident.styles';
import { clampToZamboanga, ZAMBOANGA_WMSU, getNearestBarangay } from '../../utils/zamboangaGeo';

const HAZARD_TYPES = [
  { value: 'flood', label: '🌊 Flood' },
  { value: 'landslide', label: '⛰️ Landslide' },
  { value: 'building_fire', label: '🔥 Building Fire' },
  { value: 'road_block', label: '🚧 Road Obstruction' },
];

const SEVERITY_LEVELS = [
  { value: 'low', label: '🟢 Low Priority' },
  { value: 'medium', label: '🟡 Medium Priority' },
  { value: 'high', label: '🔴 High / Critical' },
];

const CONTEXTUAL_SEVERITY = {
  building_fire: [
    { level: 'low', title: '1st Alarm (Low)', desc: 'Early stage / localized room fire. Contained to single room or small area, 2-3 fire engines sufficient.' },
    { level: 'medium', title: '2nd Alarm (Medium)', desc: 'Spreading / multi-room fire. Commercial or multi-family structure threatened, backup units requested.' },
    { level: 'high', title: '3rd Alarm / Task Force (High)', desc: 'Conflagration / General alarm. Multiple structures engulfed, mass evacuation and citywide firefighting needed.' },
  ],
  flood: [
    { level: 'low', title: 'Low (Ankle / Gutter Deep)', desc: 'Water ~0.1m - 0.2m. Passable to all vehicles, gutters and curbs overflowing.' },
    { level: 'medium', title: 'Medium (Knee to Waist Deep)', desc: 'Water ~0.5m - 1.0m. Light vehicles impassable, ground floors starting to inundate.' },
    { level: 'high', title: 'High (Chest Deep / Submerged Roofs)', desc: 'Water >1.5m. Completely impassable, trapped residents, rooftop evacuation needed.' },
  ],
  landslide: [
    { level: 'low', title: 'Low (Minor Slope Erosion)', desc: 'Soil slumping on roadside ditch or shoulder. Roadway remains passable with caution.' },
    { level: 'medium', title: 'Medium (Partial Road Blockage)', desc: 'Boulders and mud blocking one lane. Secondary slips imminent; clearance crew required.' },
    { level: 'high', title: 'High (Massive Slope Collapse / Impassable)', desc: 'Complete hillside collapse covering both lanes or structures. Evacuation route severed.' },
  ],
  road_block: [
    { level: 'low', title: 'Low (Minor Debris / Passable)', desc: 'Fallen branches or loose debris; vehicles can pass with caution.' },
    { level: 'medium', title: 'Medium (Partial Obstruction)', desc: 'Downed pole or heavy rubble blocking one lane; detour needed for trucks.' },
    { level: 'high', title: 'High (Complete Roadblock)', desc: 'Road completely impassable to all traffic; emergency clearance required.' },
  ],
  default: [
    { level: 'low', title: 'Low Priority', desc: 'Minor hazard, manageable locally, no immediate risk to life.' },
    { level: 'medium', title: 'Medium Priority', desc: 'Significant hazard affecting travel or property; requires response.' },
    { level: 'high', title: 'High / Critical Priority', desc: 'Severe emergency threatening life safety or completely cutting off access.' },
  ],
};

export default function ReportIncident({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const { colors, isDarkMode } = useTheme();
  const styles = useThemedStyles(getStyles);
  const queryClient = useQueryClient();
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [show911Modal, setShow911Modal] = useState(false);
  const [historyTab, setHistoryTab] = useState('active'); // 'active' | 'archived'
  const { refetchActiveSos } = useActiveSos();

  const SEVERITY_COLORS = {
    low: colors.successLight,
    medium: colors.warning,
    high: colors.danger,
  };

  const HAZARD_HINTS = {
    flood: '🌊 Flood: Note whether water is ankle, knee, or waist-deep, and if light vehicles can pass.',
    landslide: '⛰️ Landslide: Note whether soil or debris blocks the entire lane or access road.',
    building_fire: '🔥 Fire: Note if structural, commercial, or residential, and if spread is imminent.',
    road_block: '🚧 Road Obstruction: Note fallen poles, downed power lines, or debris blocking access.',
  };

  const PHOTO_ROLE_LABELS = [
    '1. Overview',
    '2. Close-up Depth',
    '3. Landmark / Sign',
    '4. Road Blockage',
  ];

  // --- Form State ---
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [hazardType, setHazardType] = useState('flood');
  const [severityLevel, setSeverityLevel] = useState('medium');
  const [geometryType, setGeometryType] = useState('circle'); // 'circle' | 'road_corridor'
  const [radiusMeters, setRadiusMeters] = useState(50); // 25 | 50 | 100 | 200
  const [isRecurringDrainage, setIsRecurringDrainage] = useState(false);
  const [photos, setPhotos] = useState([]); // array of { uri, type, fileName }, max 4
  const [coords, setCoords] = useState(null); // { latitude, longitude }
  const [streetAddress, setStreetAddress] = useState('');
  const [barangayName, setBarangayName] = useState('');
  const [locating, setLocating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showSOSModal, setShowSOSModal] = useState(false);
  const isSubmittingRef = useRef(false);

  // --- Reverse geocode coordinates to human-readable street/barangay ---
  const reverseGeocodeCoords = useCallback(async (latitude, longitude) => {
    try {
      const nearest = getNearestBarangay(longitude, latitude);
      const results = await Location.reverseGeocodeAsync({ latitude, longitude });
      if (results && results.length > 0) {
        const item = results[0];
        const street = item.street || item.name || '';
        const district = item.district || item.subregion || nearest;
        if (street) setStreetAddress(street);
        setBarangayName(district || nearest);
      } else {
        setBarangayName(nearest);
      }
    } catch (_e) {
      setBarangayName(getNearestBarangay(longitude, latitude));
    }
  }, []);

  // Auto-open modal if navigated with params (e.g. from EvacMapScreen)
  useEffect(() => {
    if (route?.params?.openSOS) {
      setTimeout(() => setShowSOSModal(true), 0);
    }
    if (route?.params?.openCreate) {
      const timer = setTimeout(() => {
        if (route?.params?.initialCoords) {
          const rawLng = route.params.initialCoords.longitude ?? route.params.initialCoords.lng ?? (Array.isArray(route.params.initialCoords) ? route.params.initialCoords[0] : undefined);
          const rawLat = route.params.initialCoords.latitude ?? route.params.initialCoords.lat ?? (Array.isArray(route.params.initialCoords) ? route.params.initialCoords[1] : undefined);
          const clamped = clampToZamboanga(
            [Number(rawLng ?? ZAMBOANGA_WMSU[0]), Number(rawLat ?? ZAMBOANGA_WMSU[1])],
            ZAMBOANGA_WMSU
          );
          const initCoords = {
            latitude: clamped[1],
            longitude: clamped[0],
          };
          setCoords(initCoords);
          reverseGeocodeCoords(initCoords.latitude, initCoords.longitude);
        }
        setShowCreateModal(true);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [route?.params, reverseGeocodeCoords]);

  // --- Styled Confirmation Modal State ---
  const [confirmModal, setConfirmModal] = useState({
    visible: false,
    title: '',
    message: '',
    detail: null,
    confirmText: 'Confirm',
    cancelText: 'Cancel',
    variant: 'warning',
    icon: null,
    loading: false,
    onConfirm: null,
    onCancel: null,
  });

  const closeConfirmModal = () => {
    setConfirmModal(prev => ({ ...prev, visible: false, loading: false }));
  };

  // --- Fetch resident's report history ---
  const { data, isLoading, isRefetching, refetch } = useQuery({
    queryKey: ['my-incidents'],
    queryFn: () => api.get('/user/incidents').then(r => r.data.data),
  });

  const incidents = data ?? [];
  const activeIncidents = incidents.filter(i => !i.is_archived);
  const archivedIncidents = incidents.filter(i => i.is_archived);
  const displayedIncidents = historyTab === 'active' ? activeIncidents : archivedIncidents;

  const handleArchive = (incident) => {
    setConfirmModal({
      visible: true,
      title: 'Archive Incident Report',
      message: 'Move this report to your archive history? You can review or restore it at any time from the Archived tab.',
      detail: incident.name,
      confirmText: 'Archive Report',
      cancelText: 'Cancel',
      variant: 'warning',
      icon: Archive,
      loading: false,
      onConfirm: async () => {
        setConfirmModal(prev => ({ ...prev, loading: true }));
        try {
          await api.patch(`/user/incidents/${incident.id}/archive`);
          queryClient.invalidateQueries({ queryKey: ['my-incidents'] });
          closeConfirmModal();
        } catch (err) {
          closeConfirmModal();
          Alert.alert('Error', err?.response?.data?.message || 'Failed to archive report.');
        }
      },
    });
  };

  const handleUnarchive = (incident) => {
    setConfirmModal({
      visible: true,
      title: 'Restore Incident Report',
      message: 'Restore this report back to your active incident reports feed?',
      detail: incident.name,
      confirmText: 'Restore to Active',
      cancelText: 'Cancel',
      variant: 'primary',
      icon: ArchiveRestore,
      loading: false,
      onConfirm: async () => {
        setConfirmModal(prev => ({ ...prev, loading: true }));
        try {
          await api.patch(`/user/incidents/${incident.id}/unarchive`);
          queryClient.invalidateQueries({ queryKey: ['my-incidents'] });
          closeConfirmModal();
        } catch (err) {
          closeConfirmModal();
          Alert.alert('Error', err?.response?.data?.message || 'Failed to restore report.');
        }
      },
    });
  };


  // --- Use current GPS location ---
  const handleGetLocation = async () => {
    setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission Denied', 'Location access is required to pin this report.');
        return;
      }
      
      const loc = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('GPS_TIMEOUT')), 4500))
      ]).catch(async () => {
        return await Location.getLastKnownPositionAsync();
      });

      if (!loc || !loc.coords || (loc.coords.latitude === 0 && loc.coords.longitude === 0)) {
        Alert.alert('⚠️ GPS Signal Weak', 'Could not acquire a valid GPS location lock. Please ensure Location Services are enabled and try again.');
        return;
      }

      const clamped = clampToZamboanga([loc.coords.longitude, loc.coords.latitude], ZAMBOANGA_WMSU);
      const acquired = { latitude: clamped[1], longitude: clamped[0] };
      setCoords(acquired);
      await reverseGeocodeCoords(acquired.latitude, acquired.longitude);
    } catch (_e) {
      Alert.alert('Error', 'Could not get your location. Please ensure GPS location services are enabled.');
    } finally {
      setLocating(false);
    }
  };

  // --- Pick photo from camera or gallery (up to 4 photos for credibility) ---
  const handlePickPhoto = async (useCamera) => {
    if (photos.length >= 4) {
      Alert.alert('Limit Reached', 'You can attach up to 4 credibility photos per incident report.');
      return;
    }

    const permFn = useCamera
      ? ImagePicker.requestCameraPermissionsAsync
      : ImagePicker.requestMediaLibraryPermissionsAsync;

    const { status } = await permFn();
    if (status !== 'granted') {
      Alert.alert('Permission Denied', `${useCamera ? 'Camera' : 'Gallery'} access is required.`);
      return;
    }

    const result = useCamera
      ? await ImagePicker.launchCameraAsync({ quality: 0.7, allowsEditing: true })
      : await ImagePicker.launchImageLibraryAsync({ quality: 0.7, allowsEditing: true, mediaTypes: ImagePicker.MediaTypeOptions.Images });

    if (!result.canceled && result.assets?.[0]) {
      const asset = result.assets[0];
      const newPhoto = {
        uri: asset.uri,
        type: asset.mimeType ?? 'image/jpeg',
        fileName: asset.fileName ?? `incident_${Date.now()}_${photos.length + 1}.jpg`,
      };
      setPhotos((prev) => [...prev, newPhoto]);
    }
  };

  const showPhotoPicker = () => {
    if (photos.length >= 4) {
      setConfirmModal({
        visible: true,
        title: 'Photo Limit Reached',
        message: 'You can attach up to 4 credibility photos per incident report.',
        detail: null,
        confirmText: 'Understood',
        cancelText: '',
        variant: 'warning',
        icon: AlertTriangle,
        loading: false,
        onConfirm: closeConfirmModal,
        onCancel: closeConfirmModal,
      });
      return;
    }

    setConfirmModal({
      visible: true,
      title: `Attach Photo (${photos.length + 1} of 4)`,
      message: 'Choose how you would like to provide photographic evidence of this emergency.',
      detail: 'Live camera photos provide immediate scene and watermark verification.',
      confirmText: 'Take Photo',
      cancelText: 'From Gallery',
      variant: 'primary',
      icon: Camera,
      loading: false,
      onConfirm: () => {
        closeConfirmModal();
        setTimeout(() => handlePickPhoto(true), 150);
      },
      onCancel: () => {
        closeConfirmModal();
        setTimeout(() => handlePickPhoto(false), 150);
      },
    });
  };

  const handleRemovePhoto = (index) => {
    setPhotos((prev) => prev.filter((_, i) => i !== index));
  };

  const resetForm = () => {
    setName('');
    setDescription('');
    setHazardType('flood');
    setSeverityLevel('medium');
    setGeometryType('circle');
    setRadiusMeters(50);
    setIsRecurringDrainage(false);
    setPhotos([]);
    setCoords(null);
    setStreetAddress('');
    setBarangayName('');
  };

  // --- Submit report ---
  const handleSubmit = async () => {
    if (!coords || (coords.latitude === 0 && coords.longitude === 0)) {
      setConfirmModal({
        visible: true,
        title: 'Location Pin Required',
        message: 'Valid map coordinates are required before transmitting your hazard report so emergency responders and citizens can locate it.',
        detail: 'Please tap "Use My GPS" or "Pin on Map" to set the incident location.',
        confirmText: 'Acquire GPS',
        cancelText: 'Cancel',
        variant: 'warning',
        icon: MapPin,
        loading: false,
        onConfirm: () => {
          closeConfirmModal();
          handleGetLocation();
        },
        onCancel: closeConfirmModal,
      });
      return;
    }

    if (photos.length === 0) {
      setConfirmModal({
        visible: true,
        title: 'Submit Without Photo?',
        message: 'Providing photos of the incident helps CDRRMO verify and award official priority badges. Would you like to add photos now?',
        detail: 'Clear photos with depth indicators and landmarks expedite response times.',
        confirmText: 'Add Photo',
        cancelText: 'Submit Anyway',
        variant: 'warning',
        icon: Camera,
        loading: false,
        onConfirm: () => {
          closeConfirmModal();
          setTimeout(() => showPhotoPicker(), 150);
        },
        onCancel: () => {
          closeConfirmModal();
          sendReportToServer();
        },
      });
    } else {
      sendReportToServer();
    }
  };

  const sendReportToServer = async () => {
    if (isSubmittingRef.current || submitting) return;
    isSubmittingRef.current = true;
    setSubmitting(true);
    try {
      const formData = new FormData();
      const finalCoords = clampToZamboanga([coords.longitude, coords.latitude], ZAMBOANGA_WMSU);

      // Auto-generate name based on hazard and locality
      const hazardObj = HAZARD_TYPES.find(h => h.value === hazardType);
      const cleanHazard = (hazardObj?.label || hazardType).replace(/^[^\w\s]+\s*/, '');
      const autoTitle = `${cleanHazard} Incident — ${barangayName.trim() || 'Zamboanga City'}`;
      const finalName = name.trim() || autoTitle;

      formData.append('name', finalName);
      formData.append('latitude', String(finalCoords[1]));
      formData.append('longitude', String(finalCoords[0]));
      formData.append('hazard_type', hazardType);
      formData.append('severity_level', severityLevel);
      formData.append('geometry_type', geometryType);
      formData.append('radius_meters', String(radiusMeters));

      let finalDescription = description.trim();
      const locationParts = [];
      if (barangayName.trim()) locationParts.push(`Barangay: ${barangayName.trim()}`);
      if (streetAddress.trim()) locationParts.push(`Address: ${streetAddress.trim()}`);
      if (isRecurringDrainage) {
        locationParts.push('RECURRING DRAINAGE HOTSPOT');
        formData.append('is_recurring_drainage', '1');
      }
      if (locationParts.length > 0) {
        finalDescription = `[${locationParts.join(' | ')}]` + (finalDescription ? `\n\n${finalDescription}` : '');
      }
      if (finalDescription) formData.append('description', finalDescription);

      photos.forEach((photoObj, index) => {
        const fileUri = Platform.OS === 'android' ? photoObj.uri : photoObj.uri.replace('file://', '');
        const fileData = {
          uri: fileUri,
          type: photoObj.type || 'image/jpeg',
          name: photoObj.fileName || `incident_${Date.now()}_${index + 1}.jpg`,
        };
        formData.append('photos[]', fileData);
        if (index === 0) {
          formData.append('photo', fileData);
        }
      });

      const response = await api.post('/incidents', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        transformRequest: (data) => data,
      });

      const wasMerged = Boolean(response?.data?.merged);
      const compiledCount = Number(response?.data?.data?.report_count || 1);

      queryClient.invalidateQueries({ queryKey: ['my-incidents'] });
      resetForm();
      setShowCreateModal(false);

      setConfirmModal({
        visible: true,
        title: wasMerged
          ? `🔗 Compiled into Area Report (${compiledCount} Reports)`
          : '⚡ Hazard Deployed to Live Map',
        message: wasMerged
          ? 'Your report matched an active hazard within 250m and was automatically compiled into one consolidated incident entry. Severity and live routing were updated.'
          : 'Your incident report is now active on the live evacuation map and routing system. CDRRMO is reviewing it for official validation badge.',
        detail: wasMerged
          ? `Consolidated citizen corroborations: ${compiledCount} reports for this area.`
          : 'Thank you for protecting your neighborhood.',
        confirmText: 'Understood',
        cancelText: '',
        variant: 'success',
        icon: CheckCircle2,
        loading: false,
        onConfirm: closeConfirmModal,
        onCancel: closeConfirmModal,
      });
    } catch (error) {
      const msg = error?.response?.data?.message || 'Failed to submit report. Please try again.';
      setConfirmModal({
        visible: true,
        title: 'Submission Failed',
        message: msg,
        detail: null,
        confirmText: 'Dismiss',
        cancelText: '',
        variant: 'danger',
        icon: AlertTriangle,
        loading: false,
        onConfirm: closeConfirmModal,
        onCancel: closeConfirmModal,
      });
    } finally {
      isSubmittingRef.current = false;
      setSubmitting(false);
    }
  };

  // --- Render Individual Incident Card in History ---
  const renderIncidentCard = ({ item }) => (
    <IncidentReportCard
      item={item}
      colors={colors}
      hazardTypes={HAZARD_TYPES}
      severityColors={SEVERITY_COLORS}
    />
  );

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      {/* Header Bar with Action Buttons */}
      <View style={{
        paddingHorizontal: 16,
        paddingTop: 8,
        paddingBottom: 12,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderBottomWidth: 1,
        borderBottomColor: colors.surface,
      }}>
        <View style={{ flex: 1, marginRight: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {historyTab === 'archived' ? (
              <Archive color={colors.primary} size={22} />
            ) : (
              <AlertTriangle color={colors.warning} size={22} />
            )}
            <Text style={{ fontSize: 19, fontWeight: '800', color: colors.textPrimary }}>
              {historyTab === 'archived' ? 'Archived Reports' : 'Incident Reports'}
            </Text>
          </View>
          {historyTab === 'archived' && (
            <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 2 }}>
              Past and resolved incident reports history
            </Text>
          )}
        </View>

        {/* Header Action Buttons: [911 Pill] & [Archive History] */}
        <View style={styles.headerActions}>
          <Quick911FloatingPill onPress={() => setShow911Modal(true)} />

          {/* Archive History Icon Button */}
          <TouchableOpacity
            onPress={() => setHistoryTab(prev => prev === 'active' ? 'archived' : 'active')}
            style={{
              width: 38,
              height: 38,
              borderRadius: 19,
              backgroundColor: historyTab === 'archived' ? colors.primary : colors.surface,
              alignItems: 'center',
              justifyContent: 'center',
              borderWidth: 1,
              borderColor: historyTab === 'archived' ? colors.primary : colors.border,
              position: 'relative',
            }}
            accessibilityLabel={historyTab === 'archived' ? 'Switch to Active Reports' : 'View Archive History'}
          >
            <Archive
              size={18}
              color={historyTab === 'archived' ? colors.white : colors.textPrimary}
            />
            {archivedIncidents.length > 0 && historyTab !== 'archived' && (
              <View style={{
                position: 'absolute',
                top: -3,
                right: -3,
                backgroundColor: colors.primary,
                borderRadius: 8,
                minWidth: 16,
                height: 16,
                paddingHorizontal: 4,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 1.5,
                borderColor: colors.background,
              }}>
                <Text style={{
                  color: colors.white,
                  fontSize: 9,
                  fontWeight: '800',
                }}>
                  {archivedIncidents.length}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      </View>


      {/* --- EMERGENCY SOS QUICK ACTIONS (ORDERING SYSTEM LAUNCHER) --- */}
      <View style={{
        marginHorizontal: 16,
        marginTop: 12,
        marginBottom: 6,
        backgroundColor: isDarkMode ? '#450a0a' : '#fef2f2',
        borderWidth: 1.5,
        borderColor: isDarkMode ? '#dc2626' : '#f87171',
        borderRadius: 16,
        padding: 14,
        elevation: isDarkMode ? 4 : 2,
        shadowColor: isDarkMode ? '#000' : '#dc2626',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: isDarkMode ? 0.35 : 0.1,
        shadowRadius: 6,
      }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <LifeBuoy color="#ef4444" size={18} />
            <Text style={{
              color: isDarkMode ? '#fca5a5' : '#991b1b',
              fontSize: 12,
              fontWeight: '900',
              letterSpacing: 0.6,
            }}>
              RAPID EMERGENCY RESCUE SOS
            </Text>
          </View>
          <View style={{
            backgroundColor: '#ef4444',
            paddingHorizontal: 8,
            paddingVertical: 2,
            borderRadius: 6,
          }}>
            <Text style={{ color: '#ffffff', fontSize: 9, fontWeight: '900', letterSpacing: 0.5 }}>
              INSTANT
            </Text>
          </View>
        </View>

        <Text style={{
          color: isDarkMode ? '#fecaca' : '#7f1d1d',
          fontSize: 12,
          lineHeight: 16,
          marginBottom: 10,
        }}>
          Trapped in floodwaters, fire, or critical medical danger? Tap below to select disaster type, set victim headcount, and toggle special needs for immediate CDRRMO dispatch.
        </Text>

        <TouchableOpacity
          onPress={() => setShowSOSModal(true)}
          style={{
            backgroundColor: '#dc2626',
            paddingVertical: 12,
            borderRadius: 12,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            borderWidth: 1,
            borderColor: '#fca5a5',
            shadowColor: '#dc2626',
            paddingHorizontal: 12,
            shadowOffset: { width: 0, height: 3 },
            shadowOpacity: 0.4,
            shadowRadius: 6,
            elevation: 4,
          }}
          activeOpacity={0.85}
        >
          <Text style={{ fontSize: 16 }}>🚨</Text>
          <Text
            style={{ color: '#ffffff', fontSize: 12.5, fontWeight: '900', letterSpacing: 0.5 }}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.85}
          >
            EMERGENCY SOS (ORDER RESCUE)
          </Text>
        </TouchableOpacity>
      </View>

      {/* Archive Active Notification Bar (shown when viewing archive) */}
      {historyTab === 'archived' && (
        <View style={{
          marginHorizontal: 16,
          marginTop: 8,
          marginBottom: 4,
          paddingVertical: 8,
          paddingHorizontal: 12,
          borderRadius: 10,
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.border,
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}>
          <Text style={{ fontSize: 12, color: colors.textSecondary }}>
            Viewing Archived Reports ({archivedIncidents.length})
          </Text>
          <TouchableOpacity
            onPress={() => setHistoryTab('active')}
            style={{
              backgroundColor: colors.primary,
              paddingHorizontal: 12,
              paddingVertical: 5,
              borderRadius: 8,
            }}
          >
            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.white }}>
              Back to Active
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Main Content: History List or Empty State */}
      {isLoading ? (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={{ marginTop: 12, fontSize: 13, color: colors.textMuted }}>
            Loading incident history...
          </Text>
        </View>
      ) : displayedIncidents.length === 0 ? (
        historyTab === 'archived' ? (
          /* Empty Archived State */
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 24 }}>
            <View style={{
              width: 80,
              height: 80,
              borderRadius: 40,
              backgroundColor: colors.surface,
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: 16,
              borderWidth: 1,
              borderColor: colors.border,
            }}>
              <Archive color={colors.textMuted} size={36} />
            </View>

            <Text style={{ fontSize: 18, fontWeight: '800', color: colors.textPrimary, textAlign: 'center', marginBottom: 8 }}>
              No Archived Reports
            </Text>

            <Text style={{ fontSize: 13, color: colors.textSecondary, textAlign: 'center', lineHeight: 20, paddingHorizontal: 16 }}>
              Past or resolved incident reports that you archive will appear here for your history and reference.
            </Text>
          </ScrollView>
        ) : (
          /* Empty Active State */
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 24 }}>
            <View style={{
              width: 80,
              height: 80,
              borderRadius: 40,
              backgroundColor: colors.surface,
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: 16,
              borderWidth: 1,
              borderColor: colors.border,
            }}>
              <ShieldAlert color={colors.warning} size={40} />
            </View>

            <Text style={{ fontSize: 18, fontWeight: '800', color: colors.textPrimary, textAlign: 'center', marginBottom: 8 }}>
              No Active Reports
            </Text>

            <Text style={{ fontSize: 13, color: colors.textSecondary, textAlign: 'center', marginBottom: 24, lineHeight: 20, paddingHorizontal: 16 }}>
              Have you observed street flooding, landslides, or road blockages in your neighborhood? Submit a field report to alert LGU officials immediately.
            </Text>

            <TouchableOpacity
              onPress={() => setShowCreateModal(true)}
              style={{
                backgroundColor: colors.primary,
                paddingHorizontal: 24,
                paddingVertical: 14,
                borderRadius: 14,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <Plus color={colors.white} size={18} />
              <Text style={{ fontSize: 15, fontWeight: '700', color: colors.white }}>
                Submit First Incident Report
              </Text>
            </TouchableOpacity>
          </ScrollView>
        )
      ) : (
        /* History List */
        <FlatList
          data={displayedIncidents}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderIncidentCard}
          contentContainerStyle={{ padding: 16, paddingBottom: Math.max(115, insets.bottom + 100) }}
          refreshControl={
            <RefreshControl refreshing={isRefetching} onRefresh={refetch} colors={[colors.primary]} />
          }
        />
      )}

      {/* Fixed Bottom-Right (+ icon) Floating Action Button - Positioned safely above FloatingDock */}
      <TouchableOpacity
        onPress={() => setShowCreateModal(true)}
        style={[
          styles.fabRepositioned,
          { bottom: Math.max(88, insets.bottom + 80) },
        ]}
        activeOpacity={0.85}
        accessibilityLabel="Report New Incident"
      >
        <Plus color={colors.white} size={28} strokeWidth={2.5} />
      </TouchableOpacity>

      {/* Creation Modal Form */}
      <CreateIncidentModal
        visible={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        colors={colors}
        isDarkMode={isDarkMode}
        insets={insets}
        styles={styles}
        name={name}
        setName={setName}
        hazardType={hazardType}
        setHazardType={setHazardType}
        severity={severityLevel}
        setSeverity={setSeverityLevel}
        geometryType={geometryType}
        setGeometryType={setGeometryType}
        radiusMeters={radiusMeters}
        setRadiusMeters={setRadiusMeters}
        description={description}
        setDescription={setDescription}
        isRecurringDrainage={isRecurringDrainage}
        setIsRecurringDrainage={setIsRecurringDrainage}
        barangay={barangayName}
        setBarangay={setBarangayName}
        streetAddress={streetAddress}
        setStreetAddress={setStreetAddress}
        coords={coords}
        setCoords={setCoords}
        gettingLocation={locating}
        handleGetLocation={handleGetLocation}
        photos={photos}
        removePhoto={handleRemovePhoto}
        showPhotoPicker={showPhotoPicker}
        handleSubmit={handleSubmit}
        submitting={submitting}
        hazardTypes={HAZARD_TYPES}
        severityLevels={SEVERITY_LEVELS}
        contextualSeverity={CONTEXTUAL_SEVERITY}
        severityColors={SEVERITY_COLORS}
        hazardHints={HAZARD_HINTS}
        photoRoleLabels={PHOTO_ROLE_LABELS}
      />

      {/* Reusable Styled Confirmation Modal */}
      <ConfirmationModal
        visible={confirmModal.visible}
        title={confirmModal.title}
        message={confirmModal.message}
        detail={confirmModal.detail}
        confirmText={confirmModal.confirmText}
        cancelText={confirmModal.cancelText}
        variant={confirmModal.variant}
        icon={confirmModal.icon}
        loading={confirmModal.loading}
        onConfirm={confirmModal.onConfirm}
        onCancel={confirmModal.onCancel}
        onClose={closeConfirmModal}
      />

      {/* Rapid Ordering Emergency SOS Modal */}
      <EmergencySOSModal
        visible={showSOSModal}
        onClose={() => setShowSOSModal(false)}
        initialCoords={coords}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ['my-incidents'] });
          refetchActiveSos();
        }}
      />

      {/* Live Rescue Dispatch HUD */}
      <ResidentRescueHud onOpen911Modal={() => setShow911Modal(true)} />

      {/* 1-Tap Emergency Hotlines Modal */}
      <QuickEmergency911Modal
        visible={show911Modal}
        onClose={() => setShow911Modal(false)}
      />
    </SafeAreaView>
  );
}


