import React, { useEffect, useMemo, useState } from "react";
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    Pressable,
    Modal,
    ActivityIndicator,
    Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useSessionState } from "@/context/AppContext";
import { AdBanner } from "@/components/AdBanner";
import { WebAdSense } from "@/components/WebAdSense";
import { useMUI } from "@/components/MaterialUI";
import { ADSENSE_SLOT_FEATURES, hasAdSenseConfig } from "@/lib/ad-config";
import {
    getPremiumUnlocks,
    PREMIUM_FEATURE_DURATIONS_MS,
    type PremiumFeatureKey,
    unlockPremiumFeature,
} from "@/lib/premium-features";
import { runRewardedAd } from "@/lib/ads-util";

type FeatureModule = {
    id: string;
    title: string;
    subtitle: string;
    description: string;
    icon: string;
    color: string;
    channel: string;
    revenueHint: string;
    unlockKey?: PremiumFeatureKey;
};

const FEATURE_MODULES: FeatureModule[] = [
    {
        id: "video-ads",
        title: "Video Ads",
        subtitle: "Rewarded unlock",
        description: "Watch a short video ad to unlock image/PDF update while editing your book listing.",
        icon: "play-circle-outline",
        color: "#194a7a",
        channel: "Video Ads",
        revenueHint: "Rewarded ad earnings",
        unlockKey: "edit_media_unlock",
    },
    {
        id: "marketing-ads",
        title: "Marketing Ads",
        subtitle: "Nearby push",
        description: "Boost your listing to nearest buyers and sellers around your location area.",
        icon: "megaphone-outline",
        color: "#ff970d",
        channel: "Marketing Ads",
        revenueHint: "Local boost campaigns",
        unlockKey: "nearby_reach_boost",
    },
    {
        id: "google-ads",
        title: "Google Ads",
        subtitle: "AdMob placements",
        description: "Use Google ad inventory for banner/interstitial/rewarded monetization slots.",
        icon: "logo-google",
        color: "#0F766E",
        channel: "Google Ads",
        revenueHint: "CPM + CPC revenue",
    },
    {
        id: "custom-ads",
        title: "Custom Ads",
        subtitle: "Direct campaigns",
        description: "Run your own sponsored campaigns and push listings to wider audiences.",
        icon: "construct-outline",
        color: "#8b44a9",
        channel: "Custom Ads",
        revenueHint: "Direct advertiser deals",
        unlockKey: "wider_reach_boost",
    },
    {
        id: "affiliate",
        title: "Affiliate Links",
        subtitle: "Partner earning",
        description: "Earn commission by referring users to stationery, courses, and reading tools.",
        icon: "link-outline",
        color: "#0E7490",
        channel: "Affiliate",
        revenueHint: "Affiliate conversion payout",
    },
    {
        id: "referral",
        title: "Referral Program",
        subtitle: "Invite and earn",
        description: "Provide referral code rewards for inviting new buyers and sellers to the app.",
        icon: "people-outline",
        color: "#ffb716",
        channel: "Referral",
        revenueHint: "Referral bonus credits",
    },
    {
        id: "sponsored-listing",
        title: "Sponsored Listing",
        subtitle: "Top placement",
        description: "Let sellers pay to pin books in top grid positions and trending shelves.",
        icon: "trending-up-outline",
        color: "#fe423f",
        channel: "Sponsored",
        revenueHint: "Listing promotion fees",
    },
    {
        id: "commission-support",
        title: "Commission Support",
        subtitle: "Ad-based relief",
        description: "Watch ad rewards to activate temporary commission support for transaction fees.",
        icon: "cash-outline",
        color: "#42ab49",
        channel: "Commission",
        revenueHint: "Commission optimization",
        unlockKey: "commission_relief",
    },
];

function formatRemaining(untilMs: number) {
    const left = Math.max(0, untilMs - Date.now());
    const totalMinutes = Math.floor(left / (1000 * 60));
    const days = Math.floor(totalMinutes / (60 * 24));
    const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
    if (days > 0) return `${days}d ${hours}h left`;
    const minutes = totalMinutes % 60;
    return `${hours}h ${minutes}m left`;
}

export default function FeaturesScreen() {
    const insets = useSafeAreaInsets();
    const { colors, t } = useSessionState();
    const { showAlert, showToast } = useMUI();
    const [unlocks, setUnlocks] = useState<Partial<Record<PremiumFeatureKey, number>>>({});
    const [adLoadingFeature, setAdLoadingFeature] = useState<FeatureModule | null>(null);
    const [adLoadingText, setAdLoadingText] = useState("Loading rewarded ad...");

    useEffect(() => {
        void refreshUnlocks();
    }, []);

    const activeCount = useMemo(() => {
        return FEATURE_MODULES.filter((item) => item.unlockKey && isActive(item.unlockKey)).length;
    }, [unlocks]);

    async function refreshUnlocks() {
        const next = await getPremiumUnlocks();
        setUnlocks(next);
    }

    function isActive(feature?: PremiumFeatureKey) {
        if (!feature) return false;
        return Number(unlocks[feature] || 0) > Date.now();
    }

    async function applyFeatureActivation(feature: FeatureModule) {
        if (feature.unlockKey) {
            await unlockPremiumFeature(
                feature.unlockKey,
                PREMIUM_FEATURE_DURATIONS_MS[feature.unlockKey],
            );
            await refreshUnlocks();
            showToast(`${feature.title} is now active.`, "success");
            return;
        }
        showToast(`${feature.title} ad module is enabled.`, "success");
    }

    async function handleWatchAdFlow(feature: FeatureModule) {
        if (adLoadingFeature) return;
        setAdLoadingFeature(feature);
        try {
            if (Platform.OS === "web") {
                if (!hasAdSenseConfig(ADSENSE_SLOT_FEATURES)) {
                    showAlert({
                        title: "AdSense Not Configured",
                        message: "Set EXPO_PUBLIC_ADSENSE_CLIENT and EXPO_PUBLIC_ADSENSE_SLOT_FEATURES to use web ads.",
                        type: "warning",
                        confirmText: "OK",
                    });
                    return;
                }
                setAdLoadingText("Displaying AdSense placement...");
                await new Promise((resolve) => setTimeout(resolve, 1800));
                await applyFeatureActivation(feature);
                return;
            }

            setAdLoadingText("Loading rewarded ad...");
            const earned = await runRewardedAd();
            if (!earned) {
                showAlert({
                    title: "Ad Reward Not Completed",
                    message: "Please watch the full rewarded ad to activate this feature.",
                    type: "warning",
                    confirmText: "OK",
                });
                return;
            }

            await applyFeatureActivation(feature);
        } finally {
            setAdLoadingFeature(null);
        }
    }

    function handleFeaturePress(feature: FeatureModule) {
        if (feature.unlockKey && isActive(feature.unlockKey)) {
            showToast(`${feature.title} already active.`, "info");
            return;
        }

        showAlert({
            title: feature.title,
            message: feature.unlockKey
                ? "Watch a rewarded ad to activate this feature."
                : "Watch an ad to activate this monetization module.",
            type: "info",
            confirmText: "Watch Ad",
            cancelText: "Cancel",
            onConfirm: () => {
                void handleWatchAdFlow(feature);
            },
        });
    }

    return (
        <View style={[styles.container, { backgroundColor: colors.background }]}>
            <ScrollView contentContainerStyle={{ paddingBottom: 120 }} showsVerticalScrollIndicator={false}>
                <LinearGradient
                    colors={[colors.gradient1, colors.gradient2]}
                    style={[styles.header, { paddingTop: insets.top + 16 }]}
                >
                    <View style={styles.headerRow}>
                        {router.canGoBack() && (
                            <Pressable onPress={() => router.back()} style={styles.backBtn}>
                                <Ionicons name="arrow-back" size={24} color="#fff" />
                            </Pressable>
                        )}
                        <View style={{ flex: 1 }}>
                            <Text style={styles.headerTitle}>{t("ourFeature")}</Text>
                            <Text style={styles.headerSub}>{t("adMarketingEarning")}</Text>
                        </View>
                    </View>
                    <View style={styles.headerStats}>
                        <View style={styles.statBox}>
                            <Text style={styles.statValue}>{FEATURE_MODULES.length}</Text>
                            <Text style={styles.statLabel}>{t("totalModules")}</Text>
                        </View>
                        <View style={styles.statDivider} />
                        <View style={styles.statBox}>
                            <Text style={styles.statValue}>{activeCount}</Text>
                            <Text style={styles.statLabel}>{t("activeFeatures")}</Text>
                        </View>
                    </View>
                </LinearGradient>

                <View style={styles.content}>
                    <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>{t("featureGrid")}</Text>
                    <Text style={[styles.sectionSub, { color: colors.textSecondary }]}>
                        {t("featureDescription")}
                    </Text>
                    <AdBanner size="medium" />
                    {Platform.OS === "web" && ADSENSE_SLOT_FEATURES ? (
                        <View style={[styles.webAdWrap, { backgroundColor: colors.card, borderColor: colors.border }]}>
                            <WebAdSense
                                slot={ADSENSE_SLOT_FEATURES}
                                containerStyle={{ width: "100%" }}
                                adStyle={{ minHeight: 250 }}
                                format="auto"
                                responsive
                            />
                        </View>
                    ) : null}

                    <View style={styles.grid}>
                        {FEATURE_MODULES.map((feature) => {
                            const active = isActive(feature.unlockKey);
                            const remaining = feature.unlockKey ? Number(unlocks[feature.unlockKey] || 0) : 0;
                            return (
                                <View
                                    key={feature.id}
                                    style={[
                                        styles.card,
                                        { backgroundColor: colors.card, borderColor: colors.border, shadowColor: colors.cardShadow },
                                    ]}
                                >
                                    <View style={styles.cardTop}>
                                        <View style={[styles.iconWrap, { backgroundColor: feature.color + "1F" }]}>
                                            <Ionicons name={feature.icon as any} size={18} color={feature.color} />
                                        </View>
                                        <View style={[styles.channelChip, { backgroundColor: colors.surface }]}>
                                            <Text style={[styles.channelChipText, { color: colors.textSecondary }]} numberOfLines={1}>
                                                {feature.channel}
                                            </Text>
                                        </View>
                                    </View>

                                    <Text style={[styles.cardTitle, { color: colors.textPrimary }]} numberOfLines={2}>
                                        {feature.title}
                                    </Text>
                                    <Text style={[styles.cardSubtitle, { color: colors.primary }]}>{feature.subtitle}</Text>
                                    <Text style={[styles.cardDesc, { color: colors.textSecondary }]} numberOfLines={4}>
                                        {feature.description}
                                    </Text>
                                    <Text style={[styles.revenueText, { color: colors.textTertiary }]} numberOfLines={1}>
                                        {feature.revenueHint}
                                    </Text>

                                    <Text style={[styles.stateText, { color: active ? colors.success : colors.warning }]}>
                                        {active
                                            ? `${t("active")} - ${formatRemaining(remaining)}`
                                            : feature.unlockKey
                                                ? t("watchAdToActivate")
                                                : t("demoAdSupported")}
                                    </Text>

                                    <Pressable
                                        style={[styles.actionBtn, { backgroundColor: active ? colors.success : feature.color }]}
                                        onPress={() => handleFeaturePress(feature)}
                                    >
                                        <Text style={styles.actionBtnText}>{active ? t("manage") : t("watchAd")}</Text>
                                    </Pressable>
                                </View>
                            );
                        })}
                    </View>
                </View>
            </ScrollView>

            <Modal visible={!!adLoadingFeature} transparent animationType="fade">
                <View style={styles.modalOverlay}>
                    <View style={[styles.modalCard, { backgroundColor: colors.background }]}>
                        <View style={[styles.modalIconWrap, { backgroundColor: colors.primary + "18" }]}>
                            <ActivityIndicator size="large" color={colors.primary} />
                        </View>
                        <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>{t("preparingAd")}</Text>
                        <Text style={[styles.modalSub, { color: colors.textSecondary }]} numberOfLines={2}>
                            {adLoadingFeature?.title}
                        </Text>
                        <Text style={[styles.loadingText, { color: colors.textSecondary }]}>{adLoadingText}</Text>
                    </View>
                </View>
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    header: { paddingHorizontal: 16, paddingBottom: 20, borderBottomLeftRadius: 24, borderBottomRightRadius: 24 },
    backBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center", marginRight: 4 },
    headerRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    headerIconWrap: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
    headerTitle: { color: "#fff", fontSize: 20, fontFamily: "Poppins_700Bold" },
    headerSub: { color: "rgba(255,255,255,0.86)", fontSize: 12, fontFamily: "Poppins_400Regular", marginTop: 2 },
    headerStats: { flexDirection: "row", alignItems: "center", marginTop: 14, backgroundColor: "rgba(255,255,255,0.16)", borderRadius: 14, paddingVertical: 10 },
    statBox: { flex: 1, alignItems: "center" },
    statDivider: { width: 1, height: 20, backgroundColor: "rgba(255,255,255,0.28)" },
    statValue: { color: "#fff", fontSize: 18, fontFamily: "Poppins_700Bold" },
    statLabel: { color: "rgba(255,255,255,0.82)", fontSize: 10, fontFamily: "Poppins_500Medium" },
    content: { padding: 14 },
    sectionTitle: { fontSize: 16, fontFamily: "Poppins_700Bold" },
    sectionSub: { fontSize: 12, fontFamily: "Poppins_400Regular", marginTop: 2, marginBottom: 12 },
    webAdWrap: { borderWidth: 1, borderRadius: 12, marginHorizontal: 16, marginBottom: 12, paddingVertical: 8, paddingHorizontal: 8 },
    grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 10 },
    card: {
        width: "48.5%",
        borderRadius: 16,
        borderWidth: 1,
        padding: 10,
        minHeight: 230,
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 1,
        shadowRadius: 4,
        elevation: 2,
    },
    cardTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8, gap: 6 },
    iconWrap: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
    channelChip: { maxWidth: "70%", borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
    channelChipText: { fontSize: 10, fontFamily: "Poppins_600SemiBold" },
    cardTitle: { fontSize: 13, fontFamily: "Poppins_700Bold", minHeight: 34 },
    cardSubtitle: { fontSize: 11, fontFamily: "Poppins_600SemiBold", marginTop: 1, marginBottom: 6 },
    cardDesc: { fontSize: 11, lineHeight: 16, fontFamily: "Poppins_400Regular", minHeight: 64 },
    revenueHint: { fontSize: 10, fontFamily: "Poppins_500Medium", marginTop: 6 },
    revenueText: { fontSize: 10, fontFamily: "Poppins_500Medium", marginTop: 6 },
    stateText: { fontSize: 10, fontFamily: "Poppins_700Bold", marginTop: 6 },
    actionBtn: { marginTop: 8, minHeight: 32, borderRadius: 10, alignItems: "center", justifyContent: "center" },
    actionBtnText: { color: "#fff", fontSize: 11, fontFamily: "Poppins_700Bold" },
    modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center", padding: 20 },
    modalCard: { width: "100%", maxWidth: 320, borderRadius: 18, padding: 20, alignItems: "center", gap: 8 },
    modalIconWrap: { width: 74, height: 74, borderRadius: 37, alignItems: "center", justifyContent: "center" },
    modalTitle: { fontSize: 17, fontFamily: "Poppins_700Bold" },
    modalSub: { fontSize: 12, textAlign: "center", fontFamily: "Poppins_400Regular" },
    loadingText: { fontSize: 12, textAlign: "center", fontFamily: "Poppins_400Regular", marginTop: 4 },
});
