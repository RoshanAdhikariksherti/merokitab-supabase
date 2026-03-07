/**
 * Web/Default implementation of rewarded ads.
 */
export async function runRewardedAd(): Promise<boolean | "SDK_MISSING" | "TIMEOUT"> {
    return false;
}

/**
 * Web/Default implementation of ad initialization.
 */
export async function initializeAds(): Promise<void> {
    // No-op on web
}
