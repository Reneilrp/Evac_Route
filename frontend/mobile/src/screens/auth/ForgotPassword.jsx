import { useState, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  KeyboardAvoidingView,
  ScrollView,
  Platform,
  StyleSheet,
  Pressable,
} from 'react-native';
import { Mail, KeyRound, AlertCircle } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import api from '../../services/api';
import CustomHeader from '../../components/common/CustomHeader';
import PrimaryButton from '../../components/common/PrimaryButton';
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

export default function ForgotPassword({ navigation, route }) {
  const { colors, isDarkMode } = useTheme();
  const styles = useThemedStyles(getStyles);
  const insets = useSafeAreaInsets();
  const inputRef = useRef(null);

  const [email, setEmail] = useState(route?.params?.initialEmail || '');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSendCode = async () => {
    if (loading) return;
    const normalized = email.trim().toLowerCase();

    if (!normalized || !EMAIL_REGEX.test(normalized)) {
      setError('Please enter a valid email address.');
      safeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
      return;
    }

    setLoading(true);
    setError('');

    try {
      await api.post('/auth/forgot-password', { email: normalized });
      safeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
      navigation.navigate('ResetPassword', { email: normalized });
    } catch (err) {
      const msg =
        err?.response?.data?.message ||
        'Could not send reset code. Please check your internet connection and try again.';
      setError(msg);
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
        title="Reset Password"
        subtitle="Email verification code"
        onBack={() => navigation.goBack()}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom + 32, 48) },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.heroIconWrap}>
          <KeyRound size={32} color={colors.primary} />
        </View>

        <Text style={styles.title}>Forgot your password?</Text>
        <Text style={styles.subtitle}>
          Enter the email linked to your Evac-Route account. We&apos;ll send a 6-digit verification code via email to reset your password.
        </Text>

        <View style={styles.card}>
          <Text style={styles.label}>Account Email Address</Text>
          <Pressable
            onPress={() => inputRef.current?.focus()}
            style={[styles.inputRow, error && styles.inputRowError]}
          >
            <Mail size={18} color={colors.textMuted} />
            <TextInput
              ref={inputRef}
              style={styles.inputField}
              placeholder="name@example.com"
              placeholderTextColor={colors.textMuted}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              value={email}
              onChangeText={(val) => {
                setEmail(val);
                if (error) setError('');
              }}
              returnKeyType="send"
              onSubmitEditing={handleSendCode}
              editable={!loading}
              accessibilityLabel="Account email address"
            />
          </Pressable>

          {error ? (
            <View style={styles.errorBox} accessibilityRole="alert">
              <AlertCircle size={17} color={isDarkMode ? '#f87171' : '#dc2626'} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <View style={{ marginTop: spacing.lg }}>
            <PrimaryButton
              title={loading ? 'SENDING CODE...' : 'SEND 6-DIGIT CODE'}
              onPress={handleSendCode}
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
    paddingTop: spacing.xl,
  },
  heroIconWrap: {
    width: 64,
    height: 64,
    borderRadius: radii.xl,
    backgroundColor: isDarkMode ? 'rgba(56, 189, 248, 0.14)' : '#e0f2fe',
    borderWidth: 1.5,
    borderColor: isDarkMode ? 'rgba(56, 189, 248, 0.35)' : '#bae6fd',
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
  inputRowError: {
    borderColor: colors.danger,
  },
  inputField: {
    flex: 1,
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: '600',
    paddingVertical: 12,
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
