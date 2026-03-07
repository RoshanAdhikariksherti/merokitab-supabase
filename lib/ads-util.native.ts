import { getAdMobRewardedUnitId } from "./ad-config";

/**
 * Native implementation of rewarded ads using react-native-google-mobile-ads.
 */
export async function runRewardedAd(): Promise<boolean | "SDK_MISSING" | "TIMEOUT"> {
    const adsModule = (() => {
        try {
            const { NativeModules } = require("react-native");
            if (!NativeModules.RNGoogleMobileAdsRewardedModule) {
                console.warn("RNGoogleMobileAdsRewardedModule not found in NativeModules");
                return null;
            }
            return require("react-native-google-mobile-ads");
        } catch (e) {
            console.warn("Failed to require react-native-google-mobile-ads", e);
            return null;
        }
    })();

    // FALLBACK: If SDK is missing (e.g. Expo Go), simulate an ad to allow testing
    if (!adsModule) {
        console.log("AdMob SDK missing. Using simulated ad fallback for testing...");
        return new Promise((resolve) => {
            setTimeout(() => resolve(true), 2000); // Simulate 2s ad load/show
        });
    }

    const { RewardedAd, RewardedAdEventType, AdEventType } = adsModule;
    const adUnitId = getAdMobRewardedUnitId();
    if (!adUnitId) {
        console.error("AdMob Rewarded Unit ID is missing");
        return false;
    }

    console.log("Starting rewarded ad for unit:", adUnitId);

    return new Promise<boolean | "TIMEOUT">((resolve) => {
        let rewarded = false;
        let isResolved = false;
        let unsubLoaded: () => void;
        let unsubReward: () => void;
        let unsubClosed: () => void;
        let unsubError: () => void;

        const cleanup = () => {
            clearTimeout(timeout);
            try {
                if (unsubLoaded) unsubLoaded();
                if (unsubReward) unsubReward();
                if (unsubClosed) unsubClosed();
                if (unsubError) unsubError();
            } catch (e) {
                console.warn("Error during ad listener cleanup:", e);
            }
        };

        const timeout = setTimeout(() => {
            if (!isResolved) {
                console.warn("Rewarded ad load timed out after 15s");
                cleanup();
                isResolved = true;
                resolve("TIMEOUT");
            }
        }, 15000);

        try {
            const ad = RewardedAd.createForAdRequest(adUnitId, {
                requestNonPersonalizedAdsOnly: true,
            });

            unsubLoaded = ad.addAdEventListener(RewardedAdEventType.LOADED, async () => {
                if (isResolved) return;
                console.log("Rewarded ad loaded, showing now...");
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

            unsubReward = ad.addAdEventListener(RewardedAdEventType.EARNED_REWARD, () => {
                console.log("User earned reward!");
                rewarded = true;
            });

            unsubClosed = ad.addAdEventListener(AdEventType.CLOSED, () => {
                console.log("Rewarded ad closed. Success:", rewarded);
                cleanup();
                if (!isResolved) {
                    isResolved = true;
                    resolve(rewarded);
                }
            });

            unsubError = ad.addAdEventListener(AdEventType.ERROR, (error: any) => {
                console.warn("RewardedAd error event:", error);
                cleanup();
                if (!isResolved) {
                    isResolved = true;
                    resolve(false);
                }
            });

            ad.load();
        } catch (error) {
            console.error("RewardedAd implementation logic error:", error);
            cleanup();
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
