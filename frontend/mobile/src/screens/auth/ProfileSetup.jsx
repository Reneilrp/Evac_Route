import { useState, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import {
  Plus,
  Minus,
  User,
  Mail,
  Lock,
  Phone,
  Eye,
  EyeOff,
  AlertCircle,
  Footprints,
  Bike,
  Car,
} from 'lucide-react-native';
import * as SecureStore from 'expo-secure-store';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../context/AuthContext';
import api from '../../services/api';
import { useResidentStore } from '../../context/useResidentStore';
import PrimaryButton from '../../components/common/PrimaryButton';
import BarangayAutocomplete from '../../components/common/BarangayAutocomplete';
import CustomHeader from '../../components/common/CustomHeader';
import { useTheme, useThemedStyles } from '../../context/ThemeContext';
import { getStyles } from '../../styles/ProfileSetup.styles';

const TRANSPORT_OPTIONS = [
  { key: 'pedestrian', label: 'On Foot', icon: Footprints },
  { key: '2_wheel', label: 'Motorcycle', icon: Bike },
  { key: '4_wheel', label: '4-Wheel', icon: Car },
];

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PH_PHONE_REGEX = /^(\+?63|0)9\d{9}$/;

function getPasswordStrength(value) {
  if (!value) return { label: '', pct: '0%', color: '#64748b' };
  let score = 0;
  if (value.length >= 8) score += 1;
  if (/[A-Z]/.test(value) && /[a-z]/.test(value)) score += 1;
  if (/\d/.test(value)) score += 1;
  if (/[^A-Za-z0-9]/.test(value)) score += 1;

  if (score <= 1) return { label: 'Weak', pct: '33%', color: '#ef4444' };
  if (score <= 2) return { label: 'Fair', pct: '66%', color: '#f59e0b' };
  return { label: 'Strong', pct: '100%', color: '#10b981' };
}

const safeHaptic = (fn) => {
  try {
    fn?.();
  } catch (_err) {
    // No-op on unsupported environments
  }
};

export default function ProfileSetup({ navigation }) {
  const { colors, isDarkMode } = useTheme();
  const styles = useThemedStyles(getStyles);
  const insets = useSafeAreaInsets();
  const { login } = useAuth();
  const setProfileData = useResidentStore((state) => state.setProfileData);

  const [step, setStep] = useState(1);

  // Step 1: Account Credentials
  const [firstName, setFirstName] = useState('');
  const [middleName, setMiddleName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [contact, setContact] = useState('');

  // Step 2: Household Profile
  const [barangay, setBarangay] = useState('');
  const [headcount, setHeadcount] = useState(1);
  const [headSex, setHeadSex] = useState('unspecified');
  const [maleCount, setMaleCount] = useState(0);
  const [femaleCount, setFemaleCount] = useState(0);
  const [pwdCount, setPwdCount] = useState(0);
  const [seniorCount, setSeniorCount] = useState(0);
  const [infantCount, setInfantCount] = useState(0);
  const [pregnantLactatingCount, setPregnantLactatingCount] = useState(0);
  const [transportationMode, setTransportationMode] = useState('pedestrian');

  // Errors & submission state
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [loading, setLoading] = useState(false);
  const isRegisteringRef = useRef(false);

  // Refs for keyboard next chaining
  const middleNameRef = useRef(null);
  const lastNameRef = useRef(null);
  const emailRef = useRef(null);
  const phoneRef = useRef(null);
  const passwordRef = useRef(null);
  const confirmPasswordRef = useRef(null);

  const clearFieldError = (key) => {
    if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
    if (serverError) setServerError('');
  };

  const validateStepOne = () => {
    const errors = {};
    const trimmedEmail = email.trim().toLowerCase();
    const cleanedPhone = contact.replace(/[\s-]/g, '');

    if (!firstName.trim()) errors.firstName = 'First name is required.';
    if (!lastName.trim()) errors.lastName = 'Last name is required.';

    if (!trimmedEmail) {
      errors.email = 'Email is required so you can verify and recover your account.';
    } else if (!EMAIL_REGEX.test(trimmedEmail)) {
      errors.email = 'Please enter a valid email address.';
    }

    if (!cleanedPhone) {
      errors.contact = 'Mobile number is required.';
    } else if (!PH_PHONE_REGEX.test(cleanedPhone)) {
      errors.contact = 'Enter a valid PH mobile number (e.g. 09171234567).';
    }

    if (!password) {
      errors.password = 'Create a password (at least 8 characters).';
    } else if (password.length < 8) {
      errors.password = 'Password must be at least 8 characters long.';
    }

    if (password !== confirmPassword) {
      errors.confirmPassword = 'Passwords do not match.';
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      safeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
      return false;
    }
    return true;
  };

  const handleNextStep = () => {
    if (validateStepOne()) {
      safeHaptic(() => Haptics.selectionAsync());
      setStep(2);
    }
  };

  const handleRegister = async () => {
    if (isRegisteringRef.current || loading) return;

    if (!barangay.trim()) {
      setFieldErrors({ barangay: 'Please select or enter your Barangay.' });
      safeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
      return;
    }

    if (maleCount + femaleCount > headcount) {
      setFieldErrors({ demographics: `Male (${maleCount}) + Female (${femaleCount}) cannot exceed total family members (${headcount}).` });
      safeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
      return;
    }

    if (Math.max(pwdCount, seniorCount, infantCount, pregnantLactatingCount) > headcount) {
      setFieldErrors({ demographics: `Vulnerability counts cannot exceed total family members (${headcount}).` });
      safeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
      return;
    }

    const fullName = [firstName.trim(), middleName.trim(), lastName.trim()]
      .filter(Boolean)
      .join(' ');
    const normalizedEmail = email.trim().toLowerCase();
    const cleanedPhone = contact.replace(/[\s-]/g, '');

    isRegisteringRef.current = true;
    setLoading(true);
    setServerError('');

    try {
      const response = await api.post('/register/family', {
        name: fullName,
        email: normalizedEmail,
        password,
        barangay: barangay.trim(),
        headcount,
        head_sex: headSex,
        male_count: maleCount,
        female_count: femaleCount,
        pwd_count: pwdCount,
        senior_count: seniorCount,
        infant_count: infantCount,
        pregnant_lactating_count: pregnantLactatingCount,
        contact_number: cleanedPhone,
        transportation_mode: transportationMode,
      });

      const {
        access_token,
        qr_code_hash,
        user,
        family,
        requires_email_verification,
      } = response.data;

      const registeredUser = {
        ...(user || {}),
        family_profile: family || {
          barangay: barangay.trim(),
          headcount,
          contact_number: cleanedPhone,
          transportation_mode: transportationMode,
          qr_code_hash,
        },
      };

      await SecureStore.setItemAsync('auth_token', access_token);

      setProfileData(
        {
          id: family?.id || user?.id,
          user_id: user?.id,
          family_profile_id: family?.id || null,
          name: fullName,
          barangay: barangay.trim(),
          headcount,
          head_sex: family?.head_sex ?? headSex,
          male_count: family?.male_count ?? maleCount,
          female_count: family?.female_count ?? femaleCount,
          pwd_count: family?.pwd_count ?? pwdCount,
          senior_count: family?.senior_count ?? seniorCount,
          infant_count: family?.infant_count ?? infantCount,
          pregnant_lactating_count: family?.pregnant_lactating_count ?? pregnantLactatingCount,
          contact_number: cleanedPhone,
          transportation_mode: transportationMode,
        },
        qr_code_hash
      );

      safeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));

      // Sync auth state; triggers optional VerifyEmail screen with Emergency Bypass
      await login(registeredUser, {
        requireEmailVerification: Boolean(requires_email_verification),
      });
    } catch (error) {
      const validationErrors = error?.response?.data?.errors;
      if (validationErrors) {
        const mapped = {};
        if (validationErrors.email?.[0]) mapped.email = validationErrors.email[0];
        if (validationErrors.contact_number?.[0]) mapped.contact = validationErrors.contact_number[0];
        if (validationErrors.password?.[0]) mapped.password = validationErrors.password[0];
        if (validationErrors.barangay?.[0]) mapped.barangay = validationErrors.barangay[0];

        if (mapped.email || mapped.contact || mapped.password) {
          setFieldErrors(mapped);
          setStep(1);
        } else {
          setFieldErrors(mapped);
        }
      }

      const serverMsg =
        error?.response?.data?.message ||
        error?.message ||
        'Connection error. Please check your network and try again.';
      setServerError(serverMsg);
      safeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
    } finally {
      isRegisteringRef.current = false;
      setLoading(false);
    }
  };

  const strength = getPasswordStrength(password);

  const renderFieldError = (msg) =>
    msg ? (
      <View style={styles.fieldErrorRow}>
        <AlertCircle size={14} color={isDarkMode ? '#f87171' : '#dc2626'} />
        <Text style={styles.fieldErrorText}>{msg}</Text>
      </View>
    ) : null;

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
    >
      <CustomHeader
        title="Register your family"
        subtitle="Create your family evacuation pass"
        onBack={() => (step === 2 ? setStep(1) : navigation?.goBack?.())}
      />

      {/* Step Progress Indicator */}
      <View style={styles.stepBarWrap}>
        <View style={styles.stepPillsRow}>
          <View style={[styles.stepPill, styles.stepPillActive]} />
          <View style={[styles.stepPill, step === 2 && styles.stepPillActive]} />
        </View>
        <View style={styles.stepMetaRow}>
          <Text style={styles.stepTitle}>
            {step === 1 ? 'Your Account Details' : 'Your Family Details'}
          </Text>
          <Text style={styles.stepCount}>Step {step} of 2</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom + 44, 60) },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        {serverError ? (
          <View style={styles.serverErrorBox} accessibilityRole="alert">
            <AlertCircle size={18} color={isDarkMode ? '#f87171' : '#dc2626'} />
            <Text style={styles.serverErrorText}>{serverError}</Text>
          </View>
        ) : null}

        {step === 1 ? (
          <View style={styles.sectionCard}>
            <Text style={styles.sectionHint}>
              Add your email so you can recover your family QR pass if you lose or switch phones.
            </Text>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>First Name *</Text>
              <View style={[styles.inputRow, fieldErrors.firstName && styles.inputRowError]}>
                <User size={18} color={colors.textMuted} />
                <TextInput
                  style={styles.inputField}
                  placeholder="Juan"
                  placeholderTextColor={colors.textMuted}
                  value={firstName}
                  onChangeText={(val) => {
                    setFirstName(val);
                    clearFieldError('firstName');
                  }}
                  returnKeyType="next"
                  onSubmitEditing={() => middleNameRef.current?.focus()}
                />
              </View>
              {renderFieldError(fieldErrors.firstName)}
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Middle Name (Optional)</Text>
              <View style={styles.inputRow}>
                <User size={18} color={colors.textMuted} />
                <TextInput
                  ref={middleNameRef}
                  style={styles.inputField}
                  placeholder="Santos"
                  placeholderTextColor={colors.textMuted}
                  value={middleName}
                  onChangeText={setMiddleName}
                  returnKeyType="next"
                  onSubmitEditing={() => lastNameRef.current?.focus()}
                />
              </View>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Last Name *</Text>
              <View style={[styles.inputRow, fieldErrors.lastName && styles.inputRowError]}>
                <User size={18} color={colors.textMuted} />
                <TextInput
                  ref={lastNameRef}
                  style={styles.inputField}
                  placeholder="Dela Cruz"
                  placeholderTextColor={colors.textMuted}
                  value={lastName}
                  onChangeText={(val) => {
                    setLastName(val);
                    clearFieldError('lastName');
                  }}
                  returnKeyType="next"
                  onSubmitEditing={() => emailRef.current?.focus()}
                />
              </View>
              {renderFieldError(fieldErrors.lastName)}
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Email Address *</Text>
              <View style={[styles.inputRow, fieldErrors.email && styles.inputRowError]}>
                <Mail size={18} color={colors.textMuted} />
                <TextInput
                  ref={emailRef}
                  style={styles.inputField}
                  placeholder="juan.delacruz@email.com"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="email"
                  value={email}
                  onChangeText={(val) => {
                    setEmail(val);
                    clearFieldError('email');
                  }}
                  returnKeyType="next"
                  onSubmitEditing={() => phoneRef.current?.focus()}
                />
              </View>
              {renderFieldError(fieldErrors.email)}
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Mobile Number *</Text>
              <View style={[styles.inputRow, fieldErrors.contact && styles.inputRowError]}>
                <Phone size={18} color={colors.textMuted} />
                <TextInput
                  ref={phoneRef}
                  style={styles.inputField}
                  placeholder="09171234567"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="phone-pad"
                  value={contact}
                  onChangeText={(val) => {
                    setContact(val);
                    clearFieldError('contact');
                  }}
                  returnKeyType="next"
                  onSubmitEditing={() => passwordRef.current?.focus()}
                />
              </View>
              {renderFieldError(fieldErrors.contact)}
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Password (min. 8 characters) *</Text>
              <View style={[styles.inputRow, fieldErrors.password && styles.inputRowError]}>
                <Lock size={18} color={colors.textMuted} />
                <TextInput
                  ref={passwordRef}
                  style={styles.inputField}
                  placeholder="Create a strong password"
                  placeholderTextColor={colors.textMuted}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  value={password}
                  onChangeText={(val) => {
                    setPassword(val);
                    clearFieldError('password');
                  }}
                  returnKeyType="next"
                  onSubmitEditing={() => confirmPasswordRef.current?.focus()}
                />
                <TouchableOpacity
                  style={styles.eyeBtn}
                  onPress={() => setShowPassword((prev) => !prev)}
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? (
                    <EyeOff size={18} color={colors.textSecondary} />
                  ) : (
                    <Eye size={18} color={colors.textSecondary} />
                  )}
                </TouchableOpacity>
              </View>
              {password.length > 0 ? (
                <View style={styles.strengthRow}>
                  <View style={styles.strengthBarTrack}>
                    <View
                      style={[
                        styles.strengthBarFill,
                        { width: strength.pct, backgroundColor: strength.color },
                      ]}
                    />
                  </View>
                  <Text style={[styles.strengthLabel, { color: strength.color }]}>
                    {strength.label}
                  </Text>
                </View>
              ) : null}
              {renderFieldError(fieldErrors.password)}
            </View>

            <View style={[styles.inputGroup, { marginBottom: 4 }]}>
              <Text style={styles.label}>Confirm Password *</Text>
              <View style={[styles.inputRow, fieldErrors.confirmPassword && styles.inputRowError]}>
                <Lock size={18} color={colors.textMuted} />
                <TextInput
                  ref={confirmPasswordRef}
                  style={styles.inputField}
                  placeholder="Re-enter your password"
                  placeholderTextColor={colors.textMuted}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  value={confirmPassword}
                  onChangeText={(val) => {
                    setConfirmPassword(val);
                    clearFieldError('confirmPassword');
                  }}
                  returnKeyType="done"
                  onSubmitEditing={handleNextStep}
                />
              </View>
              {renderFieldError(fieldErrors.confirmPassword)}
            </View>
          </View>
        ) : (
          <View style={styles.sectionCard}>
            <Text style={styles.sectionHint}>
              Helps evacuation centers prepare enough food and water and guide your family along the safest route.
            </Text>

            <View style={[styles.inputGroup, { zIndex: 5000, elevation: 15 }]}>
              <Text style={styles.label}>Barangay (Zamboanga City) *</Text>
              <BarangayAutocomplete
                value={barangay}
                onChangeText={(val) => {
                  setBarangay(val);
                  clearFieldError('barangay');
                }}
                placeholder="Search Barangay (e.g. Tetuan)"
              />
              {renderFieldError(fieldErrors.barangay)}
            </View>

            <View style={[styles.counterBox, { zIndex: 1, elevation: 1 }]}>
              <Text style={styles.counterLabel}>Number of Family Members</Text>
              <View style={styles.counterRow}>
                <TouchableOpacity
                  onPress={() => {
                    safeHaptic(() => Haptics.selectionAsync());
                    setHeadcount((prev) => Math.max(1, prev - 1));
                  }}
                  style={[styles.circleBtn, styles.circleBtnMinus]}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel="Decrease number of family members"
                >
                  <Minus size={26} color={colors.textPrimary} />
                </TouchableOpacity>

                <Text style={styles.counterNumber}>{headcount}</Text>

                <TouchableOpacity
                  onPress={() => {
                    safeHaptic(() => Haptics.selectionAsync());
                    setHeadcount((prev) => Math.min(50, prev + 1));
                  }}
                  style={[styles.circleBtn, styles.circleBtnPlus]}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel="Increase number of family members"
                >
                  <Plus size={26} color="#ffffff" />
                </TouchableOpacity>
              </View>
              <Text style={styles.helperText}>
                Helps shelters prepare enough food, water, and space for everyone in your family.
              </Text>
            </View>

            {/* Disaggregated Household Profiling (Sex & PWD/Vulnerability) */}
            <View style={[styles.inputGroup, { marginTop: 6 }]}>
              <Text style={styles.label}>Household Head Sex</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                {[
                  { id: 'male', label: 'Male' },
                  { id: 'female', label: 'Female' },
                  { id: 'unspecified', label: 'Prefer not to say' },
                ].map((opt) => {
                  const active = headSex === opt.id;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      onPress={() => {
                        safeHaptic(() => Haptics.selectionAsync());
                        setHeadSex(opt.id);
                      }}
                      style={{
                        flex: 1,
                        paddingVertical: 10,
                        borderRadius: 12,
                        borderWidth: 1.5,
                        borderColor: active ? colors.primary : colors.border,
                        backgroundColor: active ? colors.primaryGlow : colors.surfaceElevated,
                        alignItems: 'center',
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`Head of household sex: ${opt.label}`}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: active ? colors.primary : colors.textSecondary }}>
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.label}>Household Breakdown (Male / Female / PWD / Priority)</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {[
                  { label: 'Male', value: maleCount, set: setMaleCount, max: Math.max(0, headcount - femaleCount) },
                  { label: 'Female', value: femaleCount, set: setFemaleCount, max: Math.max(0, headcount - maleCount) },
                  { label: 'PWD', value: pwdCount, set: setPwdCount, max: headcount },
                  { label: 'Senior (60+)', value: seniorCount, set: setSeniorCount, max: headcount },
                  { label: 'Infant (0–2)', value: infantCount, set: setInfantCount, max: headcount },
                  { label: 'Pregnant/Lact.', value: pregnantLactatingCount, set: setPregnantLactatingCount, max: headcount },
                ].map((item) => (
                  <View
                    key={item.label}
                    style={{
                      width: '48%',
                      backgroundColor: colors.surfaceElevated,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: colors.border,
                      padding: 10,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textSecondary, marginBottom: 6 }}>
                      {item.label}
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <TouchableOpacity
                        onPress={() => {
                          clearFieldError('demographics');
                          item.set((prev) => Math.max(0, prev - 1));
                        }}
                        style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}
                        accessibilityRole="button"
                        accessibilityLabel={`Decrease ${item.label} count`}
                      >
                        <Minus size={18} color={colors.textPrimary} />
                      </TouchableOpacity>
                      <Text style={{ fontSize: 16, fontWeight: '900', color: colors.textPrimary }}>{item.value}</Text>
                      <TouchableOpacity
                        onPress={() => {
                          clearFieldError('demographics');
                          item.set((prev) => Math.min(item.max, prev + 1));
                        }}
                        style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}
                        accessibilityRole="button"
                        accessibilityLabel={`Increase ${item.label} count`}
                      >
                        <Plus size={18} color="#ffffff" />
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}
              </View>
              {renderFieldError(fieldErrors.demographics)}
            </View>

            <View style={[styles.inputGroup, { marginBottom: 4 }]}>
              <Text style={styles.label}>How will your family evacuate?</Text>
              <View style={styles.transportGrid}>
                {TRANSPORT_OPTIONS.map((opt) => {
                  const IconComp = opt.icon;
                  const active = transportationMode === opt.key;
                  return (
                    <TouchableOpacity
                      key={opt.key}
                      onPress={() => {
                        safeHaptic(() => Haptics.selectionAsync());
                        setTransportationMode(opt.key);
                      }}
                      activeOpacity={0.78}
                      style={[styles.transportCard, active && styles.transportCardActive]}
                      accessibilityRole="button"
                      accessibilityLabel={`Select ${opt.label} evacuation mode`}
                    >
                      <IconComp
                        size={22}
                        color={active ? colors.primary : colors.textSecondary}
                      />
                      <Text
                        style={[
                          styles.transportLabel,
                          active && styles.transportLabelActive,
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          </View>
        )}

        {step === 1 ? (
          <PrimaryButton
            title="NEXT: FAMILY DETAILS"
            onPress={handleNextStep}
            variant="primary"
            size="large"
          />
        ) : (
          <View style={styles.actionRow}>
            <TouchableOpacity
              onPress={() => setStep(1)}
              disabled={loading}
              style={styles.backStepBtn}
              accessibilityRole="button"
              accessibilityLabel="Back to account step"
            >
              <Text style={styles.backStepText}>Back</Text>
            </TouchableOpacity>

            <View style={styles.primaryStepWrap}>
              <PrimaryButton
                title={loading ? 'REGISTERING...' : 'REGISTER & GET FAMILY QR'}
                onPress={handleRegister}
                loading={loading}
                disabled={loading}
                variant="primary"
                size="large"
              />
            </View>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
