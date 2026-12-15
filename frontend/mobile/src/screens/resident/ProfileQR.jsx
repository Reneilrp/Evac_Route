import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Alert, Platform, Modal, TextInput, Switch, KeyboardAvoidingView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import QRCode from 'react-native-qrcode-svg';
import { Phone, Bell, Users, LogOut, ShieldCheck, ChevronRight, MapPin, X, Sun, Moon, Edit3, Footprints, Bike, Car, Check, Vibrate, VibrateOff, Sparkles, Package, CheckCircle2, Clock, MailCheck, WifiOff, Plus, Minus } from 'lucide-react-native';
import { useResidentStore } from '../../context/useResidentStore';
import { useAuth } from '../../context/AuthContext';
import { useTheme, useThemedStyles } from '../../context/ThemeContext';
import { useQuery } from '@tanstack/react-query';
import api from '../../services/api';
import PrimaryButton from '../../components/common/PrimaryButton';
import EmptyState from '../../components/common/EmptyState';
import ConfirmationModal from '../../components/common/ConfirmationModal';
import PinpointHomeModal from '../../components/resident/modals/PinpointHomeModal';
import TransportProtocolModal from '../../components/resident/modals/TransportProtocolModal';
import * as Location from 'expo-location';
import { clampToZamboanga, ZAMBOANGA_WMSU, getNearestBarangay } from '../../utils/zamboangaGeo';
import { getStyles } from '../../styles/ProfileQR.styles';
import { generateTotpPayload } from '../../utils/totpQr';
import { APP_VERSION, APP_FULL_VERSION } from '../../config/version';

const TRANSPORTATION_OPTIONS = [
  {
    id: 'pedestrian',
    label: 'Walking / Pedestrian',
    badge: 'FOOT TRAVEL · NARROW ALLEYS',
    icon: '🚶',
    description: 'Evacuation on foot through residential corridors and alleys.',
    pros: '✓ Accessible across narrow footpaths, stairs, and footbridges.',
    floodWarning: '⚠️ Hazard: Avoid water depth >0.3m (knee deep) due to hidden open drains and strong currents.',
    limits: '• Limited supply payload; higher fatigue risk over long distances.',
  },
  {
    id: '2_wheel',
    label: '2-Wheel (Motorcycle / Bike)',
    badge: 'HIGH AGILITY · FAST EVAC',
    icon: '🏍️',
    description: 'Rapid escape through light traffic and residential side streets.',
    pros: '✓ Fast bypass through traffic gridlock and narrow neighborhood roads.',
    floodWarning: '⚠️ Hazard: Engine stalls if water reaches exhaust pipe (>0.2m depth); extreme slip hazard on wet mud/silt.',
    limits: '• Capacity limited to 1 passenger and small emergency bug-out pack.',
  },
  {
    id: '4_wheel',
    label: '4-Wheel (Car / SUV / Truck)',
    badge: 'FAMILY EVAC · PROVISION HAUL',
    icon: '🚗',
    description: 'Vehicle evacuation for entire household, provisions, and pets.',
    pros: '✓ High capacity: transports entire family, seniors, children, and heavy supplies.',
    floodWarning: '⚠️ Hazard: Strictly confined to wide roads; high risk of traffic gridlocks, fallen power lines, and tree blocks.',
    limits: '• Cannot traverse footbridges or narrow alleys; water >0.4m causes vehicle floating and loss of steering.',
  },
];

export default function ProfileQR({ navigation }) {
  const { colors, isDarkMode, toggleTheme } = useTheme();
  const styles = useThemedStyles(getStyles);

  const profile = useResidentStore(state => state.profile);
  const qrHash = useResidentStore(state => state.qrHash);
  const setSafeStatus = useResidentStore(state => state.setSafeStatus);
  const homeLocation = useResidentStore(state => state.homeLocation);
  const setHomeLocation = useResidentStore(state => state.setHomeLocation);
  const setProfileData = useResidentStore(state => state.setProfileData);
  const transportationMode = useResidentStore(state => state.transportationMode);
  const setTransportationMode = useResidentStore(state => state.setTransportationMode);
  const hapticFeedbackEnabled = useResidentStore(state => state.hapticFeedbackEnabled);
  const setHapticFeedbackEnabled = useResidentStore(state => state.setHapticFeedbackEnabled);
  const { user, logout, updateUser } = useAuth();

  const familyObj = user?.family_profile || user?.familyProfile || user?.family || {};
  const effectiveId = profile?.user_id || user?.id || profile?.id || 1;
  const effectiveFamilyId = familyObj.id || profile?.family_profile_id || profile?.id || user?.id || 1;
  const effectiveName = profile?.name || user?.name || 'Resident';
  const effectiveBarangay = profile?.barangay || familyObj.barangay || 'Tetuan';
  const effectiveHeadcount = profile?.headcount || familyObj.headcount || 1;
  const effectiveHeadSex = profile?.head_sex ?? familyObj.head_sex ?? 'unspecified';
  const effectiveMaleCount = Number(profile?.male_count ?? familyObj.male_count ?? 0);
  const effectiveFemaleCount = Number(profile?.female_count ?? familyObj.female_count ?? 0);
  const effectivePwdCount = Number(profile?.pwd_count ?? familyObj.pwd_count ?? 0);
  const effectiveSeniorCount = Number(profile?.senior_count ?? familyObj.senior_count ?? 0);
  const effectiveInfantCount = Number(profile?.infant_count ?? familyObj.infant_count ?? 0);
  const effectivePregnantCount = Number(profile?.pregnant_lactating_count ?? familyObj.pregnant_lactating_count ?? 0);
  const effectiveTransportMode = transportationMode || profile?.transportation_mode || familyObj.transportation_mode || 'pedestrian';
  const effectiveQrHash = familyObj.qr_code_hash || qrHash || `hash_${effectiveId}`;

  const [isHomeModalOpen, setIsHomeModalOpen] = useState(false);
  const [isTransportModalOpen, setIsTransportModalOpen] = useState(false);
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [isEditingDemographics, setIsEditingDemographics] = useState(false);
  const [isSavingDemographics, setIsSavingDemographics] = useState(false);
  const [demoError, setDemoError] = useState('');
  const [homeLatInput, setHomeLatInput] = useState(homeLocation ? homeLocation[1].toString() : '6.9185');
  const [homeLngInput, setHomeLngInput] = useState(homeLocation ? homeLocation[0].toString() : '122.0882');
  const [homeBarangay, setHomeBarangay] = useState(effectiveBarangay);
  const [homeAddressDesc, setHomeAddressDesc] = useState('');
  const [isPinpointLoading, setIsPinpointLoading] = useState(false);

  const handleUseCurrentGps = async () => {
    setIsPinpointLoading(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission Denied', 'Location permission is required to capture current GPS.');
        return;
      }
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const clamped = clampToZamboanga([loc.coords.longitude, loc.coords.latitude], ZAMBOANGA_WMSU);
      setHomeLngInput(clamped[0].toFixed(5));
      setHomeLatInput(clamped[1].toFixed(5));
      const nearest = getNearestBarangay(clamped[0], clamped[1]);
      if (nearest) setHomeBarangay(nearest);
      Alert.alert('GPS Captured', `Coordinates set to ${clamped[1].toFixed(4)}°N, ${clamped[0].toFixed(4)}°E (${nearest}).`);
    } catch (_err) {
      Alert.alert('Error', 'Failed to retrieve current GPS location.');
    } finally {
      setIsPinpointLoading(false);
    }
  };

  const handleSaveHomeLocation = () => {
    const lat = parseFloat(homeLatInput);
    const lng = parseFloat(homeLngInput);
    if (isNaN(lat) || isNaN(lng)) {
      Alert.alert('Invalid Coordinates', 'Please enter valid numerical latitude and longitude values.');
      return;
    }
    const clamped = clampToZamboanga([lng, lat], ZAMBOANGA_WMSU);
    setHomeLocation([clamped[0], clamped[1]]);
    setProfileData({
      ...(profile || {}),
      name: effectiveName,
      barangay: homeBarangay || effectiveBarangay,
      headcount: effectiveHeadcount,
    }, effectiveQrHash);
    setIsHomeModalOpen(false);
    Alert.alert(
      '📍 Home Location Saved',
      `Home location set to [${clamped[1].toFixed(4)}, ${clamped[0].toFixed(4)}]. Evacuation routes will originate from this location.`,
      [{ text: 'OK' }]
    );
  };

  const [draftDemographics, setDraftDemographics] = useState({
    head_sex: effectiveHeadSex,
    male_count: effectiveMaleCount,
    female_count: effectiveFemaleCount,
    pwd_count: effectivePwdCount,
    senior_count: effectiveSeniorCount,
    infant_count: effectiveInfantCount,
    pregnant_lactating_count: effectivePregnantCount,
  });

  const handleOpenDemoEdit = () => {
    setDraftDemographics({
      head_sex: effectiveHeadSex,
      male_count: effectiveMaleCount,
      female_count: effectiveFemaleCount,
      pwd_count: effectivePwdCount,
      senior_count: effectiveSeniorCount,
      infant_count: effectiveInfantCount,
      pregnant_lactating_count: effectivePregnantCount,
    });
    setDemoError('');
    setIsEditingDemographics(true);
  };

  const handleSaveDemographics = async () => {
    if (draftDemographics.male_count + draftDemographics.female_count > effectiveHeadcount) {
      setDemoError(`Male + Female count cannot exceed household size (${effectiveHeadcount}).`);
      return;
    }
    setIsSavingDemographics(true);
    setDemoError('');
    try {
      if (!user?.offlineGuest) {
        const res = await api.put('/user/profile', {
          headcount: effectiveHeadcount,
          ...draftDemographics,
        });
        const updated = res.data?.data || draftDemographics;
        setProfileData({ ...(profile || {}), ...updated }, effectiveQrHash);
        if (res.data?.user && updateUser) {
          await updateUser(res.data.user);
        }
      } else {
        setProfileData({ ...(profile || {}), ...draftDemographics }, effectiveQrHash);
      }
      setIsEditingDemographics(false);
    } catch (err) {
      setDemoError(err?.response?.data?.message || 'Unable to save demographic profile right now.');
    } finally {
      setIsSavingDemographics(false);
    }
  };

  const handleLogout = () => {
    setShowLogoutModal(true);
  };

  // Dynamic TOTP Payload Generation with 5-Second Anti-Replay Rotating Indicator
  const [totpPayload, setTotpPayload] = useState(null);
  const [totpSecondsRemaining, setTotpSecondsRemaining] = useState(5.0);

  useEffect(() => {
    let isMounted = true;
    let nextRefreshTime = Date.now() + 5000;

    const generateTotp = async () => {
      try {
        const result = await generateTotpPayload({
          familyId: effectiveFamilyId,
          headcount: effectiveHeadcount,
          secret: effectiveQrHash,
        });
        if (isMounted) {
          setTotpPayload(result.payload);
          nextRefreshTime = Date.now() + 5000;
          setTotpSecondsRemaining(5.0);
        }
      } catch (err) {
        console.error('Failed to generate dynamic TOTP payload:', err);
      }
    };

    generateTotp();
    const refreshInterval = setInterval(generateTotp, 5000);

    const timerInterval = setInterval(() => {
      if (!isMounted) return;
      const msLeft = Math.max(0, nextRefreshTime - Date.now());
      setTotpSecondsRemaining(Math.round((msLeft / 1000) * 10) / 10);
    }, 100);

    return () => {
      isMounted = false;
      clearInterval(refreshInterval);
      clearInterval(timerInterval);
    };
  }, [effectiveFamilyId, effectiveQrHash, effectiveHeadcount]);

  // Poll check-in status every 5 seconds (disabled in Offline Emergency Guest mode)
  const { data: statusUpdate } = useQuery({
    queryKey: ['my-status'],
    queryFn: () => api.get('/my-status').then(res => res.data),
    refetchInterval: (query) => (query.state.data?.status === 'safe' ? false : 5000),
    enabled: !!effectiveQrHash && !user?.offlineGuest
  });

  useEffect(() => {
    if (statusUpdate?.status === 'safe') {
      setSafeStatus(statusUpdate);
    }
  }, [statusUpdate, setSafeStatus]);

  const getInitials = (name) => {
    if (!name) return '?';
    return name.split(' ').filter(Boolean).map(n => n[0]).join('').substring(0, 2).toUpperCase() || '?';
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top', 'left', 'right']}>
      <ScrollView style={styles.safeHomeScroll} contentContainerStyle={styles.safeHomeContent}>

        {/* ─── Offline Guest Banner OR Non-Blocking Email Verification Banner ─── */}
        {user?.offlineGuest ? (
          <View style={{
            backgroundColor: isDarkMode ? 'rgba(220, 38, 38, 0.14)' : '#fef2f2',
            borderRadius: 18,
            padding: 16,
            marginBottom: 16,
            borderWidth: 1.5,
            borderColor: isDarkMode ? 'rgba(248, 113, 113, 0.4)' : '#fca5a5',
          }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              <WifiOff size={20} color={isDarkMode ? '#f87171' : '#dc2626'} />
              <Text style={{ fontSize: 15, fontWeight: '900', color: isDarkMode ? '#fecaca' : '#991b1b', flex: 1 }}>
                Browsing as Offline Guest
              </Text>
            </View>
            <Text style={{ fontSize: 13, color: isDarkMode ? '#fca5a5' : '#b91c1c', lineHeight: 19, marginBottom: 12 }}>
              Sign in or register your family to get a QR pass for fast shelter check-in and relief supplies.
            </Text>
            <PrimaryButton
              title="SIGN IN OR REGISTER YOUR FAMILY"
              onPress={logout}
              variant="danger"
              size="medium"
            />
          </View>
        ) : !user?.email_verified_at ? (
          <TouchableOpacity
            activeOpacity={0.82}
            onPress={() => navigation.navigate('VerifyEmail')}
            style={{
              backgroundColor: isDarkMode ? 'rgba(245, 158, 11, 0.14)' : '#fffbeb',
              borderRadius: 16,
              padding: 14,
              marginBottom: 16,
              borderWidth: 1.5,
              borderColor: isDarkMode ? 'rgba(251, 191, 36, 0.45)' : '#fcd34d',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
            }}
            accessibilityRole="button"
            accessibilityLabel="Verify your email address"
          >
            <View style={{
              width: 40,
              height: 40,
              borderRadius: 12,
              backgroundColor: isDarkMode ? 'rgba(245, 158, 11, 0.22)' : '#fef3c7',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
              <MailCheck size={20} color={isDarkMode ? '#fbbf24' : '#d97706'} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 13.5, fontWeight: '800', color: isDarkMode ? '#fde68a' : '#92400e' }}>
                Verify your email
              </Text>
              <Text style={{ fontSize: 12, color: isDarkMode ? '#fcd34d' : '#b45309', marginTop: 2 }}>
                Back up your family QR pass in case you switch phones
              </Text>
            </View>
            <ChevronRight size={18} color={isDarkMode ? '#fbbf24' : '#d97706'} />
          </TouchableOpacity>
        ) : null}

        {/* ─── 1. HERO: Family Relief QR Code Card (High Contrast) ─── */}
        <View style={{
          backgroundColor: colors.card,
          borderRadius: 24,
          padding: 20,
          alignItems: 'center',
          marginBottom: 16,
          borderWidth: 1,
          borderColor: colors.cardBorder,
          shadowColor: '#000',
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: isDarkMode ? 0.35 : 0.08,
          shadowRadius: 10,
          elevation: 4,
        }}>
          <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '900', letterSpacing: 1.5, marginBottom: 10 }}>
            FAMILY RELIEF QR CODE
          </Text>

          {/* Dynamic TOTP 5-Second Rotating Security Ring / Countdown Bar */}
          <View style={{ width: 208, marginBottom: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#10b981' }} />
                <Text style={{ fontSize: 10, fontWeight: '800', color: isDarkMode ? '#a7f3d0' : '#047857', letterSpacing: 0.5 }}>
                  DYNAMIC TOTP PASS
                </Text>
              </View>
              <Text style={{ fontSize: 10, fontWeight: '900', color: isDarkMode ? '#93c5fd' : '#1d4ed8', fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace' }}>
                {totpSecondsRemaining.toFixed(1)}s
              </Text>
            </View>
            {/* Live Progress Track */}
            <View style={{ height: 4, width: '100%', backgroundColor: isDarkMode ? '#334155' : '#e2e8f0', borderRadius: 2, overflow: 'hidden' }}>
              <View
                style={{
                  height: '100%',
                  width: `${Math.max(0, Math.min(100, (totpSecondsRemaining / 5) * 100))}%`,
                  backgroundColor: totpSecondsRemaining > 1.5 ? '#10b981' : '#f59e0b',
                  borderRadius: 2,
                }}
              />
            </View>
            <Text style={{ fontSize: 9, fontWeight: '600', color: colors.textSecondary, marginTop: 4, textAlign: 'center' }}>
              SHA-256 Anti-Replay Guard • Refreshing Every 5s
            </Text>
          </View>

          {/* Barcode scanner target container: must ALWAYS remain white background */}
          <View style={{
            padding: 14,
            backgroundColor: '#ffffff',
            borderRadius: 18,
            borderWidth: 1,
            borderColor: '#e2e8f0',
            shadowColor: '#000',
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.15,
            shadowRadius: 6,
            elevation: 4,
          }}>
            {totpPayload ? (
              <QRCode value={totpPayload} size={180} color="#000000" backgroundColor="#ffffff" />
            ) : (
              <EmptyState
                title="Generating QR Code..."
                subtitle="Please wait while your family QR code initializes"
              />
            )}
          </View>

          <Text
            selectable
            style={{
              color: colors.textSecondary,
              fontSize: 11,
              fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
              marginTop: 12,
              fontWeight: '700',
            }}
            numberOfLines={1}
            ellipsizeMode="middle"
          >
            Manual Hash: {effectiveQrHash}
          </Text>

          <Text style={{
            color: colors.textMuted,
            fontSize: 11,
            textAlign: 'center',
            marginTop: 12,
            lineHeight: 16,
            fontWeight: '500'
          }}>
            Present this QR code to CSWDO shelter staff upon arrival for immediate check-in and relief supply entry.
          </Text>
        </View>

        {/* ─── 2. CSWDO IDP Relief & Intake Status Card ─── */}
        <View style={{
          backgroundColor: statusUpdate?.relief_status === 'claimed' || statusUpdate?.ration_claimed || statusUpdate?.status === 'safe'
            ? (isDarkMode ? '#064e3b' : '#ecfdf5')
            : colors.card,
          borderRadius: 20,
          padding: 16,
          marginBottom: 16,
          borderWidth: 1.5,
          borderColor: statusUpdate?.relief_status === 'claimed' || statusUpdate?.ration_claimed || statusUpdate?.status === 'safe'
            ? '#10b981'
            : colors.cardBorder,
          shadowColor: '#000',
          shadowOffset: { width: 0, height: 2 },
          shadowOpacity: 0.1,
          shadowRadius: 4,
          elevation: 2,
        }}>
          {statusUpdate?.relief_status === 'claimed' || statusUpdate?.ration_claimed || statusUpdate?.status === 'safe' ? (
            <View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <CheckCircle2 size={16} color="#10b981" />
                  <Text style={{ fontSize: 11, fontWeight: '900', color: isDarkMode ? '#a7f3d0' : '#065f46', letterSpacing: 1 }}>
                    RELIEF RATIONS ISSUED
                  </Text>
                </View>
                <Text style={{ fontSize: 10, fontWeight: '800', color: isDarkMode ? '#6ee7b7' : '#047857' }}>
                  CSWDO Verified
                </Text>
              </View>

              <Text style={{ fontSize: 14, fontWeight: '900', color: isDarkMode ? '#f0fdf4' : '#064e3b', marginBottom: 4 }}>
                {statusUpdate?.shelter_name || 'Designated Shelter Center'}
              </Text>

              <Text style={{ fontSize: 11, color: isDarkMode ? '#a7f3d0' : '#047857', marginBottom: 12 }}>
                Verified Family Headcount: <Text style={{ fontWeight: '800' }}>{effectiveHeadcount} IDPs</Text>
              </Text>

              {/* Kit Allocation Tags */}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {[
                  { label: 'Food Pack (Family)', icon: '🍚' },
                  { label: 'Blankets & Mats', icon: '🛏️' },
                  { label: 'Hygiene Kit', icon: '🧼' },
                  { label: 'Dignity Kit', icon: '🌸' },
                  { label: 'First Aid Kit', icon: '💊' },
                ].map((kit, idx) => (
                  <View
                    key={idx}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      paddingHorizontal: 8,
                      paddingVertical: 4,
                      borderRadius: 8,
                      backgroundColor: isDarkMode ? '#065f46' : '#d1fae5',
                      borderWidth: 1,
                      borderColor: isDarkMode ? '#047857' : '#a7f3d0',
                    }}
                  >
                    <Text style={{ fontSize: 11 }}>{kit.icon}</Text>
                    <Text style={{ fontSize: 10, fontWeight: '700', color: isDarkMode ? '#d1fae5' : '#065f46' }}>
                      {kit.label}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ) : (
            <View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                <Clock size={16} color="#f59e0b" />
                <Text style={{ fontSize: 11, fontWeight: '900', color: '#f59e0b', letterSpacing: 1 }}>
                  RELIEF STATUS: PENDING INTAKE
                </Text>
              </View>
              <Text style={{ fontSize: 12, color: colors.textSecondary, lineHeight: 17 }}>
                Present this QR code to the CSWDO Camp Manager at shelter gate intake to claim family food packs, hygiene kits, blankets, dignity kits, and medicine kits.
              </Text>
            </View>
          )}
        </View>

        {/* ─── 3. Compact Resident Profile Summary Card ─── */}
        <View style={{
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: colors.card,
          borderRadius: 20,
          padding: 14,
          marginBottom: 16,
          borderWidth: 1,
          borderColor: colors.cardBorder,
          elevation: 3,
        }}>
          {/* Avatar Ring */}
          <View style={{ position: 'relative', marginRight: 14 }}>
            <View style={{
              width: 56,
              height: 56,
              borderRadius: 28,
              backgroundColor: colors.primaryDark,
              borderWidth: 2,
              borderColor: colors.primary,
              alignItems: 'center',
              justifyContent: 'center',
            }}>
              <Text style={{ color: '#ffffff', fontSize: 22, fontWeight: '900' }}>
                {getInitials(effectiveName)}
              </Text>
            </View>
            <View style={{
              position: 'absolute',
              bottom: -2,
              right: -2,
              backgroundColor: colors.success,
              width: 20,
              height: 20,
              borderRadius: 10,
              borderWidth: 2,
              borderColor: colors.card,
              alignItems: 'center',
              justifyContent: 'center',
            }}>
              <ShieldCheck size={12} color="#ffffff" />
            </View>
          </View>

          {/* Details */}
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
              <Text style={{ flex: 1, color: colors.textPrimary, fontSize: 16, fontWeight: '900', marginBottom: 2 }} numberOfLines={2}>
                {effectiveName}
              </Text>
              <TouchableOpacity
                onPress={() => setIsHomeModalOpen(true)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  backgroundColor: colors.primaryGlow,
                  paddingHorizontal: 8,
                  paddingVertical: 4,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: colors.primary,
                }}
                accessibilityLabel="Edit Profile"
              >
                <Edit3 size={11} color={colors.primary} />
                <Text style={{ color: colors.primary, fontSize: 11, fontWeight: 'bold' }}>Edit</Text>
              </TouchableOpacity>
            </View>
            <Text style={{ color: colors.textSecondary, fontSize: 11, fontWeight: '600', marginBottom: 6 }}>
              ID: RES-{effectiveId.toString().padStart(6, '0')}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.surfaceElevated, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, borderWidth: 1, borderColor: colors.border }}>
                <MapPin size={11} color={colors.primary} />
                <Text style={{ color: colors.primary, fontSize: 10, fontWeight: 'bold' }}>
                  Brgy. {effectiveBarangay}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.successBg, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, borderWidth: 1, borderColor: colors.success }}>
                <Users size={11} color={colors.successText} />
                <Text style={{ color: colors.successText, fontSize: 10, fontWeight: 'bold' }}>
                  Family of {effectiveHeadcount}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setIsTransportModalOpen(true)}
                activeOpacity={0.7}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.surfaceElevated, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, borderWidth: 1, borderColor: colors.border }}
              >
                {effectiveTransportMode === '4_wheel' ? (
                  <Car size={11} color={colors.primary} />
                ) : effectiveTransportMode === '2_wheel' ? (
                  <Bike size={11} color={colors.primary} />
                ) : (
                  <Footprints size={11} color={colors.primary} />
                )}
                <Text style={{ color: colors.textSecondary, fontSize: 10, fontWeight: 'bold' }}>
                  {effectiveTransportMode === '4_wheel' ? 'Car (4-Wheel)' : effectiveTransportMode === '2_wheel' ? 'Bike (2-Wheel)' : 'Walking'}
                </Text>
                <Edit3 size={9} color={colors.primary} style={{ marginLeft: 2 }} />
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* ─── 3B. Household Demographics & Vulnerability Profile (Single-Surface View/Edit Parity) ─── */}
        <View style={{
          backgroundColor: colors.card,
          borderRadius: 20,
          padding: 14,
          marginBottom: 16,
          borderWidth: 1,
          borderColor: colors.cardBorder,
        }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <View>
              <Text style={{ color: colors.textPrimary, fontSize: 13, fontWeight: '900' }}>
                Household Profiling (DROMIC / CSWDO)
              </Text>
              <Text style={{ color: colors.textSecondary, fontSize: 10 }}>
                Head Sex: {String(isEditingDemographics ? draftDemographics.head_sex : effectiveHeadSex).toUpperCase()} · Max {effectiveHeadcount} pax
              </Text>
            </View>
            {!isEditingDemographics && (
              <TouchableOpacity
                onPress={handleOpenDemoEdit}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  backgroundColor: colors.primaryGlow,
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: colors.primary,
                }}
                accessibilityRole="button"
                accessibilityLabel="Edit household demographics"
              >
                <Edit3 size={12} color={colors.primary} />
                <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '800' }}>Edit</Text>
              </TouchableOpacity>
            )}
          </View>

          {isEditingDemographics && (
            <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10 }}>
              {[
                { id: 'male', label: 'Male' },
                { id: 'female', label: 'Female' },
                { id: 'unspecified', label: 'Unspecified' },
              ].map((opt) => {
                const active = draftDemographics.head_sex === opt.id;
                return (
                  <TouchableOpacity
                    key={opt.id}
                    onPress={() => setDraftDemographics((prev) => ({ ...prev, head_sex: opt.id }))}
                    style={{
                      flex: 1,
                      paddingVertical: 7,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: active ? colors.primary : colors.border,
                      backgroundColor: active ? colors.primaryGlow : colors.surfaceElevated,
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: active ? colors.primary : colors.textSecondary }}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {[
              { key: 'male_count', label: 'Male', max: Math.max(0, effectiveHeadcount - draftDemographics.female_count), val: effectiveMaleCount },
              { key: 'female_count', label: 'Female', max: Math.max(0, effectiveHeadcount - draftDemographics.male_count), val: effectiveFemaleCount },
              { key: 'pwd_count', label: 'PWD', max: effectiveHeadcount, val: effectivePwdCount },
              { key: 'senior_count', label: 'Senior (60+)', max: effectiveHeadcount, val: effectiveSeniorCount },
              { key: 'infant_count', label: 'Infant (0–2)', max: effectiveHeadcount, val: effectiveInfantCount },
              { key: 'pregnant_lactating_count', label: 'Pregnant/Lact.', max: effectiveHeadcount, val: effectivePregnantCount },
            ].map((field) => (
              <View
                key={field.key}
                style={{
                  width: '48%',
                  backgroundColor: colors.surfaceElevated,
                  borderRadius: 12,
                  padding: 10,
                  borderWidth: 1,
                  borderColor: colors.border,
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textSecondary, marginBottom: 6 }} numberOfLines={1}>
                  {field.label}
                </Text>
                {isEditingDemographics ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <TouchableOpacity
                      onPress={() => setDraftDemographics((prev) => ({ ...prev, [field.key]: Math.max(0, prev[field.key] - 1) }))}
                      style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}
                      accessibilityLabel={`Decrease ${field.label}`}
                    >
                      <Minus size={16} color={colors.textPrimary} />
                    </TouchableOpacity>
                    <Text style={{ fontSize: 16, fontWeight: '900', color: colors.textPrimary, minWidth: 22, textAlign: 'center' }}>
                      {draftDemographics[field.key]}
                    </Text>
                    <TouchableOpacity
                      onPress={() => setDraftDemographics((prev) => ({ ...prev, [field.key]: Math.min(field.max, prev[field.key] + 1) }))}
                      style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}
                      accessibilityLabel={`Increase ${field.label}`}
                    >
                      <Plus size={16} color="#ffffff" />
                    </TouchableOpacity>
                  </View>
                ) : (
                  <Text selectable style={{ fontSize: 16, fontWeight: '900', color: colors.textPrimary }}>
                    {field.val}
                  </Text>
                )}
              </View>
            ))}
          </View>

          {!!demoError && (
            <Text style={{ color: '#ef4444', fontSize: 11, fontWeight: '700', marginTop: 8 }}>
              {demoError}
            </Text>
          )}

          {isEditingDemographics && (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10, marginTop: 12 }}>
              <TouchableOpacity
                onPress={() => {
                  setIsEditingDemographics(false);
                  setDemoError('');
                }}
                disabled={isSavingDemographics}
                style={{ flex: 1, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: colors.border, alignItems: 'center' }}
              >
                <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '800' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleSaveDemographics}
                disabled={isSavingDemographics}
                style={{ flex: 1, paddingVertical: 10, borderRadius: 10, backgroundColor: '#10b981', alignItems: 'center' }}
              >
                <Text style={{ color: '#ffffff', fontSize: 12, fontWeight: '800' }}>
                  {isSavingDemographics ? 'Saving...' : 'Save Profile'}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* ─── 3. Clickable Action Menu List ─── */}
        <View style={{
          backgroundColor: colors.card,
          borderRadius: 20,
          borderWidth: 1,
          borderColor: colors.cardBorder,
          overflow: 'hidden',
          marginBottom: 20,
        }}>
          {/* Appearance / Theme Toggle item */}
          <TouchableOpacity
            onPress={toggleTheme}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              padding: 14,
              borderBottomWidth: 1,
              borderBottomColor: colors.border,
            }}
          >
            <View style={{
              width: 40,
              height: 40,
              borderRadius: 20,
              backgroundColor: isDarkMode ? 'rgba(251, 191, 36, 0.15)' : 'rgba(2, 132, 199, 0.15)',
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: 12,
            }}>
              {isDarkMode ? <Sun size={20} color="#fbbf24" /> : <Moon size={20} color="#0284c7" />}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.textPrimary, fontSize: 13, fontWeight: 'bold', marginBottom: 2 }}>
                Appearance Theme
              </Text>
              <Text style={{ color: colors.textSecondary, fontSize: 10 }}>
                {isDarkMode ? 'Dark Mode enabled (tap to switch to Light)' : 'Light Mode enabled (tap to switch to Dark)'}
              </Text>
            </View>
            <Switch
              value={isDarkMode}
              onValueChange={toggleTheme}
              trackColor={{ false: '#cbd5e1', true: colors.primaryDark }}
              thumbColor={isDarkMode ? colors.primary : '#f8fafc'}
            />
          </TouchableOpacity>

          {/* Touch Haptic Feedback Toggle (Default: OFF) */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              padding: 14,
              borderBottomWidth: 1,
              borderBottomColor: colors.border,
            }}
          >
            <View style={{
              width: 40,
              height: 40,
              borderRadius: 20,
              backgroundColor: hapticFeedbackEnabled ? 'rgba(2, 132, 199, 0.15)' : (isDarkMode ? '#334155' : '#e2e8f0'),
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: 12,
            }}>
              {hapticFeedbackEnabled ? (
                <Vibrate size={20} color={colors.primary} />
              ) : (
                <VibrateOff size={20} color={isDarkMode ? '#94a3b8' : '#64748b'} />
              )}
            </View>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={{ color: colors.textPrimary, fontSize: 13, fontWeight: 'bold', marginBottom: 2 }}>
                Touch Haptic Feedback
              </Text>
              <Text style={{ color: colors.textSecondary, fontSize: 10 }}>
                {hapticFeedbackEnabled
                  ? 'Vibration enabled for button taps'
                  : 'Vibration disabled for regular taps (Default). Emergency alarms remain active.'}
              </Text>
            </View>
            <Switch
              value={hapticFeedbackEnabled}
              onValueChange={setHapticFeedbackEnabled}
              trackColor={{ false: '#cbd5e1', true: colors.primaryDark }}
              thumbColor={hapticFeedbackEnabled ? colors.primary : '#f8fafc'}
            />
          </View>

          {[
            {
              title: 'Transportation Mode & Safety',
              subtitle: `${effectiveTransportMode === '4_wheel' ? '🚗 4-Wheel (Car / SUV)' : effectiveTransportMode === '2_wheel' ? '🏍️ 2-Wheel (Motorcycle)' : '🚶 Walking (Pedestrian)'} · Tap to change mode & safety guidance`,
              icon: effectiveTransportMode === '4_wheel' ? <Car size={20} color={colors.primary} /> : effectiveTransportMode === '2_wheel' ? <Bike size={20} color={colors.primary} /> : <Footprints size={20} color={colors.primary} />,
              iconBg: colors.primaryGlow,
              onPress: () => setIsTransportModalOpen(true),
            },
            {
              title: 'Pinpoint Home Address',
              subtitle: (Array.isArray(homeLocation) && homeLocation.length >= 2) ? `📍 Home set: ${Number(homeLocation[1]).toFixed(4)}, ${Number(homeLocation[0]).toFixed(4)}` : 'Tap to pinpoint home GPS coordinates for A* routing',
              icon: <MapPin size={20} color={colors.primary} />,
              iconBg: colors.primaryGlow,
              onPress: () => setIsHomeModalOpen(true),
            },
            {
              title: 'Emergency Contacts',
              subtitle: 'Tap to view emergency hotlines & medical numbers',
              icon: <Phone size={20} color={colors.dangerLight} />,
              iconBg: colors.dangerBg,
              onPress: () => navigation.navigate('EmergencyContacts'),
            },
            {
              title: 'Alert History',
              subtitle: 'Past evacuation orders & emergency notifications',
              icon: <Bell size={20} color={colors.warning} />,
              iconBg: colors.warningBg,
              onPress: () => navigation.navigate('AlertHistory'),
            },
            {
              title: 'Relief Allocation Receipt',
              subtitle: 'View claimed shelter supplies & active allocations',
              icon: <Users size={20} color={colors.primary} />,
              iconBg: colors.primaryGlow,
              onPress: () => navigation.navigate('SafeCheckIn'),
            },
            {
              title: "What's New & Updates",
              subtitle: `v${APP_VERSION} Release Notes, dynamic SOS & patch history`,
              icon: <Sparkles size={20} color="#f59e0b" />,
              iconBg: 'rgba(245, 158, 11, 0.15)',
              onPress: () => navigation.navigate('PatchNotes'),
            },
          ].map((item, index, array) => (
            <TouchableOpacity
              key={index}
              onPress={item.onPress}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                padding: 14,
                borderBottomWidth: index < array.length - 1 ? 1 : 0,
                borderBottomColor: colors.border,
              }}
            >
              <View style={{
                width: 40,
                height: 40,
                borderRadius: 20,
                backgroundColor: item.iconBg,
                alignItems: 'center',
                justifyContent: 'center',
                marginRight: 12,
              }}>
                {item.icon}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.textPrimary, fontSize: 13, fontWeight: 'bold', marginBottom: 2 }}>
                  {item.title}
                </Text>
                <Text style={{ color: colors.textSecondary, fontSize: 10 }}>
                  {item.subtitle}
                </Text>
              </View>
              <ChevronRight size={18} color={colors.textMuted} />
            </TouchableOpacity>
          ))}
        </View>

        {/* ─── 4. Sign Out Footer Button ─── */}
        <View style={{ marginBottom: 12 }}>
          <PrimaryButton
            title="Sign Out"
            onPress={handleLogout}
            variant="outline"
            size="small"
            icon={<LogOut size={16} color={colors.textMuted} />}
          />
        </View>

        {/* ─── App Version Stamp (Synced via Hub) ─── */}
        <TouchableOpacity
          onPress={() => navigation.navigate('PatchNotes')}
          activeOpacity={0.7}
        >
          <Text style={{
            textAlign: 'center',
            color: colors.textMuted,
            fontSize: 11,
            fontWeight: '700',
            letterSpacing: 0.8,
            marginBottom: 24,
            opacity: 0.8,
          }}>
            {APP_FULL_VERSION} · Tap for Patch Notes
          </Text>
        </TouchableOpacity>

      </ScrollView>

      {/* ─── CUSTOM PINPOINT HOME LOCATION MODAL ─── */}
      <PinpointHomeModal
        visible={isHomeModalOpen}
        onClose={() => setIsHomeModalOpen(false)}
        colors={colors}
        homeLocation={homeLocation}
        setHomeLocation={setHomeLocation}
        homeLatInput={homeLatInput}
        setHomeLatInput={setHomeLatInput}
        homeLngInput={homeLngInput}
        setHomeLngInput={setHomeLngInput}
        homeBarangay={homeBarangay}
        setHomeBarangay={setHomeBarangay}
        homeAddressDesc={homeAddressDesc}
        setHomeAddressDesc={setHomeAddressDesc}
        isPinpointLoading={isPinpointLoading}
        handleUseCurrentGps={handleUseCurrentGps}
        handleSaveHomeLocation={handleSaveHomeLocation}
      />

      {/* ─── TRANSPORTATION MODE & DISASTER PROTOCOL MODAL ─── */}
      <TransportProtocolModal
        visible={isTransportModalOpen}
        onClose={() => setIsTransportModalOpen(false)}
        colors={colors}
        isDarkMode={isDarkMode}
        selectedMode={effectiveTransportMode}
        onSelectMode={(mode) => {
          setTransportationMode(mode);
          setProfileData({
            ...(profile || {}),
            transportation_mode: mode,
          }, effectiveQrHash);
          setIsTransportModalOpen(false);
          Alert.alert(
            'Transportation Mode Updated',
            `Switched evacuation mode. Routes on the map will now adapt to this protocol.`,
            [{ text: 'OK' }]
          );
        }}
        transportOptions={TRANSPORTATION_OPTIONS}
      />

      {/* Styled Logout Confirmation Modal */}
      <ConfirmationModal
        visible={showLogoutModal}
        title="Confirm Logout"
        message="Are you sure you want to logout? You will need to sign in again to access your account."
        detail={effectiveName}
        confirmText="Logout"
        cancelText="Cancel"
        variant="danger"
        icon={LogOut}
        onConfirm={logout}
        onClose={() => setShowLogoutModal(false)}
      />
    </SafeAreaView>
  );
}
