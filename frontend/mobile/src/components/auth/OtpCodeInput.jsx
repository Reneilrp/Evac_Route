import { useRef } from 'react';
import { View, TextInput, StyleSheet } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { radii } from '../../styles/theme';

const DIGITS = 6;

/**
 * 6-box high-contrast OTP input supporting paste, auto-advance, and backspace jump.
 */
export default function OtpCodeInput({ value = '', onChange, disabled = false, hasError = false }) {
  const { colors, isDarkMode } = useTheme();
  const inputRefs = useRef([]);

  const sanitized = String(value).replace(/\D/g, '').slice(0, DIGITS);
  const chars = Array.from({ length: DIGITS }, (_, i) => sanitized[i] || '');

  const handleChangeText = (text, index) => {
    const cleaned = text.replace(/\D/g, '');

    // Handle paste of full/partial code into any box
    if (cleaned.length > 1) {
      const next = cleaned.slice(0, DIGITS);
      onChange?.(next);
      const focusIdx = Math.min(next.length, DIGITS - 1);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    const nextChars = [...chars];
    nextChars[index] = cleaned;
    const nextValue = nextChars.join('');
    onChange?.(nextValue);

    if (cleaned && index < DIGITS - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyPress = (e, index) => {
    if (e.nativeEvent.key === 'Backspace' && !chars[index] && index > 0) {
      const nextChars = [...chars];
      nextChars[index - 1] = '';
      onChange?.(nextChars.join(''));
      inputRefs.current[index - 1]?.focus();
    }
  };

  return (
    <View style={styles.row}>
      {chars.map((char, index) => {
        const isFilled = Boolean(char);
        return (
          <TextInput
            key={index}
            ref={(el) => {
              inputRefs.current[index] = el;
            }}
            value={char}
            onChangeText={(text) => handleChangeText(text, index)}
            onKeyPress={(e) => handleKeyPress(e, index)}
            keyboardType="number-pad"
            maxLength={DIGITS}
            editable={!disabled}
            selectTextOnFocus
            textContentType="oneTimeCode"
            autoComplete="sms-otp"
            accessibilityLabel={`Verification code digit ${index + 1} of ${DIGITS}`}
            style={[
              styles.box,
              {
                backgroundColor: colors.inputBg,
                color: colors.textPrimary,
                borderColor: hasError
                  ? colors.danger
                  : isFilled
                  ? colors.primary
                  : colors.inputBorder,
              },
              isFilled && {
                backgroundColor: isDarkMode ? 'rgba(56, 189, 248, 0.1)' : '#f0f9ff',
              },
            ]}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    width: '100%',
  },
  box: {
    flex: 1,
    minHeight: 56,
    borderRadius: radii.lg,
    borderWidth: 1.5,
    fontSize: 22,
    fontWeight: '900',
    textAlign: 'center',
  },
});
