import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useSessionState } from "@/context/AppContext";
import { getAdMobBannerUnitId } from "@/lib/ad-config";

function getGoogleAdsModule() {
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { NativeModules } = require("react-native");
        if (!NativeModules.RNGoogleMobileAdsModule && !NativeModules.RNGoogleMobileAdsRewardedModule) {
            return null;
        }
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        return require("react-native-google-mobile-ads");
    } catch {
        return null;
    }
}

export function AdBanner({ size = "banner", style }: { size?: "banner" | "medium" | "large"; style?: any }) {
    const { colors } = useSessionState();

    const adsModule = getGoogleAdsModule();
    if (!adsModule) {
        return (
            <View style={[styles.fallback, { backgroundColor: colors.card, borderColor: colors.border }, style]}>
                <Text style={[styles.fallbackText, { color: colors.textSecondary }]}>AdMob SDK unavailable in this build</Text>
            </View>
        );
    }

    const { BannerAd, BannerAdSize } = adsModule;
    const unitId = getAdMobBannerUnitId();
    if (!unitId) {
        return null;
    }
    const bannerSize =
        size === "medium"
            ? BannerAdSize.MEDIUM_RECTANGLE
            : size === "large"
                ? BannerAdSize.LARGE_BANNER
                : BannerAdSize.ANCHORED_ADAPTIVE_BANNER;

    return (
        <View style={[styles.mobileWrap, style]}>
            <BannerAd
                unitId={unitId}
                size={bannerSize}
                requestOptions={{ requestNonPersonalizedAdsOnly: true }}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    mobileWrap: {
        alignItems: "center",
        justifyContent: "center",
        marginHorizontal: 16,
        marginVertical: 8,
    },
    fallback: {
        marginHorizontal: 16,
        marginVertical: 8,
        minHeight: 72,
        borderWidth: 1,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 12,
    },
    fallbackText: {
        fontSize: 12,
        fontFamily: "Poppins_500Medium",
    },
});
