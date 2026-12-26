import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Switch,
  Platform,
  TextInput,
  Modal,
  KeyboardAvoidingView,
  Linking,
  ActivityIndicator,
} from "react-native";
import { Image } from "expo-image";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { safeBack } from "@/lib/navigation";
import * as Haptics from "expo-haptics";
import { useSessionState } from "@/context/AppContext";
import { useMUI } from "@/components/MaterialUI";
import { type ThemeName } from "@/constants/colors";
import { runRewardedAd } from "@/lib/ads-util";
import { buildSupportBotReply, supportBotSuggestions } from "@/lib/support-bot";
import { deleteAccount, submitReport } from "@/lib/supabase-data";
import { clearCatalogCache } from "@/lib/catalog-cache";
import { supabase } from "@/lib/supabase";

import {
  UNLOCKED_THEMES_KEY,
  PRIVACY_POLICY_TEXT,
  TERMS_OF_SERVICE_TEXT,
  FEEDBACK_TYPES,
  THEME_OPTIONS,
  PREMIUM_THEMES,
} from "@/constants/settings-content";

const APP_VERSION = Constants.expoConfig?.version || "1.0.0";

// Wallet points and premium unlocks remain device-local until server-owned ledger RPCs are live.
const SHOW_REWARDS_UI = false;

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const {
    colors,
    theme,
    setTheme,
    profile,
    logout,
    notificationPrefs,
    setNotificationPref,
  } = useSessionState();
  const { showAlert, showLogoutConfirm, showToast } = useMUI();
  const topInset = Platform.OS === "web" ? 67 : insets.top;

  const prefs = notificationPrefs ?? { all: true, orders: true, chats: true };
  const notifs = prefs.all;
  const orderNotifs = prefs.orders;
  const chatNotifs = prefs.chats;

  const [showChatbot, setShowChatbot] = useState(false);
  const [supportTab, setSupportTab] = useState<"bot" | "ticket">("bot");
  const [chatbotInput, setChatbotInput] = useState("");
  const [chatbotLoading, setChatbotLoading] = useState(false);
  const [chatbotSuggestions, setChatbotSuggestions] = useState<string[]>(() => supportBotSuggestions());
  const [chatbotMessages, setChatbotMessages] = useState<{ role: "user" | "bot"; text: string }[]>([
    {
      role: "bot",
      text: "Namaste! I am Mero Kitab Support Bot. Ask about buying, selling, softcopy PDFs, verification, themes, notifications, or report an issue directly to our team.",
    },
  ]);
  const chatScrollRef = useRef<ScrollView | null>(null);

  const [feedbackType, setFeedbackType] = useState<string>("bug_report");
  const [feedbackText, setFeedbackText] = useState("");
  const [submittingFeedback, setSubmittingFeedback] = useState(false);

  const [adLoading, setAdLoading] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const unlockInFlightRef = useRef(false);
  const [unlockedThemes, setUnlockedThemes] = useState<string[]>([]);

  const [showAccountInfoModal, setShowAccountInfoModal] = useState(false);
  const [showDeleteAccount, setShowDeleteAccount] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [isOAuthOnlyAccount, setIsOAuthOnlyAccount] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadUnlockedThemes() {
      const merged = new Set<string>();
      try {
        const saved = await AsyncStorage.getItem(UNLOCKED_THEMES_KEY);
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            for (const key of parsed) {
              if (typeof key === "string") merged.add(key);
            }
          }
        }
      } catch (e) {
        if (__DEV__) console.log("Error loading unlocked themes", e);
      }

      // Also merge cloud-synced unlocked themes from Supabase user_metadata when available.
      try {
        const authResult = await supabase?.auth?.getUser?.();
        const remote = authResult?.data?.user?.user_metadata?.mk_unlocked_themes;
        if (Array.isArray(remote)) {
          for (const key of remote) {
            if (typeof key === "string") merged.add(key);
          }
        }
      } catch {
        // Offline or mocked client — local cache remains source of truth.
      }

      if (active && merged.size > 0) {
        setUnlockedThemes(Array.from(merged));
      }
    }

    void loadUnlockedThemes();
    return () => {
      active = false;
    };
  }, []);

  async function unlockTheme(key: string) {
    if (unlockInFlightRef.current) return;
    unlockInFlightRef.current = true;
    setAdLoading(true);
    showToast("Preparing Ad...", "info", 1500);
    try {
      const result = await runRewardedAd();
      if (result === true) {
        // Read latest persisted list so rapid unlocks never drop a previous entry.
        const current = new Set<string>(unlockedThemes);
        try {
          const raw = await AsyncStorage.getItem(UNLOCKED_THEMES_KEY);
          if (raw) {
            const parsed: unknown = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              for (const item of parsed) {
                if (typeof item === "string") current.add(item);
              }
            }
          }
        } catch {
          // ignore corrupt storage
        }
        current.add(key);
        const updated = Array.from(current);
        setUnlockedThemes(updated);
        await AsyncStorage.setItem(UNLOCKED_THEMES_KEY, JSON.stringify(updated));
        void supabase?.auth?.updateUser?.({ data: { mk_unlocked_themes: updated } })?.catch?.(() => {});
        await setTheme(key as ThemeName);
        showToast("Theme unlocked and applied!", "success");
      } else if (result === "SDK_MISSING") {
        showAlert({
          title: "AdMob Unavailable",
          message:
            "The AdMob SDK is not available in this build (e.g. Expo Go). Please use a development build with native modules to unlock themes via ads.",
          type: "error",
          confirmText: "OK",
        });
      } else if (result === "TIMEOUT") {
        showAlert({
          title: "Ad Loading Timeout",
          message: "The ad took too long to load. Please check your internet connection and try again.",
          type: "warning",
          confirmText: "Try Again",
        });
      } else {
        showAlert({
          title: "Ad Failed",
          message:
            "We couldn't load the reward video. This can happen due to network issues or if no ads are currently available.",
          type: "warning",
          confirmText: "OK",
        });
      }
    } catch (err) {
      console.error("Theme unlock error:", err);
      showToast("Theme unlock failed. Please try again later.", "error");
    } finally {
      unlockInFlightRef.current = false;
      setAdLoading(false);
    }
  }

  async function handleChatbotSend(preset?: string) {
    const q = (preset ?? chatbotInput).trim();
    if (!q || chatbotLoading) return;
    setChatbotInput("");
    setChatbotMessages((prev) => [...prev, { role: "user" as const, text: q }]);
    setChatbotLoading(true);
    try {
      const answer = buildSupportBotReply(q);
      const suggestions = supportBotSuggestions();
      setChatbotMessages((prev) => [
        ...prev,
        { role: "bot", text: String(answer || "Please ask with a little more detail.") },
      ]);
      setChatbotSuggestions(Array.isArray(suggestions) ? suggestions.slice(0, 4) : []);
    } catch {
      setChatbotMessages((prev) => [
        ...prev,
        {
          role: "bot",
          text: "Support is temporarily unavailable. Switch to the Report Issue tab to send your message directly to our team.",
        },
      ]);
    } finally {
      setChatbotLoading(false);
    }
  }

  async function handleSubmitSupportTicket() {
    const clean = feedbackText.trim();
    if (clean.length < 10) {
      showToast("Please describe your issue in at least 10 characters.", "warning");
      return;
    }
    setSubmittingFeedback(true);
    try {
      const res = await submitReport({
        reportType: feedbackType,
        description: `[Settings Support v${APP_VERSION}] ${clean}`,
      });
      setFeedbackText("");
      showToast(res?.message || "Your message has been sent to Mero Kitab support.", "success");
      setSupportTab("bot");
      setShowChatbot(false);
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "Could not send your report. Please try again.",
        "error",
      );
    } finally {
      setSubmittingFeedback(false);
    }
  }

  async function handleClearCache() {
    if (clearingCache) return;
    setClearingCache(true);
    try {
      await clearCatalogCache();
      showToast("Cached listings cleared. Fresh data will load automatically.", "success");
    } catch {
      showToast("Could not clear cache right now.", "error");
    } finally {
      setClearingCache(false);
    }
  }

  async function handleThemeChange(key: ThemeName) {
    if (Platform.OS !== "web") await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    if (key.startsWith("premium-") && !unlockedThemes.includes(key)) {
      await unlockTheme(key);
      return;
    }

    await setTheme(key);
    showToast("Theme updated & synced.", "success", 1400);
  }

  useEffect(() => {
    if (!showDeleteAccount) return;
    let active = true;
    async function detectAuthProvider() {
      try {
        const sessionResult = await supabase?.auth?.getSession?.();
        const user = sessionResult?.data?.session?.user;
        if (!active || !user) return;
        const providers = Array.isArray(user.app_metadata?.providers)
          ? user.app_metadata.providers.map((p: unknown) => String(p).toLowerCase())
          : [];
        const hasEmailIdentity =
          providers.includes("email") ||
          String(user.app_metadata?.provider || "").toLowerCase() === "email" ||
          (Array.isArray(user.identities) && user.identities.some((id) => String(id.provider || "").toLowerCase() === "email"));
        setIsOAuthOnlyAccount(!hasEmailIdentity);
      } catch {
        if (active) setIsOAuthOnlyAccount(false);
      }
    }
    void detectAuthProvider();
    return () => {
      active = false;
    };
  }, [showDeleteAccount]);

  async function handleDeleteAccount() {
    if (isOAuthOnlyAccount) {
      if (deletePassword.trim().toUpperCase() !== "DELETE") {
        setDeleteError("Type DELETE to confirm deleting your account.");
        return;
      }
    } else if (!deletePassword.trim()) {
      setDeleteError("Enter your password to continue.");
      return;
    }
    setDeletingAccount(true);
    setDeleteError("");
    try {
      if (isOAuthOnlyAccount) {
        await deleteAccount({ confirmation: deletePassword.trim().toUpperCase() });
      } else {
        await deleteAccount(deletePassword);
      }
      setShowDeleteAccount(false);
      setDeletePassword("");
      showToast("Your account and data have been deleted.", "success", 3000, "Account Deleted");
      await logout();
      router.replace("/login");
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Could not delete the account.");
    } finally {
      setDeletingAccount(false);
    }
  }

  function handleLogout() {
    showLogoutConfirm(async () => {
      await logout();
      showToast("Logged out successfully.", "info");
      router.replace("/login");
    });
  }

  async function handleRateApp() {
    const url =
      Platform.OS === "android"
        ? "https://play.google.com/store/search?q=Mero%20Kitab&c=apps"
        : "https://apps.apple.com/";
    try {
      const canOpen = await Linking.canOpenURL(url);
      if (!canOpen) {
        showAlert({
          title: "Rate Our App",
          message: "Store link is not available on this device.",
          type: "warning",
          confirmText: "OK",
        });
        return;
      }
      await Linking.openURL(url);
      showToast("Thank you for rating Mero Kitab!", "success", 2200, "Rate App");
    } catch {
      showAlert({
        title: "Rate Our App",
        message: "Could not open app store link.",
        type: "error",
        confirmText: "OK",
      });
    }
  }

  const displayName = profile?.name?.trim() || "User";
  const hasPhone = Boolean(profile?.phone?.trim());

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={{ paddingBottom: 120 }} showsVerticalScrollIndicator={false}>
        {/* Header */}
        <LinearGradient
          colors={[colors.gradient1, colors.gradient2]}
          style={[styles.header, { paddingTop: topInset + 20 }]}
        >
          <View style={styles.headerTop}>
            <Pressable onPress={() => safeBack()} style={styles.backBtn}>
              <Ionicons name="arrow-back" size={24} color="#fff" />
            </Pressable>
            <Text style={styles.headerTitle}>Settings</Text>
            <View style={{ width: 40 }} />
          </View>

          <View style={styles.profileSection}>
            <View style={[styles.avatar, { borderColor: "rgba(255,255,255,0.4)" }]}>
              {profile.imageUri ? (
                <Image
                  source={{ uri: profile.imageUri }}
                  style={styles.avatarImg}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                />
              ) : (
                <Text style={styles.avatarText}>{displayName.charAt(0).toUpperCase()}</Text>
              )}
            </View>
            <View style={styles.profileInfo}>
              <Text style={styles.name} numberOfLines={1}>{displayName}</Text>
              <Text style={styles.email} numberOfLines={1}>{profile.email || "User Account"}</Text>
              {hasPhone ? (
                <View style={styles.verifiedPill}>
                  <Ionicons name="checkmark-circle" size={11} color="#fff" />
                  <Text style={styles.verifiedPillText}>Phone linked</Text>
                </View>
              ) : null}
            </View>
            <Pressable style={styles.editBtn} onPress={() => router.push("/edit-profile")}>
              <Ionicons name="create-outline" size={20} color="#fff" />
            </Pressable>
          </View>
        </LinearGradient>

        <View style={styles.content}>
          {/* Appearance */}
          <SectionTitle title="Appearance" icon="color-palette-outline" colors={colors} />
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.themeHeaderRow}>
              <Text style={[styles.cardSub, { color: colors.textTertiary }]}>Standard Themes</Text>
              <Text style={[styles.syncHint, { color: colors.primary }]}>Synced</Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.themeRow}>
              {THEME_OPTIONS.map((opt) => (
                <ThemeButton
                  key={opt.key}
                  opt={opt}
                  currentTheme={theme}
                  onPress={handleThemeChange}
                  colors={colors}
                />
              ))}
            </ScrollView>

            <Text style={[styles.cardSub, { color: colors.textTertiary, marginTop: 16 }]}>
              Premium Aether Themes
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.themeRow}>
              {PREMIUM_THEMES.map((opt) => (
                <ThemeButton
                  key={opt.key}
                  opt={opt}
                  currentTheme={theme}
                  locked={!unlockedThemes.includes(opt.key)}
                  onPress={handleThemeChange}
                  colors={colors}
                />
              ))}
            </ScrollView>
          </View>

          {/* Notifications */}
          <SectionTitle title="Notifications" icon="notifications-outline" colors={colors} />
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <SettingRow
              icon="notifications-outline"
              label="All Notifications"
              subtitle={notifs ? "OS alerts & sounds enabled" : "All OS alerts are muted"}
              colors={colors}
              right={
                <Switch
                  value={notifs}
                  onValueChange={(value) => {
                    void setNotificationPref?.({ all: value });
                  }}
                  trackColor={{ false: colors.border, true: colors.primary }}
                  thumbColor="#fff"
                />
              }
            />
            <SettingRow
              icon="bag-outline"
              label="Order Updates"
              subtitle={notifs ? "Payments, pickups & status changes" : "Turn on All Notifications first"}
              dimmed={!notifs}
              colors={colors}
              right={
                <Switch
                  value={orderNotifs}
                  disabled={!notifs}
                  onValueChange={(value) => {
                    void setNotificationPref?.({ orders: value });
                  }}
                  trackColor={{ false: colors.border, true: colors.primary }}
                  thumbColor="#fff"
                />
              }
            />
            <SettingRow
              icon="chatbubble-outline"
              label="New Messages"
              subtitle={notifs ? "Buyer & seller chat alerts" : "Turn on All Notifications first"}
              dimmed={!notifs}
              colors={colors}
              last
              right={
                <Switch
                  value={chatNotifs}
                  disabled={!notifs}
                  onValueChange={(value) => {
                    void setNotificationPref?.({ chats: value });
                  }}
                  trackColor={{ false: colors.border, true: colors.primary }}
                  thumbColor="#fff"
                />
              }
            />
          </View>

          {/* Account */}
          <SectionTitle title="Account & Activity" icon="person-outline" colors={colors} />
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <SettingRow
              icon="information-circle-outline"
              label="Account Info"
              subtitle={profile.email || "View account details"}
              colors={colors}
              onPress={() => setShowAccountInfoModal(true)}
            />
            <SettingRow
              icon="create-outline"
              label="Edit Profile"
              subtitle="Name, avatar, bio & location"
              colors={colors}
              onPress={() => router.push("/edit-profile")}
            />
            <SettingRow
              icon="logo-whatsapp"
              label="WhatsApp & Phone Verification"
              subtitle={hasPhone ? profile.phone : "Link your phone for trust"}
              colors={colors}
              onPress={() => router.push("/verify-phone" as any)}
            />
            <SettingRow
              icon="receipt-outline"
              label="Transaction History"
              subtitle="View orders & downloadable statements"
              colors={colors}
              onPress={() => router.push("/transactions")}
            />
            <SettingRow
              icon="sparkles-outline"
              label="Clear Cached Books"
              subtitle="Free local storage & refresh listings"
              colors={colors}
              onPress={() => { void handleClearCache(); }}
              right={clearingCache ? <ActivityIndicator size="small" color={colors.primary} /> : undefined}
            />

            {SHOW_REWARDS_UI && (
              <SettingRow
                icon="wallet-outline"
                label="Wallet"
                colors={colors}
                onPress={() => router.push("/wallet")}
              />
            )}
            {SHOW_REWARDS_UI && (
              <SettingRow
                icon="disc-outline"
                label="Collect & Grab points"
                colors={colors}
                onPress={() => router.push("/features")}
              />
            )}

            <SettingRow
              icon="shield-checkmark-outline"
              label="Privacy Policy"
              subtitle="How we store and protect your data"
              colors={colors}
              onPress={() =>
                showAlert({
                  title: "Privacy Policy",
                  message: PRIVACY_POLICY_TEXT,
                  type: "info",
                  confirmText: "OK",
                })
              }
              last
            />
          </View>

          {/* Support */}
          <SectionTitle title="Support & Legal" icon="help-circle-outline" colors={colors} />
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <SettingRow
              icon="chatbubbles-outline"
              label="Contact Us / Help"
              subtitle="Instant bot help or report an issue"
              colors={colors}
              onPress={() => {
                setSupportTab("bot");
                setShowChatbot(true);
              }}
            />
            <SettingRow
              icon="information-circle-outline"
              label="About Mero Kitab"
              subtitle={`Version ${APP_VERSION}`}
              colors={colors}
              onPress={() =>
                showAlert({
                  title: "About Mero Kitab",
                  message: `Mero Kitab v${APP_VERSION} — Nepal's community marketplace for buying & selling second-hand and digital books.`,
                  type: "info",
                  confirmText: "OK",
                })
              }
            />
            <SettingRow
              icon="document-outline"
              label="Terms of Service"
              subtitle="Marketplace & softcopy guidelines"
              colors={colors}
              onPress={() =>
                showAlert({
                  title: "Terms of Service",
                  message: TERMS_OF_SERVICE_TEXT,
                  type: "info",
                  confirmText: "OK",
                })
              }
            />
            <SettingRow
              icon="star-outline"
              label="Rate Our App"
              subtitle="Share your feedback on the store"
              colors={colors}
              onPress={handleRateApp}
            />
            <SettingRow
              icon="trash-outline"
              label="Delete Account"
              subtitle="Permanently remove account & data"
              colors={colors}
              color={colors.error}
              onPress={() => {
                setDeletePassword("");
                setDeleteError("");
                setShowDeleteAccount(true);
              }}
            />
            <SettingRow
              icon="log-out-outline"
              label="Logout"
              colors={colors}
              color={colors.error}
              last
              onPress={handleLogout}
            />
          </View>

          {/* Delete Account Modal */}
          <Modal
            visible={showDeleteAccount}
            animationType="fade"
            transparent
            onRequestClose={() => {
              if (!deletingAccount) setShowDeleteAccount(false);
            }}
          >
            <KeyboardAvoidingView
              style={styles.deleteOverlay}
              behavior={Platform.OS === "ios" ? "padding" : undefined}
            >
              <View style={[styles.deleteCard, { backgroundColor: colors.card }]}>
                <View style={[styles.deleteIconWrap, { backgroundColor: colors.error + "18" }]}>
                  <Ionicons name="warning-outline" size={26} color={colors.error} />
                </View>
                <Text style={[styles.deleteTitle, { color: colors.textPrimary }]}>Delete your account?</Text>
                <Text style={[styles.deleteBody, { color: colors.textSecondary }]}>
                  This permanently removes your listings, orders, messages and profile. It cannot be undone.
                </Text>
                <TextInput
                  style={[
                    styles.deleteInput,
                    { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.inputBg },
                  ]}
                  placeholder={isOAuthOnlyAccount ? "Type DELETE to confirm" : "Enter your password to confirm"}
                  placeholderTextColor={colors.textTertiary}
                  secureTextEntry={!isOAuthOnlyAccount}
                  autoCapitalize={isOAuthOnlyAccount ? "characters" : "none"}
                  value={deletePassword}
                  onChangeText={(text) => {
                    setDeletePassword(text);
                    if (deleteError) setDeleteError("");
                  }}
                  editable={!deletingAccount}
                />
                {deleteError ? (
                  <Text style={[styles.deleteError, { color: colors.error }]}>{deleteError}</Text>
                ) : null}
                <View style={styles.deleteActions}>
                  <Pressable
                    style={[styles.deleteCancelBtn, { borderColor: colors.border }]}
                    onPress={() => setShowDeleteAccount(false)}
                    disabled={deletingAccount}
                  >
                    <Text style={[styles.deleteCancelText, { color: colors.textSecondary }]}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    style={[
                      styles.deleteConfirmBtn,
                      { backgroundColor: colors.error, opacity: deletingAccount ? 0.7 : 1 },
                    ]}
                    onPress={() => { void handleDeleteAccount(); }}
                    disabled={deletingAccount}
                  >
                    {deletingAccount ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Text style={styles.deleteConfirmText}>Delete</Text>
                    )}
                  </Pressable>
                </View>
              </View>
            </KeyboardAvoidingView>
          </Modal>

          {/* Support Bot & Issue Report Modal */}
          <Modal
            visible={showChatbot}
            animationType="slide"
            transparent
            onRequestClose={() => setShowChatbot(false)}
          >
            <KeyboardAvoidingView
              style={{ flex: 1 }}
              behavior={Platform.OS === "ios" ? "padding" : undefined}
            >
              <View style={styles.chatbotOverlay}>
                <View style={[styles.chatbotContainer, { backgroundColor: colors.background }]}>
                  <View style={[styles.chatbotHeader, { backgroundColor: colors.primary }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.chatbotTitle}>Mero Kitab Support</Text>
                      <Text style={styles.chatbotSubtitle}>
                        {supportTab === "bot" ? "Instant Assistant" : "Direct Backend Ticket"}
                      </Text>
                    </View>
                    <Pressable onPress={() => setShowChatbot(false)} style={styles.chatbotClose}>
                      <Ionicons name="close" size={22} color="#fff" />
                    </Pressable>
                  </View>

                  <View style={[styles.supportTabs, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
                    <Pressable
                      onPress={() => setSupportTab("bot")}
                      style={[
                        styles.supportTabBtn,
                        supportTab === "bot" && { backgroundColor: colors.primary },
                      ]}
                    >
                      <Text
                        style={[
                          styles.supportTabText,
                          { color: supportTab === "bot" ? "#fff" : colors.textSecondary },
                        ]}
                      >
                        Quick Help Bot
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setSupportTab("ticket")}
                      style={[
                        styles.supportTabBtn,
                        supportTab === "ticket" && { backgroundColor: colors.primary },
                      ]}
                    >
                      <Text
                        style={[
                          styles.supportTabText,
                          { color: supportTab === "ticket" ? "#fff" : colors.textSecondary },
                        ]}
                      >
                        Report Issue
                      </Text>
                    </Pressable>
                  </View>

                  {supportTab === "bot" ? (
                    <>
                      <ScrollView
                        ref={chatScrollRef}
                        style={styles.chatbotMessages}
                        contentContainerStyle={{ padding: 12, gap: 10 }}
                        keyboardShouldPersistTaps="handled"
                        onContentSizeChange={() => chatScrollRef.current?.scrollToEnd({ animated: true })}
                      >
                        {chatbotMessages.map((m, i) => (
                          <View
                            key={i}
                            style={[
                              styles.chatbotMsgRow,
                              m.role === "user" ? { alignItems: "flex-end" } : { alignItems: "flex-start" },
                            ]}
                          >
                            <View
                              style={[
                                styles.chatbotBubble,
                                { backgroundColor: m.role === "user" ? colors.primary : colors.card },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.chatbotBubbleText,
                                  { color: m.role === "user" ? "#fff" : colors.textPrimary },
                                ]}
                              >
                                {m.text}
                              </Text>
                            </View>
                          </View>
                        ))}
                        {chatbotLoading && (
                          <View style={[styles.chatbotMsgRow, { alignItems: "flex-start" }]}>
                            <View style={[styles.chatbotBubble, { backgroundColor: colors.card }]}>
                              <ActivityIndicator size="small" color={colors.primary} />
                            </View>
                          </View>
                        )}
                        {chatbotSuggestions.length > 0 && (
                          <View style={styles.chatbotSuggestions}>
                            {chatbotSuggestions.map((item, idx) => (
                              <Pressable
                                key={`chat-suggest-${idx}`}
                                style={[
                                  styles.chatbotSuggestionBtn,
                                  { borderColor: colors.border, backgroundColor: colors.surface },
                                ]}
                                onPress={() => { void handleChatbotSend(item); }}
                              >
                                <Text style={[styles.chatbotSuggestionText, { color: colors.textSecondary }]} numberOfLines={2}>
                                  {item}
                                </Text>
                              </Pressable>
                            ))}
                          </View>
                        )}
                      </ScrollView>
                      <View
                        style={[
                          styles.chatbotInputRow,
                          { backgroundColor: colors.surface, borderTopColor: colors.border },
                        ]}
                      >
                        <TextInput
                          style={[
                            styles.chatbotInput,
                            { backgroundColor: colors.inputBg, color: colors.textPrimary, borderColor: colors.border },
                          ]}
                          placeholder="Type your question..."
                          placeholderTextColor={colors.textTertiary}
                          value={chatbotInput}
                          onChangeText={setChatbotInput}
                          editable={!chatbotLoading}
                          onSubmitEditing={() => { void handleChatbotSend(); }}
                        />
                        <Pressable
                          style={[styles.chatbotSendBtn, { backgroundColor: colors.primary, opacity: chatbotLoading ? 0.7 : 1 }]}
                          onPress={() => { void handleChatbotSend(); }}
                          disabled={chatbotLoading}
                        >
                          {chatbotLoading ? (
                            <ActivityIndicator size="small" color="#fff" />
                          ) : (
                            <Ionicons name="send" size={18} color="#fff" />
                          )}
                        </Pressable>
                      </View>
                    </>
                  ) : (
                    <ScrollView contentContainerStyle={styles.ticketBody} keyboardShouldPersistTaps="handled">
                      <Text style={[styles.ticketLabel, { color: colors.textSecondary }]}>Topic</Text>
                      <View style={styles.ticketChips}>
                        {FEEDBACK_TYPES.map((item) => {
                          const active = feedbackType === item.key;
                          return (
                            <Pressable
                              key={item.key}
                              onPress={() => setFeedbackType(item.key)}
                              style={[
                                styles.ticketChip,
                                {
                                  borderColor: active ? colors.primary : colors.border,
                                  backgroundColor: active ? colors.primary : colors.surface,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.ticketChipText,
                                  { color: active ? "#fff" : colors.textPrimary },
                                ]}
                              >
                                {item.label}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>

                      <Text style={[styles.ticketLabel, { color: colors.textSecondary, marginTop: 12 }]}>
                        Describe the issue
                      </Text>
                      <TextInput
                        style={[
                          styles.ticketInput,
                          { backgroundColor: colors.inputBg, color: colors.textPrimary, borderColor: colors.border },
                        ]}
                        placeholder="Tell us what happened or what you'd like improved..."
                        placeholderTextColor={colors.textTertiary}
                        value={feedbackText}
                        onChangeText={setFeedbackText}
                        multiline
                        textAlignVertical="top"
                        editable={!submittingFeedback}
                      />

                      <Pressable
                        style={[
                          styles.ticketSubmitBtn,
                          { backgroundColor: colors.primary, opacity: submittingFeedback ? 0.7 : 1 },
                        ]}
                        onPress={() => { void handleSubmitSupportTicket(); }}
                        disabled={submittingFeedback}
                      >
                        {submittingFeedback ? (
                          <ActivityIndicator size="small" color="#fff" />
                        ) : (
                          <>
                            <Ionicons name="paper-plane-outline" size={16} color="#fff" />
                            <Text style={styles.ticketSubmitText}>Send to Support</Text>
                          </>
                        )}
                      </Pressable>
                    </ScrollView>
                  )}
                </View>
              </View>
            </KeyboardAvoidingView>
          </Modal>

          {/* Account Info Modal */}
          <Modal
            visible={showAccountInfoModal}
            animationType="fade"
            transparent
            statusBarTranslucent
            onRequestClose={() => setShowAccountInfoModal(false)}
          >
            <View style={styles.premiumModalOverlay}>
              <View style={[styles.premiumModalContainer, { backgroundColor: colors.card }]}>
                <View style={[styles.premiumModalHeader, { backgroundColor: colors.primary, height: 108 }]}>
                  <Ionicons name="person-circle" size={44} color="#fff" />
                  <Text style={styles.premiumModalTitle}>Account Details</Text>
                </View>

                <View style={[styles.premiumModalBody, { paddingBottom: 18 }]}>
                  <View style={styles.infoList}>
                    <InfoItem label="Full Name" value={displayName} icon="person" colors={colors} />
                    <InfoItem label="Email Address" value={profile.email || "N/A"} icon="mail" colors={colors} />
                    <InfoItem
                      label="Phone Number"
                      value={hasPhone ? `${profile.phone} (Linked)` : "Not linked"}
                      icon="call"
                      colors={colors}
                    />
                    <InfoItem label="Primary Location" value={profile.location || "N/A"} icon="location" colors={colors} />
                  </View>

                  <View style={{ flexDirection: "row", gap: 10, width: "100%" }}>
                    <Pressable
                      onPress={() => {
                        setShowAccountInfoModal(false);
                        router.push("/edit-profile");
                      }}
                      style={({ pressed }) => [
                        styles.modalSecondaryBtn,
                        { borderColor: colors.primary, opacity: pressed ? 0.85 : 1 },
                      ]}
                    >
                      <Text style={[styles.modalSecondaryText, { color: colors.primary }]}>Edit Profile</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setShowAccountInfoModal(false)}
                      style={({ pressed }) => [
                        styles.modalPrimaryBtn,
                        { backgroundColor: colors.primary, opacity: pressed ? 0.9 : 1 },
                      ]}
                    >
                      <Text style={styles.modalPrimaryText}>Close</Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            </View>
          </Modal>

          {/* Ad Loading Overlay */}
          {adLoading && (
            <View
              style={[
                StyleSheet.absoluteFill,
                {
                  backgroundColor: "rgba(0,0,0,0.6)",
                  justifyContent: "center",
                  alignItems: "center",
                  zIndex: 1000,
                  borderRadius: 20,
                },
              ]}
            >
              <ActivityIndicator size="large" color={colors.primary} />
              <Text style={{ marginTop: 12, color: "#fff", fontFamily: "Poppins_600SemiBold" }}>
                Preparing Ad...
              </Text>
            </View>
          )}

          <View style={styles.footer}>
            <Text style={[styles.versionText, { color: colors.textTertiary }]}>Mero Kitab v{APP_VERSION}</Text>
            <Text style={[styles.madeText, { color: colors.textTertiary }]}>Made with 💚 in Nepal</Text>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

function ThemeButton({ opt, currentTheme, locked, onPress, colors }: any) {
  const isActive = currentTheme === opt.key;
  return (
    <Pressable
      style={[
        styles.themeBtn,
        {
          borderColor: isActive ? colors.primary : colors.border,
          backgroundColor: isActive ? colors.primary + "12" : "transparent",
        },
      ]}
      onPress={() => onPress(opt.key)}
    >
      {locked ? (
        <View style={[styles.lockBadge, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Ionicons name="lock-closed" size={10} color={colors.textSecondary} />
        </View>
      ) : null}
      <View style={[styles.themeColor, { backgroundColor: opt.color }]}>
        <Ionicons name={opt.icon as any} size={14} color="#fff" />
      </View>
      <Text
        style={[styles.themeText, { color: isActive ? colors.primary : colors.textSecondary }]}
        numberOfLines={1}
      >
        {opt.label}
      </Text>
      {isActive && <View style={[styles.activeDot, { backgroundColor: colors.primary }]} />}
    </Pressable>
  );
}

function SectionTitle({ title, icon, colors }: any) {
  return (
    <View style={styles.sectionTitleRow}>
      <Ionicons name={icon} size={14} color={colors.primary} />
      <Text style={[styles.sectionTitleText, { color: colors.textSecondary }]}>{title.toUpperCase()}</Text>
    </View>
  );
}

function SettingRow({ icon, label, subtitle, colors, right, onPress, color, last, dimmed }: any) {
  const iconColor = color || colors.primary;
  return (
    <Pressable
      style={[
        styles.row,
        !last && { borderBottomWidth: 1, borderBottomColor: colors.border },
        dimmed && { opacity: 0.55 },
      ]}
      onPress={onPress}
      disabled={!onPress}
      android_ripple={onPress ? { color: colors.border } : undefined}
    >
      <View style={styles.rowLeft}>
        <View style={[styles.rowIconWrap, { backgroundColor: iconColor + "15" }]}>
          <Ionicons name={icon as any} size={16} color={iconColor} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.rowLabel, { color: color || colors.textPrimary }]}>{label}</Text>
          {subtitle ? (
            <Text style={[styles.rowSubtitle, { color: colors.textTertiary }]} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>
      {right ? right : <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />}
    </Pressable>
  );
}

function InfoItem({ label, value, icon, colors }: any) {
  return (
    <View style={[styles.infoItem, { backgroundColor: colors.surface }]}>
      <View style={[styles.infoIconWrap, { backgroundColor: colors.primary + "15" }]}>
        <Ionicons name={icon} size={18} color={colors.primary} />
      </View>
      <View style={styles.infoContent}>
        <Text style={[styles.infoLabel, { color: colors.textPrimary }]}>{label}</Text>
        <Text style={[styles.infoValue, { color: colors.textPrimary }]} numberOfLines={1}>
          {value}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  deleteOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center", padding: 24 },
  deleteCard: { width: "100%", maxWidth: 360, borderRadius: 22, padding: 20, gap: 10 },
  deleteIconWrap: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", alignSelf: "center" },
  deleteTitle: { fontSize: 17, fontFamily: "Poppins_700Bold", textAlign: "center" },
  deleteBody: { fontSize: 12, fontFamily: "Poppins_400Regular", textAlign: "center", lineHeight: 18 },
  deleteInput: { borderWidth: 1.5, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 14, fontFamily: "Poppins_400Regular", marginTop: 6 },
  deleteError: { fontSize: 12, fontFamily: "Poppins_500Medium", textAlign: "center" },
  deleteActions: { flexDirection: "row", gap: 10, marginTop: 6 },
  deleteCancelBtn: { flex: 1, borderWidth: 1.5, borderRadius: 12, paddingVertical: 12, alignItems: "center" },
  deleteCancelText: { fontSize: 14, fontFamily: "Poppins_600SemiBold" },
  deleteConfirmBtn: { flex: 1, borderRadius: 12, paddingVertical: 12, alignItems: "center", justifyContent: "center" },
  deleteConfirmText: { fontSize: 14, fontFamily: "Poppins_700Bold", color: "#fff" },
  container: { flex: 1 },
  header: { paddingBottom: 28, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 },
  headerTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20 },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 18, fontFamily: "Poppins_700Bold", color: "#fff" },
  profileSection: { flexDirection: "row", alignItems: "center", paddingHorizontal: 24, marginTop: 20, gap: 14 },
  avatar: { width: 58, height: 58, borderRadius: 29, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center", borderWidth: 2, overflow: "hidden" },
  avatarImg: { width: "100%", height: "100%" },
  avatarText: { fontSize: 22, fontFamily: "Poppins_700Bold", color: "#fff" },
  profileInfo: { flex: 1 },
  name: { fontSize: 17, fontFamily: "Poppins_700Bold", color: "#fff" },
  email: { fontSize: 12, fontFamily: "Poppins_400Regular", color: "rgba(255,255,255,0.8)" },
  verifiedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    alignSelf: "flex-start",
    backgroundColor: "rgba(255,255,255,0.2)",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    marginTop: 5,
  },
  verifiedPillText: { fontSize: 10, fontFamily: "Poppins_600SemiBold", color: "#fff" },
  editBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: "rgba(255,255,255,0.2)", justifyContent: "center", alignItems: "center" },
  content: { padding: 16, width: "100%", maxWidth: 560, alignSelf: "center" },
  sectionTitleRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 16, marginBottom: 8, paddingHorizontal: 4 },
  sectionTitleText: { fontSize: 11, fontFamily: "Poppins_700Bold", letterSpacing: 0.8 },
  card: { borderRadius: 20, paddingHorizontal: 16, paddingVertical: 6, marginBottom: 4, borderWidth: 1, elevation: 2, shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 4 },
  themeHeaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 10 },
  syncHint: { fontSize: 10, fontFamily: "Poppins_700Bold", textTransform: "uppercase", letterSpacing: 0.5 },
  cardSub: { fontSize: 11, fontFamily: "Poppins_600SemiBold", marginBottom: 10 },
  themeRow: { gap: 10, paddingBottom: 10 },
  themeBtn: { width: 76, height: 82, borderRadius: 14, borderWidth: 2, alignItems: "center", justifyContent: "center", gap: 6, padding: 6, position: "relative" },
  lockBadge: { position: "absolute", top: 5, right: 5, width: 18, height: 18, borderRadius: 9, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  themeColor: { width: 28, height: 28, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  themeText: { fontSize: 10, fontFamily: "Poppins_700Bold" },
  activeDot: { height: 3, width: 16, borderRadius: 2, position: "absolute", bottom: 5 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 13, gap: 10 },
  rowLeft: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
  rowIconWrap: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  rowLabel: { fontSize: 14, fontFamily: "Poppins_500Medium" },
  rowSubtitle: { fontSize: 11, fontFamily: "Poppins_400Regular", marginTop: 1 },
  footer: { alignItems: "center", marginTop: 24, marginBottom: 8, gap: 4 },
  versionText: { fontSize: 12, fontFamily: "Poppins_600SemiBold" },
  madeText: { fontSize: 11, fontFamily: "Poppins_400Regular" },
  chatbotOverlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.4)" },
  chatbotContainer: { height: "78%", borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: "hidden" },
  chatbotHeader: { flexDirection: "row", alignItems: "center", padding: 16, paddingTop: 18 },
  chatbotTitle: { color: "#fff", fontSize: 15, fontFamily: "Poppins_700Bold" },
  chatbotSubtitle: { color: "rgba(255,255,255,0.8)", fontSize: 11, fontFamily: "Poppins_400Regular" },
  chatbotClose: { width: 32, height: 32, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center" },
  supportTabs: { flexDirection: "row", gap: 8, padding: 10, borderBottomWidth: 1 },
  supportTabBtn: { flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: "center" },
  supportTabText: { fontSize: 12, fontFamily: "Poppins_700Bold" },
  chatbotMessages: { flex: 1 },
  chatbotMsgRow: { marginBottom: 4 },
  chatbotBubble: { maxWidth: "85%", padding: 12, borderRadius: 16, elevation: 1 },
  chatbotBubbleText: { fontSize: 13, fontFamily: "Poppins_400Regular", lineHeight: 19 },
  chatbotSuggestions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 6 },
  chatbotSuggestionBtn: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 7 },
  chatbotSuggestionText: { fontSize: 11, fontFamily: "Poppins_500Medium" },
  chatbotInputRow: { flexDirection: "row", alignItems: "center", padding: 10, gap: 8, borderTopWidth: 1 },
  chatbotInput: { flex: 1, borderRadius: 20, borderWidth: 1.5, paddingHorizontal: 14, paddingVertical: 10, fontSize: 13, fontFamily: "Poppins_400Regular" },
  chatbotSendBtn: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  ticketBody: { padding: 16, gap: 8 },
  ticketLabel: { fontSize: 12, fontFamily: "Poppins_700Bold" },
  ticketChips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  ticketChip: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 7 },
  ticketChipText: { fontSize: 12, fontFamily: "Poppins_600SemiBold" },
  ticketInput: { borderWidth: 1.5, borderRadius: 14, minHeight: 120, padding: 12, fontSize: 13, fontFamily: "Poppins_400Regular" },
  ticketSubmitBtn: { marginTop: 12, height: 48, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  ticketSubmitText: { color: "#fff", fontSize: 14, fontFamily: "Poppins_700Bold" },
  premiumModalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.75)", justifyContent: "center", alignItems: "center", padding: 24 },
  premiumModalContainer: { width: "100%", maxWidth: 340, borderRadius: 28, overflow: "hidden", elevation: 20, shadowColor: "#000", shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.3, shadowRadius: 20 },
  premiumModalHeader: { alignItems: "center", justifyContent: "center", gap: 6 },
  premiumModalTitle: { color: "#fff", fontSize: 20, fontFamily: "Poppins_700Bold" },
  premiumModalBody: { padding: 20, alignItems: "center" },
  modalSecondaryBtn: { flex: 1, height: 48, borderRadius: 14, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  modalSecondaryText: { fontSize: 14, fontFamily: "Poppins_700Bold" },
  modalPrimaryBtn: { flex: 1, height: 48, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  modalPrimaryText: { color: "#fff", fontSize: 14, fontFamily: "Poppins_700Bold" },
  infoList: { width: "100%", gap: 12, marginBottom: 18 },
  infoItem: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 12 },
  infoIconWrap: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  infoContent: { flex: 1 },
  infoLabel: { fontSize: 10, fontFamily: "Poppins_700Bold", opacity: 0.6, textTransform: "uppercase" },
  infoValue: { fontSize: 14, fontFamily: "Poppins_600SemiBold" },
});
