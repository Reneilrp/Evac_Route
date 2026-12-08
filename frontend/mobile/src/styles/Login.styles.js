import { StyleSheet } from 'react-native';
import { darkColors, spacing, radii } from './theme';

export const getStyles = (colors, isDarkMode) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  keyboardAvoid: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: spacing.lg,
  },

  // Top Header Row (Brand Emblem + Theme Toggle)
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.lg,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    flex: 1,
  },
  brandIconBox: {
    width: 48,
    height: 48,
    borderRadius: radii.xl,
    backgroundColor: isDarkMode ? 'rgba(2, 132, 199, 0.16)' : '#e0f2fe',
    borderWidth: 1.5,
    borderColor: isDarkMode ? 'rgba(56, 189, 248, 0.35)' : '#bae6fd',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTitle: {
    color: colors.textPrimary,
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: 1.4,
  },
  brandMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  brandCity: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.primary,
    letterSpacing: 1.2,
  },
  brandDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.textMuted,
  },
  brandSub: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  themeToggleBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  themeToggleBtnDark: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
  },
  themeToggleBtnLight: {
    backgroundColor: '#ffffff',
    borderColor: '#cbd5e1',
  },

  // 1-Tap Emergency Escape Hatch
  offlineBannerBtn: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    borderRadius: radii.xl,
    backgroundColor: isDarkMode ? 'rgba(220, 38, 38, 0.14)' : '#fef2f2',
    borderWidth: 1.5,
    borderColor: isDarkMode ? 'rgba(248, 113, 113, 0.45)' : '#fca5a5',
    marginBottom: spacing.lg,
    gap: spacing.md,
  },
  offlineIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: isDarkMode ? 'rgba(239, 68, 68, 0.22)' : '#fee2e2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  offlineTextWrap: {
    flex: 1,
  },
  offlineTitle: {
    color: isDarkMode ? '#fecaca' : '#991b1b',
    fontSize: 13.5,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  offlineSubtitle: {
    color: isDarkMode ? '#fca5a5' : '#b91c1c',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },

  // Status Banners (Session expired / Password reset success)
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    marginBottom: spacing.md,
  },
  noticeBannerInfo: {
    backgroundColor: isDarkMode ? 'rgba(245, 158, 11, 0.14)' : '#fffbeb',
    borderColor: isDarkMode ? 'rgba(245, 158, 11, 0.4)' : '#fcd34d',
  },
  noticeBannerSuccess: {
    backgroundColor: isDarkMode ? 'rgba(16, 185, 129, 0.14)' : '#ecfdf5',
    borderColor: isDarkMode ? 'rgba(16, 185, 129, 0.45)' : '#6ee7b7',
  },
  noticeText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  noticeTextInfo: {
    color: isDarkMode ? '#fde68a' : '#92400e',
  },
  noticeTextSuccess: {
    color: isDarkMode ? '#a7f3d0' : '#065f46',
  },

  // Primary Auth Card
  card: {
    backgroundColor: colors.card,
    borderRadius: radii['2xl'],
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  cardHeading: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 4,
  },
  cardSubheading: {
    fontSize: 13.5,
    fontWeight: '500',
    color: colors.textSecondary,
    marginBottom: spacing.lg,
  },

  formSection: {
    gap: spacing.sm,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
  },
  inputLabel: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  forgotLinkBtn: {
    minHeight: 36,
    justifyContent: 'center',
    paddingLeft: spacing.sm,
  },
  forgotLinkText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  inputWrapper: {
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
  inputWrapperFocused: {
    borderColor: colors.primary,
  },
  textInputField: {
    flex: 1,
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: '600',
    paddingVertical: 12,
  },
  eyeIconButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -8,
  },

  // Error feedback (icon + text, never color alone)
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: isDarkMode ? 'rgba(220, 38, 38, 0.18)' : '#fef2f2',
    borderWidth: 1,
    borderColor: isDarkMode ? '#ef4444' : '#fca5a5',
    borderRadius: radii.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    marginTop: spacing.xs,
  },
  errorText: {
    flex: 1,
    color: isDarkMode ? '#fecaca' : '#991b1b',
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },

  // Primary Submit Button (54pt height)
  submitButton: {
    minHeight: 54,
    backgroundColor: colors.primaryDark,
    borderRadius: radii.lg,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  submitButtonDisabled: {
    opacity: 0.65,
  },
  submitButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '900',
    letterSpacing: 0.8,
  },

  // Register Household Row
  registerPrompt: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    minHeight: 48,
  },
  registerPromptText: {
    color: colors.textSecondary,
    fontSize: 13.5,
    fontWeight: '500',
  },
  registerLinkBtn: {
    paddingVertical: 8,
    paddingHorizontal: 6,
  },
  registerLinkText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '800',
  },

  // Pattern A: Quick Access Roles Section (Below Sign In)
  quickSection: {
    marginTop: spacing.xl,
  },
  quickHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
    paddingHorizontal: 2,
  },
  quickSectionTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.textSecondary,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
  },
  quickSectionHint: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMuted,
  },
  quickGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  quickCard: {
    width: '48.6%',
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: radii.lg,
    backgroundColor: colors.card,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  quickCardSelected: {
    borderColor: colors.primary,
    backgroundColor: isDarkMode ? 'rgba(56, 189, 248, 0.12)' : '#f0f9ff',
  },
  quickIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickCardTextWrap: {
    flex: 1,
  },
  quickCardTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  quickCardSub: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 1,
  },

  versionText: {
    fontSize: 12,
    color: colors.textMuted,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: spacing.xl,
    letterSpacing: 1.2,
  },
});

export default getStyles(darkColors, true);
