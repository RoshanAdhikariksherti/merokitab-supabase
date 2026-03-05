import { Platform } from "react-native";

const TEST_ADMOB = {
  androidAppId: "ca-app-pub-3940256099942544~3347511713",
  iosAppId: "ca-app-pub-3940256099942544~1458002511",
  banner: "ca-app-pub-3940256099942544/6300978111",
  interstitial: "ca-app-pub-3940256099942544/1033173712",
  rewarded: "ca-app-pub-3940256099942544/5224354917",
};

export const ADMOB_ANDROID_APP_ID =
  process.env.EXPO_PUBLIC_ADMOB_ANDROID_APP_ID?.trim() || TEST_ADMOB.androidAppId;
export const ADMOB_IOS_APP_ID =
  process.env.EXPO_PUBLIC_ADMOB_IOS_APP_ID?.trim() || TEST_ADMOB.iosAppId;

const ADMOB_BANNER_ANDROID = process.env.EXPO_PUBLIC_ADMOB_BANNER_ANDROID?.trim();
const ADMOB_BANNER_IOS = process.env.EXPO_PUBLIC_ADMOB_BANNER_IOS?.trim();
const ADMOB_REWARDED_ANDROID = process.env.EXPO_PUBLIC_ADMOB_REWARDED_ANDROID?.trim();
const ADMOB_REWARDED_IOS = process.env.EXPO_PUBLIC_ADMOB_REWARDED_IOS?.trim();
const ADMOB_INTERSTITIAL_ANDROID = process.env.EXPO_PUBLIC_ADMOB_INTERSTITIAL_ANDROID?.trim();
const ADMOB_INTERSTITIAL_IOS = process.env.EXPO_PUBLIC_ADMOB_INTERSTITIAL_IOS?.trim();

export const ADSENSE_CLIENT = process.env.EXPO_PUBLIC_ADSENSE_CLIENT?.trim() || "";
export const ADSENSE_SLOT_BANNER = process.env.EXPO_PUBLIC_ADSENSE_SLOT_BANNER?.trim() || "";
export const ADSENSE_SLOT_FEATURES = process.env.EXPO_PUBLIC_ADSENSE_SLOT_FEATURES?.trim() || "";

export function getAdMobBannerUnitId() {
  if (Platform.OS === "android") return ADMOB_BANNER_ANDROID || TEST_ADMOB.banner;
  if (Platform.OS === "ios") return ADMOB_BANNER_IOS || TEST_ADMOB.banner;
  return "";
}

export function getAdMobRewardedUnitId() {
  if (Platform.OS === "android") return ADMOB_REWARDED_ANDROID || TEST_ADMOB.rewarded;
  if (Platform.OS === "ios") return ADMOB_REWARDED_IOS || TEST_ADMOB.rewarded;
  return "";
}

export function getAdMobInterstitialUnitId() {
  if (Platform.OS === "android") return ADMOB_INTERSTITIAL_ANDROID || TEST_ADMOB.interstitial;
  if (Platform.OS === "ios") return ADMOB_INTERSTITIAL_IOS || TEST_ADMOB.interstitial;
  return "";
}

export function hasAdSenseConfig(slot?: string) {
  return Boolean(ADSENSE_CLIENT && (slot || ADSENSE_SLOT_BANNER || ADSENSE_SLOT_FEATURES));
}

