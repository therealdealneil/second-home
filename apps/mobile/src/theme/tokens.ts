export const FONTS = {
  serifSemiBold: "Lora_600SemiBold",
  serifSemiBoldItalic: "Lora_600SemiBold_Italic",
  serifBold: "Lora_700Bold",
} as const;

export const COLORS = {
  // Primary: Stitch Terracotta
  primary: "#973311",
  primaryPressed: "#B84A27",
  primaryBg: "#FFF1ED",
  primaryTint: "#FFECE7",
  primaryBorder: "#E8B9A9",
  primaryBorderStrong: "#D98F76",
  primaryTextDark: "#7A260A",

  // Secondary: Stitch Sage-Teal (Taste of Home spots, verified-local shields, privacy ring)
  secondary: "#32685A",
  secondaryBg: "#EEF9F5",
  secondaryTint: "#B5EEDD",
  secondaryBorder: "#8FD5C0",
  secondaryTextDark: "#165043",

  // Warm Neutrals: Stitch Espresso ink & Sandstone surfaces
  ink: "#241916",
  inkSecondary: "#3A2D2A",
  inkTertiary: "#4A3833",
  muted: "#57423C",
  subtle: "#8B716A",
  placeholder: "#A58B83",

  white: "#FFFFFF",
  surface: "#FFF8F6",
  surfaceLow: "#FFF1ED",
  surfaceAlt: "#FFE9E4",
  surfaceHigh: "#F9E4DE",
  hudCard: "rgba(255, 248, 246, 0.96)",
  hudCardStrong: "rgba(255, 248, 246, 0.98)",
  border: "#DEC0B8",
  borderSubtle: "#F0DCD6",
  borderStrong: "#C9A59B",

  // Error / Danger
  danger: "#BA1A1A",
  dangerDark: "#93000A",
  dangerBg: "#FFF0EE",
  dangerBorder: "#F5B8B3",

  // Saffron / Amber (First Home · Gujarat, Ghost Mode, Vouch Prompt)
  saffron: "#D9822B",
  amber: "#A45A00",
  amberDark: "#814500",
  amberBg: "#FFF7EE",
  amberTint: "#FFECE0",
  amberBorder: "#F0C999",
  amberDeep: "#633400",

  // WhatsApp (preserved brand green)
  whatsapp: "#16A34A",
  whatsappDark: "#15803D",
  whatsappDeep: "#14532D",
  whatsappBg: "#F0FDF4",
  whatsappTint: "#DCFCE7",
  whatsappBorder: "#86EFAC",

  // Circle / Connection accents
  circle: "#4F46E5",
  circleBg: "#EEF2FF",
  circleBorder: "#C7D2FE",
  circleText: "#4338CA",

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
  // Note: Do not combine fontFamily (Lora) with fontWeight/fontStyle on Android.
  sheetTitle: {
    fontFamily: FONTS.serifSemiBold,
    fontSize: 21,
    lineHeight: 27,
  },
  cardTitle: {
    fontFamily: FONTS.serifSemiBold,
    fontSize: 19,
    lineHeight: 25,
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
