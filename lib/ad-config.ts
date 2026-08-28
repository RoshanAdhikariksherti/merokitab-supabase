import { Platform } from "react-native";

const TEST_ADMOB = {
  banner: "ca-app-pub-3940256099942544/6300978111",
  rewarded: "ca-app-pub-3940256099942544/5224354917",
};

const ADMOB_BANNER_ANDROID = process.env.EXPO_PUBLIC_ADMOB_BANNER_ANDROID?.trim();
const ADMOB_BANNER_IOS = process.env.EXPO_PUBLIC_ADMOB_BANNER_IOS?.trim();
const ADMOB_REWARDED_ANDROID = process.env.EXPO_PUBLIC_ADMOB_REWARDED_ANDROID?.trim();
const ADMOB_REWARDED_IOS = process.env.EXPO_PUBLIC_ADMOB_REWARDED_IOS?.trim();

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
