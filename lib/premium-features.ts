import AsyncStorage from "@react-native-async-storage/async-storage";

export type PremiumFeatureKey =
  | "edit_media_unlock"
  | "free_pdf_unlock"
  | "nearby_reach_boost"
  | "wider_reach_boost"
  | "commission_relief"
  | "google_ads_unlock"
  | "affiliate_unlock"
  | "referral_unlock"
  | "sponsored_listing_unlock";

export const PREMIUM_FEATURE_DURATIONS_MS: Record<PremiumFeatureKey, number> = {
  edit_media_unlock: 24 * 60 * 60 * 1000,
  free_pdf_unlock: 24 * 60 * 60 * 1000,
  nearby_reach_boost: 24 * 60 * 60 * 1000,
  wider_reach_boost: 24 * 60 * 60 * 1000,
  commission_relief: 24 * 60 * 60 * 1000,
  google_ads_unlock: 24 * 60 * 60 * 1000,
  affiliate_unlock: 24 * 60 * 60 * 1000,
  referral_unlock: 24 * 60 * 60 * 1000,
  sponsored_listing_unlock: 24 * 60 * 60 * 1000,
};

const PREMIUM_UNLOCKS_KEY = "mk_premium_feature_unlocks_v1";

type UnlockMap = Partial<Record<PremiumFeatureKey, number>>;

async function loadUnlocks(): Promise<UnlockMap> {
  try {
    const raw = await AsyncStorage.getItem(PREMIUM_UNLOCKS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as UnlockMap;
    if (!parsed || typeof parsed !== "object") return {};
    return parsed;
  } catch {
    return {};
  }
}

async function saveUnlocks(data: UnlockMap) {
  await AsyncStorage.setItem(PREMIUM_UNLOCKS_KEY, JSON.stringify(data));
}

export async function getPremiumUnlocks() {
  const unlocks = await loadUnlocks();
  const now = Date.now();
  const active: UnlockMap = {};
  let changed = false;

  for (const [key, until] of Object.entries(unlocks)) {
    const value = Number(until);
    if (Number.isFinite(value) && value > now) {
      active[key as PremiumFeatureKey] = value;
    } else {
      changed = true;
    }
  }

  if (changed) {
    await saveUnlocks(active);
  }

  return active;
}

export async function isPremiumFeatureActive(feature: PremiumFeatureKey) {
  const unlocks = await getPremiumUnlocks();
  return Number(unlocks[feature] || 0) > Date.now();
}

export async function unlockPremiumFeature(
  feature: PremiumFeatureKey,
  durationMs: number = PREMIUM_FEATURE_DURATIONS_MS[feature],
) {
  const unlocks = await getPremiumUnlocks();
  const until = Date.now() + durationMs;
  unlocks[feature] = until;
  await saveUnlocks(unlocks);
  return until;
}
