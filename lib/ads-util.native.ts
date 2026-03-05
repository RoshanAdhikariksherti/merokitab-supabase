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
        const ad = RewardedAd.createForAdRequest(adUnitId, {
            requestNonPersonalizedAdsOnly: true,
        });

        const unsubLoaded = ad.addAdEventListener(AdEventType.LOADED, async () => {
            try {
                await ad.show();
            } catch {
                cleanup();
                resolve(false);
            }
        });

        const unsubReward = ad.addAdEventListener(RewardedAdEventType.EARNED_REWARD, () => {
            rewarded = true;
        });

        const unsubClosed = ad.addAdEventListener(AdEventType.CLOSED, () => {
            cleanup();
            resolve(rewarded);
        });

        const unsubError = ad.addAdEventListener(AdEventType.ERROR, () => {
            cleanup();
            resolve(false);
        });

        function cleanup() {
            unsubLoaded();
            unsubReward();
            unsubClosed();
            unsubError();
        }

        ad.load();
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
