import { useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  ScrollView,
  Platform,
  Pressable,
} from 'react-native';
import {
  ShieldAlert,
  Eye,
  EyeOff,
  Sun,
  Moon,
  Mail,
  Lock,
  AlertCircle,
  CheckCircle2,
  WifiOff,
  ChevronRight,
  Anchor,
  HeartPulse,
  Truck,
  QrCode,
  Package,
  User,
  LogIn,
} from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../context/AuthContext';
import { useTheme, useThemedStyles } from '../../context/ThemeContext';
import { getStyles } from '../../styles/Login.styles';
import { APP_FULL_VERSION } from '../../config/version';

const QUICK_ACCESS_ROLES = [
  {
    key: 'boat',
    label: 'Boat Lead',
    sublabel: 'RESCUE-1',
    email: 'rescue1@lgu.gov.ph',
    password: 'password',
    icon: Anchor,
    lightColor: '#0284c7',
    darkColor: '#38bdf8',
    lightBg: '#e0f2fe',
    darkBg: 'rgba(56, 189, 248, 0.16)',
  },
  {
    key: 'medic',
    label: 'Medic Lead',
    sublabel: 'MEDIC-1',
    email: 'medic1@lgu.gov.ph',
    password: 'password',
    icon: HeartPulse,
    lightColor: '#be185d',
    darkColor: '#f472b6',
    lightBg: '#fce7f3',
    darkBg: 'rgba(244, 114, 182, 0.16)',
  },
  {
    key: 'delta',
    label: 'QRT Truck',
    sublabel: 'DELTA-3',
    email: 'delta3@lgu.gov.ph',
    password: 'password',
    icon: Truck,
    lightColor: '#b45309',
    darkColor: '#fbbf24',
    lightBg: '#fef3c7',
    darkBg: 'rgba(245, 158, 11, 0.16)',
  },
  {
    key: 'scanner',
    label: 'Scanner',
    sublabel: 'Shelter Intake',
    email: 'scanner1@lgu.gov.ph',
    password: 'password',
    icon: QrCode,
    lightColor: '#6d28d9',
    darkColor: '#c084fc',
    lightBg: '#f3e8ff',
    darkBg: 'rgba(168, 85, 247, 0.16)',
  },
  {
    key: 'cswdo',
    label: 'CSWDO',
    sublabel: 'Logistics',
    email: 'logistics@lgu.gov.ph',
    password: 'password',
    icon: Package,
    lightColor: '#0f766e',
    darkColor: '#2dd4bf',
    lightBg: '#ccfbf1',
    darkBg: 'rgba(45, 212, 191, 0.16)',
  },
  {
    key: 'resident',
    label: 'Resident',
    sublabel: 'Household IDP',
    email: 'pheinz@evacroute.local',
    password: 'password',
    icon: User,
    lightColor: '#15803d',
    darkColor: '#4ade80',
    lightBg: '#dcfce7',
    darkBg: 'rgba(34, 197, 94, 0.16)',
  },
];

const safeHaptic = (fn) => {
  try {
    fn?.();
  } catch (_err) {
    // No-op on unsupported platforms
  }
};

export default function Login({ navigation, route }) {
  const {
    loginWithCredentials,
    enterOfflineGuestMode,
    sessionNotice,
    clearSessionNotice,
  } = useAuth();
  const { isDarkMode, toggleTheme, colors } = useTheme();
  const styles = useThemedStyles(getStyles);
  const insets = useSafeAreaInsets();
  const emailInputRef = useRef(null);
  const passwordInputRef = useRef(null);
  const isLoggingInRef = useRef(false);

  const [email, setEmail] = useState(route?.params?.prefillEmail || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [selectedQuickRole, setSelectedQuickRole] = useState(null);
  const [error, setError] = useState('');
  const [successBanner, setSuccessBanner] = useState(route?.params?.resetSuccess || '');
  const [loading, setLoading] = useState(false);

  const [isEmailFocused, setIsEmailFocused] = useState(false);
  const [isPasswordFocused, setIsPasswordFocused] = useState(false);

  const handleQuickSelect = (role) => {
    safeHaptic(() => Haptics.selectionAsync());
    setEmail(role.email);
    setPassword(role.password);
    setSelectedQuickRole(role.key);
    setError('');
    setSuccessBanner('');
    if (sessionNotice) clearSessionNotice();
  };

  const handleOfflineMap = () => {
    safeHaptic(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium));
    enterOfflineGuestMode();
  };

  const handleLoginSubmit = async () => {
    if (isLoggingInRef.current || loading) return;
    if (!email.trim()) {
      setError('Please enter your email, phone number, or staff identifier.');
      safeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      safeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
      return;
    }

    isLoggingInRef.current = true;
    setLoading(true);
    setError('');
    setSuccessBanner('');

    try {
      const result = await loginWithCredentials(email.trim().toLowerCase(), password);
      if (!result || !result.success) {
        setError(result?.message || 'Invalid credentials. Please check your email and password.');
        safeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
      } else {
        safeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
      }
    } finally {
      isLoggingInRef.current = false;
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardAvoid}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            {
              paddingTop: Math.max(insets.top + 16, 28),
              paddingBottom: Math.max(insets.bottom + 36, 48),
            },
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          {/* Tactical Top Header + Theme Toggle */}
          <View style={styles.topBar}>
            <View style={styles.brandRow}>
              <View style={styles.brandIconBox}>
                <ShieldAlert size={26} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.brandTitle}>EVAC-ROUTE</Text>
                <View style={styles.brandMetaRow}>
                  <Text style={styles.brandCity}>ZAMBOANGA CITY</Text>
                  <View style={styles.brandDot} />
                  <Text style={styles.brandSub}>DRRM System</Text>
                </View>
              </View>
            </View>

            <TouchableOpacity
              onPress={() => {
                safeHaptic(() => Haptics.selectionAsync());
                toggleTheme();
              }}
              activeOpacity={0.75}
              style={[
                styles.themeToggleBtn,
                isDarkMode ? styles.themeToggleBtnDark : styles.themeToggleBtnLight,
              ]}
              accessibilityRole="button"
              accessibilityLabel={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {isDarkMode ? (
                <Sun size={20} color="#fbbf24" />
              ) : (
                <Moon size={20} color="#1e293b" />
              )}
            </TouchableOpacity>
          </View>

          {/* 1-Tap Emergency Escape Hatch (Always reachable in 1 tap under stress) */}
          <TouchableOpacity
            onPress={handleOfflineMap}
            activeOpacity={0.82}
            style={styles.offlineBannerBtn}
            accessibilityRole="button"
            accessibilityLabel="Open offline emergency map without signing in"
          >
            <View style={styles.offlineIconCircle}>
              <WifiOff size={20} color={isDarkMode ? '#f87171' : '#dc2626'} />
            </View>
            <View style={styles.offlineTextWrap}>
              <Text style={styles.offlineTitle}>OPEN OFFLINE EMERGENCY MAP</Text>
              <Text style={styles.offlineSubtitle}>No login required • Cached shelters &amp; safe routes</Text>
            </View>
            <ChevronRight size={20} color={isDarkMode ? '#fca5a5' : '#dc2626'} />
          </TouchableOpacity>

          {/* Session / Reset Banners */}
          {successBanner ? (
            <View style={[styles.noticeBanner, styles.noticeBannerSuccess]} accessibilityRole="alert">
              <CheckCircle2 size={18} color={isDarkMode ? '#34d399' : '#059669'} />
              <Text style={[styles.noticeText, styles.noticeTextSuccess]}>{successBanner}</Text>
            </View>
          ) : null}

          {sessionNotice ? (
            <View style={[styles.noticeBanner, styles.noticeBannerInfo]} accessibilityRole="alert">
              <AlertCircle size={18} color={isDarkMode ? '#fbbf24' : '#d97706'} />
              <Text style={[styles.noticeText, styles.noticeTextInfo]}>{sessionNotice}</Text>
            </View>
          ) : null}

          {/* Primary Sign-In Card */}
          <View style={styles.card}>
            <Text style={styles.cardHeading}>Sign In</Text>
            <Text style={styles.cardSubheading}>
              Access your household QR ID or LGU responder console.
            </Text>

            <View style={styles.formSection}>
              <Text
                style={styles.inputLabel}
                onPress={() => emailInputRef.current?.focus()}
              >
                Email or Phone Number
              </Text>
              <Pressable
                onPress={() => emailInputRef.current?.focus()}
                style={[styles.inputWrapper, isEmailFocused && styles.inputWrapperFocused]}
              >
                <Mail size={18} color={isEmailFocused ? colors.primary : colors.textMuted} />
                <TextInput
                  ref={emailInputRef}
                  style={styles.textInputField}
                  placeholder="name@example.com or 09..."
                  placeholderTextColor={colors.textMuted}
                  value={email}
                  onChangeText={(val) => {
                    setEmail(val);
                    setSelectedQuickRole(null);
                    if (error) setError('');
                  }}
                  onFocus={() => setIsEmailFocused(true)}
                  onBlur={() => setIsEmailFocused(false)}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="email"
                  textContentType="emailAddress"
                  returnKeyType="next"
                  onSubmitEditing={() => passwordInputRef.current?.focus()}
                  editable={!loading}
                  accessibilityLabel="Email or phone number"
                />
              </Pressable>

              <View style={styles.labelRow}>
                <Text
                  style={styles.inputLabel}
                  onPress={() => passwordInputRef.current?.focus()}
                >
                  Password
                </Text>
                <TouchableOpacity
                  onPress={() =>
                    navigation.navigate('ForgotPassword', {
                      initialEmail: email.includes('@') ? email.trim().toLowerCase() : '',
                    })
                  }
                  style={styles.forgotLinkBtn}
                  activeOpacity={0.7}
                  hitSlop={{ top: 8, bottom: 8, left: 10, right: 6 }}
                  accessibilityRole="button"
                  accessibilityLabel="Forgot password"
                >
                  <Text style={styles.forgotLinkText}>Forgot password?</Text>
                </TouchableOpacity>
              </View>

              <Pressable
                onPress={() => passwordInputRef.current?.focus()}
                style={[styles.inputWrapper, isPasswordFocused && styles.inputWrapperFocused]}
              >
                <Lock size={18} color={isPasswordFocused ? colors.primary : colors.textMuted} />
                <TextInput
                  ref={passwordInputRef}
                  style={styles.textInputField}
                  placeholder="Enter your password"
                  placeholderTextColor={colors.textMuted}
                  value={password}
                  onChangeText={(val) => {
                    setPassword(val);
                    setSelectedQuickRole(null);
                    if (error) setError('');
                  }}
                  onFocus={() => setIsPasswordFocused(true)}
                  onBlur={() => setIsPasswordFocused(false)}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="password"
                  textContentType="password"
                  importantForAutofill="yes"
                  returnKeyType="go"
                  onSubmitEditing={handleLoginSubmit}
                  editable={!loading}
                  accessibilityLabel="Password"
                />
                <TouchableOpacity
                  style={styles.eyeIconButton}
                  onPress={() => setShowPassword((prev) => !prev)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? (
                    <EyeOff size={18} color={colors.textSecondary} />
                  ) : (
                    <Eye size={18} color={colors.textSecondary} />
                  )}
                </TouchableOpacity>
              </Pressable>

              {error ? (
                <View style={styles.errorBox} accessibilityRole="alert">
                  <AlertCircle size={18} color={isDarkMode ? '#f87171' : '#dc2626'} />
                  <Text style={styles.errorText}>{error}</Text>
                </View>
              ) : null}

              <TouchableOpacity
                style={[styles.submitButton, loading && styles.submitButtonDisabled]}
                onPress={handleLoginSubmit}
                disabled={loading}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel="Sign in"
              >
                {loading ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <>
                    <LogIn size={18} color="#ffffff" />
                    <Text style={styles.submitButtonText}>SIGN IN</Text>
                  </>
                )}
              </TouchableOpacity>

              <View style={styles.registerPrompt}>
                <Text style={styles.registerPromptText}>Need to evacuate household?</Text>
                <TouchableOpacity
                  onPress={() => navigation.navigate('SetupProfile')}
                  activeOpacity={0.7}
                  style={styles.registerLinkBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Register household as IDP"
                >
                  <Text style={styles.registerLinkText}>Register Family ID</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>

          {/* Pattern A: Preserved Quick Action Users (Clean 2x3 Icon Card Grid Below Sign In) */}
          <View style={styles.quickSection}>
            <View style={styles.quickHeaderRow}>
              <Text style={styles.quickSectionTitle}>Quick Access Roles</Text>
              <Text style={styles.quickSectionHint}>Tap to fill credentials</Text>
            </View>

            <View style={styles.quickGrid}>
              {QUICK_ACCESS_ROLES.map((role) => {
                const IconComponent = role.icon;
                const isSelected = selectedQuickRole === role.key;
                const iconColor = isDarkMode ? role.darkColor : role.lightColor;
                const iconBg = isDarkMode ? role.darkBg : role.lightBg;

                return (
                  <TouchableOpacity
                    key={role.key}
                    activeOpacity={0.78}
                    onPress={() => handleQuickSelect(role)}
                    disabled={loading}
                    style={[styles.quickCard, isSelected && styles.quickCardSelected]}
                    accessibilityRole="button"
                    accessibilityLabel={`Quick fill ${role.label}, ${role.sublabel}`}
                  >
                    <View style={[styles.quickIconWrap, { backgroundColor: iconBg }]}>
                      <IconComponent size={18} color={iconColor} />
                    </View>
                    <View style={styles.quickCardTextWrap}>
                      <Text style={styles.quickCardTitle} numberOfLines={1}>
                        {role.label}
                      </Text>
                      <Text style={styles.quickCardSub} numberOfLines={1}>
                        {role.sublabel}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <Text style={styles.versionText}>{APP_FULL_VERSION}</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
