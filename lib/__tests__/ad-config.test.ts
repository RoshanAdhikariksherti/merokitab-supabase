import { Platform } from "react-native";
import { getAdMobBannerUnitId, getAdMobRewardedUnitId } from "../ad-config";

describe("lib/ad-config", () => {
  const originalEnv = { ...process.env };
  const originalDev = (globalThis as unknown as { __DEV__?: boolean }).__DEV__;
  const originalPlatform = Platform.OS;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.EXPO_PUBLIC_ADMOB_BANNER_ANDROID;
    delete process.env.EXPO_PUBLIC_ADMOB_BANNER_IOS;
    delete process.env.EXPO_PUBLIC_ADMOB_REWARDED_ANDROID;
    delete process.env.EXPO_PUBLIC_ADMOB_REWARDED_IOS;
    delete process.env.EXPO_PUBLIC_ALLOW_TEST_ADS;
    (globalThis as unknown as { __DEV__?: boolean }).__DEV__ = true;
    Object.defineProperty(Platform, "OS", { value: "android", configurable: true });
  });

  afterAll(() => {
    process.env = originalEnv;
    (globalThis as unknown as { __DEV__?: boolean }).__DEV__ = originalDev;
    Object.defineProperty(Platform, "OS", { value: originalPlatform, configurable: true });
  });

  it("returns platform-specific Google test IDs in dev when env vars are unset", () => {
    expect(getAdMobBannerUnitId()).toBe("ca-app-pub-3940256099942544/6300978111");
    expect(getAdMobRewardedUnitId()).toBe("ca-app-pub-3940256099942544/5224354917");

    Object.defineProperty(Platform, "OS", { value: "ios", configurable: true });
    expect(getAdMobBannerUnitId()).toBe("ca-app-pub-3940256099942544/2934735716");
    expect(getAdMobRewardedUnitId()).toBe("ca-app-pub-3940256099942544/1712485313");
  });

  it("refuses fallback test IDs in production builds when env vars are missing", () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    (globalThis as unknown as { __DEV__?: boolean }).__DEV__ = false;

    expect(getAdMobBannerUnitId()).toBe("");
    expect(getAdMobRewardedUnitId()).toBe("");
    expect(warnSpy).toHaveBeenCalledTimes(2);
    warnSpy.mockRestore();
  });

  it("rejects Google test publisher IDs in production builds", () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    (globalThis as unknown as { __DEV__?: boolean }).__DEV__ = false;
    process.env.EXPO_PUBLIC_ADMOB_BANNER_ANDROID = "ca-app-pub-3940256099942544/6300978111";

    expect(getAdMobBannerUnitId()).toBe("");
    warnSpy.mockRestore();
  });

  it("returns configured production unit IDs in production builds", () => {
    (globalThis as unknown as { __DEV__?: boolean }).__DEV__ = false;
    process.env.EXPO_PUBLIC_ADMOB_BANNER_ANDROID = "ca-app-pub-1234567890123456/1111111111";
    process.env.EXPO_PUBLIC_ADMOB_REWARDED_ANDROID = "ca-app-pub-1234567890123456/2222222222";

    expect(getAdMobBannerUnitId()).toBe("ca-app-pub-1234567890123456/1111111111");
    expect(getAdMobRewardedUnitId()).toBe("ca-app-pub-1234567890123456/2222222222");
  });
});
