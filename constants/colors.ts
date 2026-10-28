// ════════════════════════════════════
//  MERO KITAB — Theme System
//  Default: light grey/white clean theme
// ════════════════════════════════════

export type ThemeName =
  | "default"
  | "system"
  | "light"
  | "dark"
  | "light-green"
  | "light-blue"
  | "light-purple"
  | "light-pink"
  | "light-red"
  | "premium-gold"
  | "premium-blue"
  | "premium-purple"
  | "premium-gray"
  | "premium-dark"
  | "premium-mint"
  | "premium-aether-green";

export interface ThemeColors {
  primary: string;
  primaryDark: string;
  primaryLight: string;
  accent: string;
  accent2: string;
  accent3: string;
  background: string;
  surface: string;
  card: string;
  textPrimary: string;
  textSecondary: string;
  textTertiary: string;
  border: string;
  success: string;
  error: string;
  warning: string;
  tag: string;
  gradient1: string;
  gradient2: string;
  gradientLight: string;
  cardShadow: string;
  tabBar: string;
  tabBarActive: string;
  tabBarInactive: string;
  overlay: string;
  inputBg: string;
  chatBubble: string;
  chatBubbleOther: string;
  chatBubbleMale: string;
  chatBubbleFemale: string;
  isPremium?: boolean;
  gridColor?: string;
}

const light: ThemeColors = {
  primary: "#1c4e4f",         // Deep Ocean Teal
  primaryDark: "#0a2d2e",     // Abyssal Teal
  primaryLight: "#436e6f",    // Softened Teal
  accent: "#deae9f",          // Warm Sand/Peach Accent
  accent2: "#efd7cf",         // Pastel Peach
  accent3: "#6a8e8f",         // Slate-Green secondary
  background: "#ffffff",      // Pure White Foundation
  surface: "#f7ebe7",         // Soft Linen Surface
  card: "#ffffff",
  textPrimary: "#0a2d2e",     // High contrast deep teal for text
  textSecondary: "#436e6f",
  textTertiary: "#879693",    // Earthy grey-sage
  border: "#efd7cf",
  success: "#16A34A",
  error: "#DC2626",
  warning: "#D97706",
  tag: "#a49e97",             // Sand grey tag
  gradient1: "#1c4e4f",
  gradient2: "#436e6f",
  gradientLight: "#f7ebe7",
  cardShadow: "rgba(10, 45, 46, 0.08)",
  tabBar: "#ffffff",
  tabBarActive: "#1c4e4f",
  tabBarInactive: "#6a8e8f",
  overlay: "rgba(0,0,0,0.45)",
  inputBg: "#fcfcfc",
  chatBubble: "#efd7cf",
  chatBubbleOther: "#ffffff",
  chatBubbleMale: "#efd7cf",
  chatBubbleFemale: "#ffc2d1",
};

const dark: ThemeColors = {
  primary: "#81999b",         // Misty Teal (Brand)
  primaryDark: "#426669",
  primaryLight: "#a3b8ba",
  accent: "#628082",
  accent2: "#F87171",
  accent3: "#A78BFA",
  background: "#002429",      // Deep Oceanic Teal foundation
  surface: "#06363a",         // Dark Teal Surface
  card: "#0a393d",            // Card Shade
  textPrimary: "#f5f9f9",     // High contrast off-white teal
  textSecondary: "#81999b",   // Branding highlight
  textTertiary: "#628082",
  border: "#123f43",          // Subdued teal borders
  success: "#4ADE80",
  error: "#F87171",
  warning: "#FCD34D",
  tag: "#224c50",
  gradient1: "#0a393d",
  gradient2: "#002429",
  gradientLight: "#224c50",
  cardShadow: "rgba(0, 36, 41, 0.6)",
  tabBar: "#06363a",
  tabBarActive: "#81999b",
  tabBarInactive: "#628082",
  overlay: "rgba(0,0,0,0.8)",
  inputBg: "#123f43",
  chatBubble: "#224c50",
  chatBubbleOther: "#0a393d",
  chatBubbleMale: "#224c50",
  chatBubbleFemale: "#3B1F2B",
};

const lightGreen: ThemeColors = {
  primary: "#10B981",         // Emerald Green
  primaryDark: "#059669",
  primaryLight: "#D1FAE5",
  accent: "#BFF29E",          // Mint Bubble
  accent2: "#064E3B",
  accent3: "#047857",
  background: "#F0FFF4",      // Mint background
  surface: "#FFFFFF",
  card: "#FFFFFF",
  textPrimary: "#064E3B",
  textSecondary: "#10B981",
  textTertiary: "#6B7280",
  border: "#D1FAE5",
  success: "#10B981",
  error: "#EF4444",
  warning: "#F59E0B",
  tag: "#D1FAE5",
  gradient1: "#10B981",
  gradient2: "#059669",
  gradientLight: "#F0FFF4",
  cardShadow: "rgba(0, 0, 0, 0.05)",
  tabBar: "#FFFFFF",
  tabBarActive: "#10B981",
  tabBarInactive: "#64748B",
  overlay: "rgba(0,0,0,0.45)",
  inputBg: "#F0FFF4",
  chatBubble: "#BFF29E",      // Mint Bubble
  chatBubbleOther: "#FFFFFF",
  chatBubbleMale: "#D1FAE5",
  chatBubbleFemale: "#FFD1DC",
};

const lightBlue: ThemeColors = {
  primary: "#194a7a",         // User Color 5 (Darkest)
  primaryDark: "#102d4a",
  primaryLight: "#476f95",    // User Color 4
  accent: "#7593af",          // User Color 3
  accent2: "#EF4444",
  accent3: "#8B5CF6",
  background: "#d1dbe4",      // User Color 1 (Lightest)
  surface: "#FFFFFF",
  card: "#FFFFFF",
  textPrimary: "#194a7a",     // User Color 5
  textSecondary: "#476f95",   // User Color 4
  textTertiary: "#7593af",    // User Color 3
  border: "#a3b7ca",          // User Color 2
  success: "#16A34A",
  error: "#DC2626",
  warning: "#D97706",
  tag: "#a3b7ca",             // User Color 2
  gradient1: "#194a7a",
  gradient2: "#476f95",
  gradientLight: "#d1dbe4",
  cardShadow: "rgba(25, 74, 122, 0.12)",
  tabBar: "#FFFFFF",
  tabBarActive: "#194a7a",
  tabBarInactive: "#7593af",
  overlay: "rgba(0,0,0,0.45)",
  inputBg: "#f0f4f7",
  chatBubble: "#a3b7ca",      // User Color 2
  chatBubbleOther: "#FFFFFF",
  chatBubbleMale: "#a3b7ca",
  chatBubbleFemale: "#FCE7F3",
};

const lightPurple: ThemeColors = {
  primary: "#8b44a9",         // Vivid Purple (Brand)
  primaryDark: "#3f34a1",     // Deep Indigo
  primaryLight: "#ae3cae",    // Magenta Tint
  accent: "#643ba5",          // Heart Purple
  accent2: "#EF4444",
  accent3: "#0EA5E9",
  background: "#f9f8ff",      // Lightest tint for foundation
  surface: "#FFFFFF",
  card: "#FFFFFF",
  textPrimary: "#1e1b4b",     // Deep Indigo for high contrast
  textSecondary: "#8b44a9",
  textTertiary: "#643ba5",
  border: "#ae3cae",
  success: "#16A34A",
  error: "#DC2626",
  warning: "#D97706",
  tag: "#ae3cae",
  gradient1: "#8b44a9",
  gradient2: "#3f34a1",
  gradientLight: "#ae3cae",
  cardShadow: "rgba(139, 68, 169, 0.15)",
  tabBar: "#FFFFFF",
  tabBarActive: "#8b44a9",
  tabBarInactive: "#643ba5",
  overlay: "rgba(0,0,0,0.45)",
  inputBg: "#fdfcff",
  chatBubble: "#ae3cae",
  chatBubbleOther: "#FFFFFF",
  chatBubbleMale: "#ae3cae",
  chatBubbleFemale: "#ffc2d1",
};

const lightPink: ThemeColors = {
  primary: "#fb6f92",         // Vibrant Pink (Brand)
  primaryDark: "#d74e6f",
  primaryLight: "#ff8fab",
  accent: "#ff8fab",
  accent2: "#1D4ED8",
  accent3: "#8B5CF6",
  background: "#ffe5ec",      // Soft Pink Foundation
  surface: "#FFFFFF",
  card: "#FFFFFF",
  textPrimary: "#8e3e4f",     // Deep Rose for readability
  textSecondary: "#fb6f92",
  textTertiary: "#ff8fab",
  border: "#ffc2d1",
  success: "#16A34A",
  error: "#DC2626",
  warning: "#D97706",
  tag: "#ffb3c6",
  gradient1: "#fb6f92",
  gradient2: "#ff8fab",
  gradientLight: "#ffe5ec",
  cardShadow: "rgba(251, 111, 146, 0.1)",
  tabBar: "#FFFFFF",
  tabBarActive: "#fb6f92",
  tabBarInactive: "#ffb3c6",
  overlay: "rgba(0,0,0,0.45)",
  inputBg: "#fff2f5",
  chatBubble: "#ffc2d1",
  chatBubbleOther: "#FFFFFF",
  chatBubbleMale: "#d1dbe4",
  chatBubbleFemale: "#ffc2d1",
};

const lightRed: ThemeColors = {
  primary: "#fe423f",         // Vibrant Sunset Red (Brand)
  primaryDark: "#c7284a",     // Deep Ruby
  primaryLight: "#eb5c76",    // Rose Red
  accent: "#ff0080",          // Vivid Pink-Red
  accent2: "#ff0000",         // Pure Red
  accent3: "#d63b4c",
  background: "#fff7f8",      // Lightest red-tint foundation
  surface: "#FFFFFF",
  card: "#FFFFFF",
  textPrimary: "#2d1b1e",     // High contrast deep red-brown
  textSecondary: "#d6305c",   // Berry Red
  textTertiary: "#eb5c76",
  border: "#fe423f",
  success: "#16A34A",
  error: "#DC2626",
  warning: "#D97706",
  tag: "#ff0080",
  gradient1: "#fe423f",
  gradient2: "#c7284a",
  gradientLight: "#eb5c76",
  cardShadow: "rgba(254, 66, 63, 0.12)",
  tabBar: "#FFFFFF",
  tabBarActive: "#fe423f",
  tabBarInactive: "#d63b4c",
  overlay: "rgba(0,0,0,0.45)",
  inputBg: "#fffdfd",
  chatBubble: "#ff0080",
  chatBubbleOther: "#FFFFFF",
  chatBubbleMale: "#fe423f",
  chatBubbleFemale: "#ffc2d1",
};

const premiumGold: ThemeColors = {
  primary: "#D4AF37",         // Metallic Gold
  primaryDark: "#996515",
  primaryLight: "#F9E272",
  accent: "#FFD700",
  accent2: "#886B25",
  accent3: "#5C4033",
  background: "#0A0903",      // Near Black Gold tint
  surface: "#1A1910",
  card: "#26251A",
  textPrimary: "#FFFFFF",
  textSecondary: "#D4AF37",
  textTertiary: "#996515",
  border: "#3D3820",
  success: "#10B981",
  error: "#EF4444",
  warning: "#F59E0B",
  tag: "#4E4218",
  gradient1: "#D4AF37",
  gradient2: "#996515",
  gradientLight: "#1A1910",
  cardShadow: "rgba(0, 0, 0, 0.6)",
  tabBar: "#0A0903",
  tabBarActive: "#D4AF37",
  tabBarInactive: "#4E4218",
  overlay: "rgba(0,0,0,0.85)",
  inputBg: "#1A1910",
  chatBubble: "#3D3820",
  chatBubbleOther: "#111827",
  chatBubbleMale: "#3D3820",
  chatBubbleFemale: "#3B1F2B",
  isPremium: true,
  gridColor: "rgba(212, 175, 55, 0.08)",
};

const premiumBlue: ThemeColors = {
  primary: "#3B82F6",         // Electric Blue
  primaryDark: "#1D4ED8",
  primaryLight: "#93C5FD",
  accent: "#60A5FA",
  accent2: "#1E3A8A",
  accent3: "#1E40AF",
  background: "#020617",      // Deepest Midnight Blue
  surface: "#0F172A",
  card: "#1E293B",
  textPrimary: "#FFFFFF",
  textSecondary: "#3B82F6",
  textTertiary: "#64748B",
  border: "#1E40AF",
  success: "#10B981",
  error: "#EF4444",
  warning: "#F59E0B",
  tag: "#1E3A8A",
  gradient1: "#3B82F6",
  gradient2: "#1E4ED8",
  gradientLight: "#0F172A",
  cardShadow: "rgba(0, 0, 0, 0.6)",
  tabBar: "#020617",
  tabBarActive: "#3B82F6",
  tabBarInactive: "#64748B",
  overlay: "rgba(0,0,0,0.85)",
  inputBg: "#0F172A",
  chatBubble: "#1E40AF",
  chatBubbleOther: "#111827",
  chatBubbleMale: "#1E40AF",
  chatBubbleFemale: "#3B1F2B",
  isPremium: true,
  gridColor: "rgba(59, 130, 246, 0.08)",
};

const premiumPurple: ThemeColors = {
  primary: "#A855F7",         // Vibrant Purple
  primaryDark: "#7E22CE",
  primaryLight: "#D8B4FE",
  accent: "#C084FC",
  accent2: "#581C87",
  accent3: "#6B21A8",
  background: "#0F0712",      // Dark Obsidian Purple
  surface: "#1A0B21",
  card: "#251030",
  textPrimary: "#FFFFFF",
  textSecondary: "#A855F7",
  textTertiary: "#7E22CE",
  border: "#4C1D95",
  success: "#10B981",
  error: "#EF4444",
  warning: "#F59E0B",
  tag: "#3B0764",
  gradient1: "#A855F7",
  gradient2: "#7E22CE",
  gradientLight: "#1A0B21",
  cardShadow: "rgba(0, 0, 0, 0.6)",
  tabBar: "#0F0712",
  tabBarActive: "#A855F7",
  tabBarInactive: "#7E22CE",
  overlay: "rgba(0,0,0,0.85)",
  inputBg: "#1A0B21",
  chatBubble: "#4C1D95",
  chatBubbleOther: "#111827",
  chatBubbleMale: "#4C1D95",
  chatBubbleFemale: "#3B1F2B",
  isPremium: true,
  gridColor: "rgba(168, 85, 247, 0.08)",
};

const premiumGray: ThemeColors = {
  primary: "#E2E8F0",         // Silver / Platinum
  primaryDark: "#94A3B8",
  primaryLight: "#F8FAFC",
  accent: "#CBD5E1",
  accent2: "#1E293B",
  accent3: "#334155",
  background: "#020617",      // Deep Space Black
  surface: "#0F172A",
  card: "#1E293B",
  textPrimary: "#FFFFFF",
  textSecondary: "#E2E8F0",
  textTertiary: "#94A3B8",
  border: "#334155",
  success: "#10B981",
  error: "#EF4444",
  warning: "#F59E0B",
  tag: "#1E293B",
  gradient1: "#E2E8F0",
  gradient2: "#94A3B8",
  gradientLight: "#0F172A",
  cardShadow: "rgba(0, 0, 0, 0.6)",
  tabBar: "#020617",
  tabBarActive: "#E2E8F0",
  tabBarInactive: "#64748B",
  overlay: "rgba(0,0,0,0.85)",
  inputBg: "#0F172A",
  chatBubble: "#334155",
  chatBubbleOther: "#111827",
  chatBubbleMale: "#334155",
  chatBubbleFemale: "#3B1F2B",
  isPremium: true,
  gridColor: "rgba(255, 255, 255, 0.05)",
};



const premiumDark: ThemeColors = {
  primary: "#E2E8F0",         // Platinum Silver
  primaryDark: "#94A3B8",
  primaryLight: "#F8FAFC",
  accent: "#3B82F6",          // Subtle Blue Glow
  accent2: "#1E293B",
  accent3: "#334155",
  background: "#050505",      // Obsidian Black
  surface: "#0D0D0D",
  card: "#141414",
  textPrimary: "#FFFFFF",
  textSecondary: "#E2E8F0",
  textTertiary: "#94A3B8",
  border: "#1F1F1F",
  success: "#10B981",
  error: "#EF4444",
  warning: "#F59E0B",
  tag: "#1A1A1A",
  gradient1: "#E2E8F0",
  gradient2: "#94A3B8",
  gradientLight: "#0D0D0D",
  cardShadow: "rgba(0, 0, 0, 0.8)",
  tabBar: "#050505",
  tabBarActive: "#E2E8F0",
  tabBarInactive: "#64748B",
  overlay: "rgba(0,0,0,0.9)",
  inputBg: "#0D0D0D",
  chatBubble: "#1F1F1F",
  chatBubbleOther: "#111827",
  chatBubbleMale: "#1F1F1F",
  chatBubbleFemale: "#3B1F2B",
  isPremium: true,
  gridColor: "rgba(255, 255, 255, 0.05)",
};

const premiumMint: ThemeColors = {
  primary: "#10B981",         // Emerald Green
  primaryDark: "#059669",
  primaryLight: "#34D399",
  accent: "#BFF29E",          // Mint Bubble Accent
  accent2: "#0F1110",
  accent3: "#1C1F1E",
  background: "#0C0D0C",      // Premium Dark/Obsidian
  surface: "#121412",
  card: "#1A1C1A",           // Glassy Dark Card
  textPrimary: "#FFFFFF",
  textSecondary: "#BFF29E",   // Mint for accent text
  textTertiary: "#9BA3AF",
  border: "#2A2E2C",
  success: "#10B981",
  error: "#EF4444",
  warning: "#F59E0B",
  tag: "#1C1F1E",
  gradient1: "#10B981",      // Emerald gradient
  gradient2: "#4ADE80",      // Lighter Minty Green
  gradientLight: "#121412",
  cardShadow: "rgba(0, 0, 0, 0.7)",
  tabBar: "#0C0D0C",
  tabBarActive: "#BFF29E",
  tabBarInactive: "#6B7280",
  overlay: "rgba(0,0,0,0.85)",
  inputBg: "#121412",
  chatBubble: "#BFF29E",      // Mint Bubble
  chatBubbleOther: "#1F1F1F",
  chatBubbleMale: "#BFF29E",
  chatBubbleFemale: "#3B1F2B",
  isPremium: true,
  gridColor: "rgba(191, 242, 158, 0.08)",
};

const premiumAetherGreen: ThemeColors = {
  primary: "#22C55E",
  primaryDark: "#15803D",
  primaryLight: "#86EFAC",
  accent: "#B7F9C9",
  accent2: "#0F2D1A",
  accent3: "#1D4F2F",
  background: "#06140D",
  surface: "#0C1E14",
  card: "#12291B",
  textPrimary: "#E9FFF1",
  textSecondary: "#9BE7B3",
  textTertiary: "#7FB792",
  border: "#1F3B2A",
  success: "#22C55E",
  error: "#EF4444",
  warning: "#F59E0B",
  tag: "#173524",
  gradient1: "#22C55E",
  gradient2: "#0EA85A",
  gradientLight: "#0C1E14",
  cardShadow: "rgba(0, 0, 0, 0.6)",
  tabBar: "#06140D",
  tabBarActive: "#86EFAC",
  tabBarInactive: "#5E8E6F",
  overlay: "rgba(0,0,0,0.85)",
  inputBg: "#0F2518",
  chatBubble: "#1F8A49",
  chatBubbleOther: "#143624",
  chatBubbleMale: "#1F8A49",
  chatBubbleFemale: "#185F37",
  isPremium: true,
  gridColor: "rgba(134, 239, 172, 0.08)",
};












const systemTheme: ThemeColors = {
  // ─────────────────────────────────────
  // PRIMARY — MeroKitab Blue
  // ─────────────────────────────────────
  primary: "#0077B8",
  primaryDark: "#005A9E",
  primaryLight: "#D9EFFA",

  // ─────────────────────────────────────
  // ACCENTS — Logo Orange / Sky Blue
  // ─────────────────────────────────────
  accent: "#FF9700",
  accent2: "#F58212",
  accent3: "#2A9FD6",

  // ─────────────────────────────────────
  // BACKGROUNDS
  // ─────────────────────────────────────
  background: "#F4F9FC",
  surface: "rgba(255, 255, 255, 0.90)",
  card: "#FFFFFF",

  // ─────────────────────────────────────
  // TEXT
  // ─────────────────────────────────────
  textPrimary: "#123B5D",
  textSecondary: "#527086",
  textTertiary: "#8CA4B3",

  // ─────────────────────────────────────
  // BORDERS
  // ─────────────────────────────────────
  border: "rgba(18, 59, 93, 0.10)",

  // ─────────────────────────────────────
  // STATUS
  // ─────────────────────────────────────
  success: "#24966A",
  error: "#D9534F",
  warning: "#F0A000",

  // ─────────────────────────────────────
  // TAGS
  // ─────────────────────────────────────
  tag: "#E5F2F8",

  // ─────────────────────────────────────
  // GRADIENTS
  // ─────────────────────────────────────
  gradient1: "#0077B8",
  gradient2: "#2A9FD6",
  gradientLight: "#FFF1D9",

  // ─────────────────────────────────────
  // SHADOW
  // ─────────────────────────────────────
  cardShadow: "rgba(0, 83, 140, 0.12)",

  // ─────────────────────────────────────
  // TAB BAR
  // ─────────────────────────────────────
  tabBar: "#FFFFFF",
  tabBarActive: "#0077B8",
  tabBarInactive: "#91A5B1",

  // ─────────────────────────────────────
  // OVERLAY
  // ─────────────────────────────────────
  overlay: "rgba(18, 59, 93, 0.28)",

  // ─────────────────────────────────────
  // INPUT
  // ─────────────────────────────────────
  inputBg: "#EEF6FA",

  // ─────────────────────────────────────
  // CHAT
  // ─────────────────────────────────────
  chatBubble: "#DCEFF8",
  chatBubbleOther: "#F4F7F9",
  chatBubbleMale: "#D9EDF7",
  chatBubbleFemale: "#FFF0DB",

  // ─────────────────────────────────────
  // GRID
  // ─────────────────────────────────────
  gridColor: "rgba(0, 119, 184, 0.045)",
};


export const themes: Record<ThemeName, ThemeColors> = {
  "default": systemTheme,
  "system": systemTheme,
  "light": light,
  "dark": dark,
  "light-green": lightGreen,
  "light-blue": lightBlue,
  "light-purple": lightPurple,
  "light-pink": lightPink,
  "light-red": lightRed,
  "premium-gold": premiumGold,
  "premium-blue": premiumBlue,
  "premium-purple": premiumPurple,
  "premium-gray": premiumGray,
  "premium-dark": premiumDark,
  "premium-mint": premiumMint,
  "premium-aether-green": premiumAetherGreen,
};

export const Colors = systemTheme;

export default {
  light: {
    text: systemTheme.textPrimary,
    background: systemTheme.background,
    tint: systemTheme.primary,
    tabIconDefault: systemTheme.tabBarInactive,
    tabIconSelected: systemTheme.tabBarActive,
  },
};

