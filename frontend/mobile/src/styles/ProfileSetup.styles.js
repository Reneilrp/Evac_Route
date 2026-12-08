import { StyleSheet } from 'react-native';
import { darkColors, spacing, radii, typography } from './theme';

export const getStyles = (colors, isDarkMode) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  stepBarWrap: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    backgroundColor: colors.background,
  },
  stepPillsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: 8,
  },
  stepPill: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.surfaceElevated,
  },
  stepPillActive: {
    backgroundColor: colors.primary,
  },
  stepMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  stepTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  stepCount: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  scrollContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  sectionCard: {
    backgroundColor: colors.card,
    borderRadius: radii['2xl'],
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    marginBottom: spacing.lg,
  },
  sectionHint: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textSecondary,
    lineHeight: 19,
    marginBottom: spacing.lg,
  },
  inputGroup: {
    marginBottom: spacing.base,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 6,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    backgroundColor: colors.inputBg,
    borderWidth: 1.5,
    borderColor: colors.inputBorder,
    borderRadius: radii.lg,
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
  },
  inputRowError: {
    borderColor: colors.danger,
  },
  inputField: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
    paddingVertical: 12,
  },
  eyeBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -8,
  },
  fieldErrorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 5,
  },
  fieldErrorText: {
    fontSize: 12,
    fontWeight: '700',
    color: isDarkMode ? '#f87171' : '#dc2626',
    flex: 1,
  },
  strengthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
  },
  strengthBarTrack: {
    flex: 1,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.surfaceElevated,
    overflow: 'hidden',
  },
  strengthBarFill: {
    height: '100%',
    borderRadius: 3,
  },
  strengthLabel: {
    fontSize: 11.5,
    fontWeight: '800',
    minWidth: 52,
    textAlign: 'right',
  },

  // Step 2: Counter & Transport Mode
  counterBox: {
    backgroundColor: colors.surfaceElevated,
    padding: spacing.lg,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.lg,
    alignItems: 'center',
  },
  counterLabel: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: spacing.md,
  },
  counterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    paddingHorizontal: spacing.md,
  },
  circleBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
  },
  circleBtnMinus: {
    backgroundColor: colors.card,
    borderColor: colors.border,
  },
  circleBtnPlus: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primary,
  },
  counterNumber: {
    fontSize: 42,
    fontWeight: '900',
    color: colors.textPrimary,
  },
  helperText: {
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: spacing.md,
    fontSize: 12.5,
    fontWeight: '500',
    lineHeight: 18,
  },

  transportGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  transportCard: {
    flex: 1,
    minHeight: 78,
    borderRadius: radii.lg,
    backgroundColor: colors.inputBg,
    borderWidth: 1.5,
    borderColor: colors.inputBorder,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  transportCardActive: {
    borderColor: colors.primary,
    backgroundColor: isDarkMode ? 'rgba(56, 189, 248, 0.14)' : '#e0f2fe',
  },
  transportLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.textSecondary,
    textAlign: 'center',
  },
  transportLabelActive: {
    color: colors.primary,
  },

  serverErrorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: isDarkMode ? 'rgba(220, 38, 38, 0.18)' : '#fef2f2',
    borderWidth: 1,
    borderColor: isDarkMode ? '#ef4444' : '#fca5a5',
    borderRadius: radii.lg,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  serverErrorText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: isDarkMode ? '#fecaca' : '#991b1b',
    lineHeight: 18,
  },

  actionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  backStepBtn: {
    minHeight: 54,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.xl,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backStepText: {
    ...typography.label,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  primaryStepWrap: {
    flex: 1,
  },
});

export default getStyles(darkColors, true);
