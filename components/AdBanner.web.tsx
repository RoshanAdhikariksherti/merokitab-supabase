import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useSessionState } from "@/context/AppContext";
import { ADSENSE_SLOT_BANNER } from "@/lib/ad-config";
import { WebAdSense } from "@/components/WebAdSense";

interface AdBannerProps {
    size?: "banner" | "medium" | "large";
    style?: any;
}

export function AdBanner({ size = "banner", style }: AdBannerProps) {
    const { colors } = useSessionState();

    if (ADSENSE_SLOT_BANNER) {
        return (
            <View style={[styles.webWrap, style]}>
                <WebAdSense
                    slot={ADSENSE_SLOT_BANNER}
                    containerStyle={{ width: "100%" }}
                    adStyle={{ minHeight: size === "medium" ? 250 : 90 }}
                    format="auto"
                    responsive
                />
            </View>
        );
    }

    return (
        <View style={[styles.fallback, { backgroundColor: colors.card, borderColor: colors.border }, style]}>
            <Text style={[styles.fallbackText, { color: colors.textSecondary }]}>AdSense slot is not configured</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    webWrap: {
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
