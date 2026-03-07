import { getAdMobRewardedUnitId } from "./ad-config";

/**
 * Native implementation of rewarded ads using react-native-google-mobile-ads.
 */
export async function runRewardedAd(): Promise<boolean> {
    const adsModule = (() => {
        try {
            const { NativeModules } = require("react-native");
            if (!NativeModules.RNGoogleMobileAdsRewardedModule) return null;
            return require("react-native-google-mobile-ads");
        } catch {
            return null;
        }
    })();

    if (!adsModule) return false;

    const { RewardedAd, RewardedAdEventType, AdEventType } = adsModule;
    const adUnitId = getAdMobRewardedUnitId();
    if (!adUnitId) return false;

    return new Promise<boolean>((resolve) => {
        let rewarded = false;
        let isResolved = false;

        const timeout = setTimeout(() => {
            if (!isResolved) {
                console.warn("Rewarded ad load timed out after 15s");
                cleanup();
                isResolved = true;
                resolve(false);
            }
        }, 15000);

        try {
            const ad = RewardedAd.createForAdRequest(adUnitId, {
                requestNonPersonalizedAdsOnly: true,
            });

            function cleanup() {
                clearTimeout(timeout);
                try {
                    unsubLoaded();
                    unsubReward();
                    unsubClosed();
                    unsubError();
                } catch { }
            }

            const unsubLoaded = ad.addAdEventListener(RewardedAdEventType.LOADED, async () => {
                if (isResolved) return;
                try {
                    await ad.show();
                } catch (e) {
                    console.error("Failed to show rewarded ad:", e);
                    cleanup();
                    if (!isResolved) {
                        isResolved = true;
                        resolve(false);
                    }
                }
            });

            const unsubReward = ad.addAdEventListener(RewardedAdEventType.EARNED_REWARD, () => {
                rewarded = true;
            });

            const unsubClosed = ad.addAdEventListener(AdEventType.CLOSED, () => {
                cleanup();
                if (!isResolved) {
                    isResolved = true;
                    resolve(rewarded);
                }
            });

            const unsubError = ad.addAdEventListener(AdEventType.ERROR, (error: any) => {
                console.warn("RewardedAd error event:", error);
                cleanup();
                if (!isResolved) {
                    isResolved = true;
                    resolve(false);
                }
            });

            ad.load();
        } catch (error) {
            console.error("RewardedAd initialization error:", error);
            clearTimeout(timeout);
            if (!isResolved) {
                isResolved = true;
                resolve(false);
            }
        }
    });
}

/**
 * Native implementation of AdMob initialization.
 */
export async function initializeAds(): Promise<void> {
    try {
        const { NativeModules } = require("react-native");
        if (NativeModules.RNGoogleMobileAdsModule) {
            const adsModule = require("react-native-google-mobile-ads");
            const mobileAds = adsModule?.default;
            if (typeof mobileAds === "function") {
                void mobileAds().initialize();
            }
        }
    } catch {
        // AdMob is optional
    }
}
