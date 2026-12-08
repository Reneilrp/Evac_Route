import { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  ScrollView,
  Platform,
  StyleSheet,
} from 'react-native';
import {
  MailCheck,
  Mail,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  MapPin,
} from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import CustomHeader from '../../components/common/CustomHeader';
import PrimaryButton from '../../components/common/PrimaryButton';
import OtpCodeInput from '../../components/auth/OtpCodeInput';
import { useTheme, useThemedStyles } from '../../context/ThemeContext';
import { spacing, radii } from '../../styles/theme';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const safeHaptic = (fn) => {
  try {
    fn?.();
  } catch (_err) {
    // No-op
  }
};

export default function VerifyEmail({ navigation, route }) {
  const { user, updateUser, dismissEmailVerification } = useAuth();
  const { colors, isDarkMode } = useTheme();
  const styles = useThemedStyles(getStyles);
  const insets = useSafeAreaInsets();

  const isLegacyLocalEmail = String(user?.email || '').toLowerCase().endsWith('@evacroute.local');
  const fromRegistration = Boolean(route?.params?.fromRegistration);

  const [emailInput, setEmailInput] = useState(isLegacyLocalEmail ? '' : user?.email || '');
  const [codeSent, setCodeSent] = useState(fromRegistration && !isLegacyLocalEmail);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState(
    fromRegistration && !isLegacyLocalEmail
      ? `We sent a 6-digit verification code to ${user?.email}.`
      : ''
  );
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [cooldown, setCooldown] = useState(fromRegistration ? 60 : 0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleSendCode = async () => {
    if (sending || cooldown > 0) return;
    const normalized = emailInput.trim().toLowerCase();

    if (!normalized || !EMAIL_REGEX.test(normalized)) {
      setError('Please enter a valid personal email address.');
      safeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
      return;
    }

    setSending(true);
    setError('');
    setInfoMessage('');

    try {
      const res = await api.post('/auth/email/send-otp', { email: normalized });
      if (res.data?.status === 'already_verified') {
        if (res.data?.user) await updateUser(res.data.user);
        dismissEmailVerification();
        navigation.goBack();
        return;
      }

      if (user && normalized !== user.email) {
        await updateUser({ ...user, email: normalized, email_verified_at: null });
      }
      setCodeSent(true);
      setCooldown(60);
      setInfoMessage(`Verification code sent to ${normalized}.`);
      safeHaptic(() => Haptics.selectionAsync());
    } catch (err) {
      const retryAfter = err?.response?.data?.retry_after;
      if (retryAfter) setCooldown(Number(retryAfter));
      setError(err?.response?.data?.message || 'Unable to send verification code right now.');
      safeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
    } finally {
      setSending(false);
    }
  };

  const handleVerifyCode = async () => {
    if (loading) return;
    if (code.length !== 6) {
      setError('Enter the 6-digit verification code from your email.');
      safeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
      return;
    }

    setLoading(true);
    setError('');

    try {
      const res = await api.post('/auth/email/verify-otp', { code });
      if (res.data?.user) {
        await updateUser(res.data.user);
      }
      safeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
      dismissEmailVerification();
      if (navigation.canGoBack()) {
        navigation.goBack();
      }
    } catch (err) {
      setError(err?.response?.data?.message || 'Verification failed. Please check your code.');
      safeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
    } finally {
      setLoading(false);
    }
  };

  const handleEmergencyBypass = () => {
    safeHaptic(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
    dismissEmailVerification();
    if (navigation.canGoBack()) {
      navigation.goBack();
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <CustomHeader
        title="Verify Email"
        subtitle="Protect & recover your Family ID"
        onBack={handleEmergencyBypass}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom + 36, 52) },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.heroIconWrap}>
          <MailCheck size={32} color={isDarkMode ? '#34d399' : '#059669'} />
        </View>

        <Text style={styles.title}>Verify your email address</Text>
        <Text style={styles.subtitle}>
          Verifying ensures you can recover your household QR code and sign in from another device if your phone is lost during an evacuation.
        </Text>

        <View style={styles.card}>
          {(isLegacyLocalEmail || !codeSent) ? (
            <>
              <Text style={styles.label}>Personal Email Address</Text>
              <View style={styles.inputRow}>
                <Mail size={18} color={colors.textMuted} />
                <TextInput
                  style={styles.inputField}
                  placeholder="name@example.com"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  value={emailInput}
                  onChangeText={(val) => {
                    setEmailInput(val);
                    if (error) setError('');
                  }}
                  editable={!sending}
                />
              </View>

              <View style={{ marginTop: spacing.md }}>
                <PrimaryButton
                  title={sending ? 'SENDING CODE...' : 'SEND VERIFICATION CODE'}
                  onPress={handleSendCode}
                  loading={sending}
                  disabled={sending || cooldown > 0}
                  variant="primary"
                  size="large"
                />
              </View>
            </>
          ) : null}

          {codeSent ? (
            <>
              <Text style={[styles.label, isLegacyLocalEmail && { marginTop: spacing.lg }]}>
                Enter 6-Digit Code
              </Text>
              <OtpCodeInput
                value={code}
                onChange={(val) => {
                  setCode(val);
                  if (error) setError('');
                }}
                disabled={loading}
                hasError={Boolean(error)}
              />

              <View style={styles.resendRow}>
                <Text style={styles.resendHint}>Check Spam/Updates too</Text>
                <TouchableOpacity
                  onPress={handleSendCode}
                  disabled={cooldown > 0 || sending}
                  style={styles.resendBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Resend email verification code"
                >
                  <RefreshCw
                    size={14}
                    color={cooldown > 0 ? colors.textMuted : colors.primary}
                  />
                  <Text
                    style={[
                      styles.resendBtnText,
                      cooldown > 0 && styles.resendBtnTextDisabled,
                    ]}
                  >
                    {sending
                      ? 'Sending...'
                      : cooldown > 0
                      ? `Resend in ${cooldown}s`
                      : 'Resend Code'}
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={{ marginTop: spacing.lg }}>
                <PrimaryButton
                  title={loading ? 'VERIFYING...' : 'VERIFY EMAIL'}
                  onPress={handleVerifyCode}
                  loading={loading}
                  disabled={loading}
                  variant="success"
                  size="large"
                />
              </View>
            </>
          ) : null}

          {infoMessage ? (
            <View style={styles.infoBox}>
              <CheckCircle2 size={16} color={isDarkMode ? '#34d399' : '#059669'} />
              <Text style={styles.infoText}>{infoMessage}</Text>
            </View>
          ) : null}

          {error ? (
            <View style={styles.errorBox} accessibilityRole="alert">
              <AlertCircle size={17} color={isDarkMode ? '#f87171' : '#dc2626'} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}
        </View>

        {/* DRRM Emergency Bypass — Never block evacuees waiting on email */}
        <TouchableOpacity
          onPress={handleEmergencyBypass}
          activeOpacity={0.8}
          style={styles.bypassBtn}
          accessibilityRole="button"
          accessibilityLabel="Verify later and open evacuation map immediately"
        >
          <MapPin size={18} color={colors.textPrimary} />
          <Text style={styles.bypassBtnText}>VERIFY LATER — OPEN EVACUATION MAP</Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const getStyles = (colors, isDarkMode) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
  },
  heroIconWrap: {
    width: 64,
    height: 64,
    borderRadius: radii.xl,
    backgroundColor: isDarkMode ? 'rgba(16, 185, 129, 0.14)' : '#ecfdf5',
    borderWidth: 1.5,
    borderColor: isDarkMode ? 'rgba(52, 211, 153, 0.35)' : '#6ee7b7',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  title: {
    fontSize: 22,
    fontWeight: '900',
    color: colors.textPrimary,
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.textSecondary,
    lineHeight: 21,
    marginBottom: spacing.xl,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: radii['2xl'],
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 8,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    backgroundColor: colors.inputBg,
    borderRadius: radii.lg,
    borderWidth: 1.5,
    borderColor: colors.inputBorder,
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
  },
  inputField: {
    flex: 1,
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: '600',
    paddingVertical: 12,
  },
  resendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.md,
  },
  resendHint: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.textMuted,
  },
  resendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 40,
    paddingHorizontal: 6,
  },
  resendBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.primary,
  },
  resendBtnTextDisabled: {
    color: colors.textMuted,
  },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: isDarkMode ? 'rgba(16, 185, 129, 0.14)' : '#ecfdf5',
    borderWidth: 1,
    borderColor: isDarkMode ? 'rgba(16, 185, 129, 0.4)' : '#6ee7b7',
    borderRadius: radii.lg,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  infoText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '700',
    color: isDarkMode ? '#a7f3d0' : '#065f46',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: isDarkMode ? 'rgba(220, 38, 38, 0.18)' : '#fef2f2',
    borderWidth: 1,
    borderColor: isDarkMode ? '#ef4444' : '#fca5a5',
    borderRadius: radii.lg,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: isDarkMode ? '#fecaca' : '#991b1b',
  },
  bypassBtn: {
    marginTop: spacing.lg,
    minHeight: 54,
    borderRadius: radii.xl,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.card,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.base,
  },
  bypassBtnText: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
});
