import type { ThemeName } from "./colors";

export const UNLOCKED_THEMES_KEY = "mk_unlocked_themes";

export const PRIVACY_POLICY_TEXT =
  "Mero Kitab stores your profile, listings, orders, and chat messages securely on Supabase, and uploads book/avatar images to Cloudinary. Location is used only to show nearby books. We never sell your personal data. You can permanently delete your account and associated data anytime from Settings > Delete Account.";

export const TERMS_OF_SERVICE_TEXT =
  "By using Mero Kitab, you agree to list accurate book details, respect copyright laws for digital/PDF softcopies, and keep negotiations respectful. Buyers and sellers are responsible for verifying item condition before completing offline exchanges. Repeated fraud or abusive reports may result in account restriction.";

export const FEEDBACK_TYPES = [
  { key: "bug_report", label: "Bug Report" },
  { key: "account_help", label: "Account Help" },
  { key: "payment_issue", label: "Payment Issue" },
  { key: "feature_request", label: "Feature Request" },
] as const;

export const THEME_OPTIONS: { key: ThemeName; label: string; color: string; icon: string }[] = [
  { key: "system", label: "System", color: "#4A6B5B", icon: "book" },
  { key: "light", label: "Light", color: "#1c4e4f", icon: "sunny" },
  { key: "dark", label: "Dark", color: "#81999b", icon: "moon" },
  { key: "light-green", label: "Green", color: "#10B981", icon: "leaf" },
  { key: "light-blue", label: "Blue", color: "#194a7a", icon: "water" },
  { key: "light-purple", label: "Purple", color: "#8b44a9", icon: "umbrella" },
  { key: "light-pink", label: "Pink", color: "#fb6f92", icon: "heart" },
  { key: "light-red", label: "Red", color: "#fe423f", icon: "flame" },
];

export const PREMIUM_THEMES: { key: ThemeName; label: string; color: string; icon: string }[] = [
  { key: "premium-aether-green", label: "Aether Green", color: "#22C55E", icon: "leaf" },
  { key: "premium-gold", label: "Aether Gold", color: "#D4AF37", icon: "sparkles" },
  { key: "premium-blue", label: "Aether Blue", color: "#3B82F6", icon: "rocket" },
  { key: "premium-purple", label: "Aether Violet", color: "#A855F7", icon: "flash" },
  { key: "premium-gray", label: "Aether Silver", color: "#E2E8F0", icon: "diamond" },
  { key: "premium-dark", label: "Aether Obsidian", color: "#1F1F1F", icon: "moon" },
  { key: "premium-mint", label: "Aether Mint", color: "#BFF29E", icon: "leaf" },
];
