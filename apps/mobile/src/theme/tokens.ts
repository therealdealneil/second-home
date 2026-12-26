export const COLORS = {
  primary: "#0F766E",
  primaryBg: "#F0FDFA",
  primaryTint: "#CCFBF1",
  primaryBorder: "#99F6E4",
  primaryBorderStrong: "#5EEAD4",
  primaryTextDark: "#115E59",

  ink: "#0F172A",
  inkSecondary: "#1E293B",
  inkTertiary: "#334155",
  muted: "#475569",
  subtle: "#64748B",
  placeholder: "#94A3B8",

  white: "#FFFFFF",
  surface: "#F8FAFC",
  surfaceAlt: "#F1F5F9",
  border: "#E2E8F0",
  borderStrong: "#CBD5E1",

  danger: "#B91C1C",
  dangerDark: "#991B1B",
  dangerBg: "#FEF2F2",
  dangerBorder: "#FECACA",

  amber: "#B45309",
  amberDark: "#92400E",
  amberBg: "#FFFBEB",
  amberTint: "#FEF3C7",
  amberBorder: "#FDE68A",
  amberDeep: "#78350F",

  whatsapp: "#16A34A",
  whatsappDark: "#15803D",
  whatsappDeep: "#14532D",
  whatsappBg: "#F0FDF4",
  whatsappTint: "#DCFCE7",
  whatsappBorder: "#86EFAC",

  sky: "#0369A1",
  skyBg: "#E0F2FE",
  blueBg: "#EFF6FF",
  blueBorder: "#BFDBFE",
  blueText: "#1E40AF",
  blueTextDark: "#1E3A8A",
} as const;

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

export const RADII = {
  sm: 8,
  md: 12,
  lg: 14,
  xl: 16,
  xxl: 20,
  sheet: 24,
  pill: 999,
} as const;

export const TYPOGRAPHY = {
  eyebrow: {
    fontSize: 11,
    fontWeight: "700" as const,
    letterSpacing: 0.8,
  },
  sheetTitle: {
    fontSize: 20,
    fontWeight: "700" as const,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: "700" as const,
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
  },
  bodySmall: {
    fontSize: 12,
    lineHeight: 17,
  },
  caption: {
    fontSize: 11,
    lineHeight: 15,
  },
} as const;
