import { useState, useEffect, useRef } from 'react';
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
import { Lock, Eye, EyeOff, AlertCircle, CheckCircle2, RefreshCw } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import api from '../../services/api';
import CustomHeader from '../../components/common/CustomHeader';
import PrimaryButton from '../../components/common/PrimaryButton';
import OtpCodeInput from '../../components/auth/OtpCodeInput';
import { useTheme, useThemedStyles } from '../../context/ThemeContext';
import { spacing, radii } from '../../styles/theme';

const safeHaptic = (fn) => {
  try {
    fn?.();
  } catch (_err) {
    // No-op
  }
};

export default function ResetPassword({ navigation, route }) {
  const { colors, isDarkMode } = useTheme();
  const styles = useThemedStyles(getStyles);
  const insets = useSafeAreaInsets();
  const email = route?.params?.email || '';

  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(60);

  const confirmRef = useRef(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleResend = async () => {
    if (cooldown > 0 || resending || !email) return;
    setResending(true);
    setError('');
    setInfoMessage('');

    try {
      await api.post('/auth/forgot-password', { email });
      setCooldown(60);
      setInfoMessage('A fresh 6-digit reset code has been sent to your email.');
      safeHaptic(() => Haptics.selectionAsync());
    } catch (err) {
      const retryAfter = err?.response?.data?.retry_after;
      if (retryAfter) setCooldown(Number(retryAfter));
      setError(err?.response?.data?.message || 'Unable to resend code right now.');
    } finally {
      setResending(false);
    }
  };

  const handleResetSubmit = async () => {
    if (loading) return;

    if (code.length !== 6) {
      setError('Please enter the full 6-digit code from your email.');
      safeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
      return;
    }
    if (password.length < 8) {
      setError('New password must be at least 8 characters long.');
      safeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      safeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
      return;
    }

    setLoading(true);
    setError('');
    setInfoMessage('');

    try {
      await api.post('/auth/reset-password', {
        email,
        code,
        password,
        password_confirmation: confirmPassword,
      });

      safeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
      navigation.reset({
        index: 0,
        routes: [
          {
            name: 'Login',
            params: {
              prefillEmail: email,
              resetSuccess: 'Password updated! Sign in with your new password.',
            },
          },
        ],
      });
    } catch (err) {
      const serverMsg =
        err?.response?.data?.message ||
        'Reset failed. Double-check your code and try again.';
      setError(serverMsg);
      safeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <CustomHeader
        title="Create New Password"
        subtitle="Enter the 6-digit code"
        onBack={() => navigation.goBack()}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom + 36, 52) },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.title}>Check your inbox</Text>
        <Text style={styles.subtitle}>
          We sent a 6-digit code to <Text style={styles.emailHighlight}>{email}</Text> if it matches an account. The code expires in 10 minutes.
        </Text>

        <View style={styles.card}>
          <Text style={styles.label}>6-Digit Verification Code</Text>
          <OtpCodeInput
            value={code}
            onChange={(val) => {
              setCode(val);
              if (error) setError('');
            }}
            disabled={loading}
            hasError={Boolean(error && code.length < 6)}
          />

          <View style={styles.resendRow}>
            <Text style={styles.resendHint}>Didn&apos;t receive the email?</Text>
            <TouchableOpacity
              onPress={handleResend}
              disabled={cooldown > 0 || resending}
              style={styles.resendBtn}
              accessibilityRole="button"
              accessibilityLabel="Resend password reset code"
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
                {resending
                  ? 'Sending...'
                  : cooldown > 0
                  ? `Resend in ${cooldown}s`
                  : 'Resend Code'}
              </Text>
            </TouchableOpacity>
          </View>

          {infoMessage ? (
            <View style={styles.infoBox}>
              <CheckCircle2 size={16} color={isDarkMode ? '#34d399' : '#059669'} />
              <Text style={styles.infoText}>{infoMessage}</Text>
            </View>
          ) : null}

          <View style={styles.divider} />

          <Text style={styles.label}>New Password (min. 8 characters)</Text>
          <View style={styles.inputRow}>
            <Lock size={18} color={colors.textMuted} />
            <TextInput
              style={styles.inputField}
              placeholder="Create a new password"
              placeholderTextColor={colors.textMuted}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              value={password}
              onChangeText={(val) => {
                setPassword(val);
                if (error) setError('');
              }}
              returnKeyType="next"
              onSubmitEditing={() => confirmRef.current?.focus()}
              editable={!loading}
            />
            <TouchableOpacity
              onPress={() => setShowPassword((prev) => !prev)}
              style={styles.eyeBtn}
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

          <Text style={[styles.label, { marginTop: spacing.md }]}>Confirm New Password</Text>
          <View style={styles.inputRow}>
            <Lock size={18} color={colors.textMuted} />
            <TextInput
              ref={confirmRef}
              style={styles.inputField}
              placeholder="Re-enter new password"
              placeholderTextColor={colors.textMuted}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              value={confirmPassword}
              onChangeText={(val) => {
                setConfirmPassword(val);
                if (error) setError('');
              }}
              returnKeyType="done"
              onSubmitEditing={handleResetSubmit}
              editable={!loading}
            />
          </View>

          {error ? (
            <View style={styles.errorBox} accessibilityRole="alert">
              <AlertCircle size={17} color={isDarkMode ? '#f87171' : '#dc2626'} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <View style={{ marginTop: spacing.lg }}>
            <PrimaryButton
              title={loading ? 'SAVING PASSWORD...' : 'SAVE NEW PASSWORD'}
              onPress={handleResetSubmit}
              loading={loading}
              disabled={loading}
              variant="primary"
              size="large"
            />
          </View>
        </View>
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
  title: {
    fontSize: 22,
    fontWeight: '900',
    color: colors.textPrimary,
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.textSecondary,
    lineHeight: 21,
    marginBottom: spacing.lg,
  },
  emailHighlight: {
    color: colors.textPrimary,
    fontWeight: '800',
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
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: spacing.lg,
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
  eyeBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -8,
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
});
