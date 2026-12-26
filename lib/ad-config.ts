import { Platform } from "react-native";

const GOOGLE_TEST_PUBLISHER_PREFIX = "ca-app-pub-3940256099942544";

const TEST_ADMOB = {
  android: {
    banner: "ca-app-pub-3940256099942544/6300978111",
    rewarded: "ca-app-pub-3940256099942544/5224354917",
  },
  ios: {
    banner: "ca-app-pub-3940256099942544/2934735716",
    rewarded: "ca-app-pub-3940256099942544/1712485313",
  },
};

// Keep direct dot-access constants so babel-preset-expo inlines EXPO_PUBLIC_* in release builds,
// while also checking bracket lookup for runtime/test overrides.
const STATIC_ENV = {
  EXPO_PUBLIC_ADMOB_BANNER_ANDROID: process.env.EXPO_PUBLIC_ADMOB_BANNER_ANDROID,
  EXPO_PUBLIC_ADMOB_BANNER_IOS: process.env.EXPO_PUBLIC_ADMOB_BANNER_IOS,
  EXPO_PUBLIC_ADMOB_REWARDED_ANDROID: process.env.EXPO_PUBLIC_ADMOB_REWARDED_ANDROID,
  EXPO_PUBLIC_ADMOB_REWARDED_IOS: process.env.EXPO_PUBLIC_ADMOB_REWARDED_IOS,
  EXPO_PUBLIC_ALLOW_TEST_ADS: process.env.EXPO_PUBLIC_ALLOW_TEST_ADS,
};

function readPublicEnv(key: keyof typeof STATIC_ENV): string | undefined {
  return process.env[key] ?? STATIC_ENV[key];
}

function isTestAdsAllowed(): boolean {
  const isDev = typeof __DEV__ !== "undefined" && Boolean(__DEV__);
  return isDev || readPublicEnv("EXPO_PUBLIC_ALLOW_TEST_ADS")?.trim() === "true";
}

function resolveUnitId(configured: string | undefined, testFallback: string, label: string): string {
  const trimmed = configured?.trim() || "";
  const allowTest = isTestAdsAllowed();

  if (trimmed) {
    if (!allowTest && trimmed.startsWith(GOOGLE_TEST_PUBLISHER_PREFIX)) {
      console.warn(`[AdMob] Refusing Google test ${label} unit ID in production build.`);
      return "";
    }
    return trimmed;
  }

  if (allowTest) {
    return testFallback;
  }

  console.warn(`[AdMob] Missing production ${label} unit ID; ads disabled for this placement.`);
  return "";
}

export function getAdMobBannerUnitId(): string {
  if (Platform.OS === "android") {
    return resolveUnitId(readPublicEnv("EXPO_PUBLIC_ADMOB_BANNER_ANDROID"), TEST_ADMOB.android.banner, "Android banner");
  }
  if (Platform.OS === "ios") {
    return resolveUnitId(readPublicEnv("EXPO_PUBLIC_ADMOB_BANNER_IOS"), TEST_ADMOB.ios.banner, "iOS banner");
  }
  return "";
}

export function getAdMobRewardedUnitId(): string {
  if (Platform.OS === "android") {
    return resolveUnitId(readPublicEnv("EXPO_PUBLIC_ADMOB_REWARDED_ANDROID"), TEST_ADMOB.android.rewarded, "Android rewarded");
  }
  if (Platform.OS === "ios") {
    return resolveUnitId(readPublicEnv("EXPO_PUBLIC_ADMOB_REWARDED_IOS"), TEST_ADMOB.ios.rewarded, "iOS rewarded");
  }
  return "";
}
