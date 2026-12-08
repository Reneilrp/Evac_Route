import { StyleSheet } from 'react-native';
import { darkColors, spacing, typography, radii } from './theme';

export const getStyles = (colors, isDarkMode) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  topActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  emergencySkipBtn: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radii.full,
    backgroundColor: isDarkMode ? 'rgba(220, 38, 38, 0.16)' : '#fef2f2',
    borderWidth: 1,
    borderColor: isDarkMode ? 'rgba(248, 113, 113, 0.4)' : '#fca5a5',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  emergencySkipText: {
    fontSize: 12,
    fontWeight: '800',
    color: isDarkMode ? '#fecaca' : '#b91c1c',
  },
  slideContainer: {
    flex: 1,
  },
  slide: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing['2xl'],
  },
  iconCircle: {
    width: 132,
    height: 132,
    borderRadius: 66,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing['2xl'],
    borderWidth: 2,
  },
  slideTitle: {
    ...typography.title,
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: spacing.base,
  },
  slideSubtitle: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 24,
    paddingHorizontal: spacing.sm,
  },
  footer: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
  },
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  dot: {
    height: 8,
    borderRadius: 4,
  },
  dotActive: {
    width: 24,
    backgroundColor: colors.primary,
  },
  dotInactive: {
    width: 8,
    backgroundColor: colors.surfaceElevated,
  },
  buttonRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.base,
  },
  skipBtn: {
    minHeight: 48,
    minWidth: 68,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
  },
  skipText: {
    ...typography.label,
    color: colors.textSecondary,
  },
  nextButton: {
    flex: 1,
  },
});

export default getStyles(darkColors, true);
