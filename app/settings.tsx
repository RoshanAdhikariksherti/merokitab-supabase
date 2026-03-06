import React, { useState } from "react";
import {
  View, Text, StyleSheet, ScrollView, Pressable, Switch, Platform, Image, TextInput, Modal, KeyboardAvoidingView, Linking, ActivityIndicator,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import { useSessionState } from "@/context/AppContext";
import { useMUI } from "@/components/MaterialUI";
import { type ThemeName } from "@/constants/colors";
import { aiChatbotApi } from "@/lib/mobile-api";

const THEME_OPTIONS: { key: ThemeName; label: string; color: string; icon: string }[] = [
  { key: "light", label: "Light", color: "#1c4e4f", icon: "sunny" },
  { key: "dark", label: "Dark", color: "#81999b", icon: "moon" },
  { key: "light-green", label: "Green", color: "#10B981", icon: "leaf" },
  { key: "light-blue", label: "Blue", color: "#194a7a", icon: "water" },
  { key: "light-purple", label: "Purple", color: "#8b44a9", icon: "umbrella" },
  { key: "light-pink", label: "Pink", color: "#fb6f92", icon: "heart" },
  { key: "light-red", label: "Red", color: "#fe423f", icon: "flame" },
  { key: "lime", label: "Lime", color: "#BFF29E", icon: "leaf" },
];

const PREMIUM_THEMES: { key: ThemeName; label: string; color: string; icon: string }[] = [
  { key: "premium-aether-green", label: "Aether Green", color: "#22C55E", icon: "leaf" },
  { key: "premium-gold", label: "Aether Gold", color: "#D4AF37", icon: "sparkles" },
  { key: "premium-blue", label: "Aether Blue", color: "#3B82F6", icon: "rocket" },
  { key: "premium-purple", label: "Aether Violet", color: "#A855F7", icon: "flash" },
  { key: "premium-gray", label: "Aether Silver", color: "#E2E8F0", icon: "diamond" },
  { key: "premium-dark", label: "Aether Obsidian", color: "#1F1F1F", icon: "moon" },
  { key: "premium-mint", label: "Aether Mint", color: "#BFF29E", icon: "leaf" },
];

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const { colors, theme, setTheme, language, setLanguage, profile, logout, t } = useSessionState();
  const { showAlert, showLogoutConfirm, showToast } = useMUI();
  const topInset = Platform.OS === "web" ? 67 : insets.top;
  const [notifs, setNotifs] = useState(true);
  const [orderNotifs, setOrderNotifs] = useState(true);
  const [chatNotifs, setChatNotifs] = useState(true);
  const [showChatbot, setShowChatbot] = useState(false);
  const [chatbotInput, setChatbotInput] = useState("");
  const [chatbotLoading, setChatbotLoading] = useState(false);
  const [chatbotSuggestions, setChatbotSuggestions] = useState<string[]>([]);
  const [chatbotMessages, setChatbotMessages] = useState<{ role: "user" | "bot"; text: string }[]>([
    { role: "bot", text: t("chatbotGreeting") || "Namaste! I am Mero Kitab Support Bot. Ask me about second-hand books, softcopy/PDF, buying, selling, reporting, and account help." }
  ]);

  async function handleChatbotSend() {
    const q = chatbotInput.trim();
    if (!q || chatbotLoading) return;
    const newMsgs = [...chatbotMessages, { role: "user" as const, text: q }];
    setChatbotInput("");
    setChatbotMessages(newMsgs);
    setChatbotLoading(true);
    try {
      const response = await aiChatbotApi(q);
      setChatbotMessages((prev) => [
        ...prev,
        { role: "bot", text: String(response.answer || "Please ask with a little more detail.") },
      ]);
      setChatbotSuggestions(
        Array.isArray(response.suggestions)
          ? response.suggestions.filter((item) => typeof item === "string").slice(0, 3)
          : [],
      );
    } catch {
      setChatbotMessages((prev) => [
        ...prev,
        {
          role: "bot",
          text: "Support AI is temporarily unavailable. You can still buy second-hand books, list softcopy PDFs, or report suspicious buyers/sellers from seller and chat screens.",
        },
      ]);
      setChatbotSuggestions([]);
    } finally {
      setChatbotLoading(false);
    }
  }

  async function handleThemeChange(key: ThemeName) {
    if (Platform.OS !== "web") await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    await setTheme(key);
  }

  function handleLogout() {
    showLogoutConfirm(async () => {
      await logout();
    });
  }

  async function handleRateApp() {
    const url = Platform.OS === "android"
      ? "https://play.google.com/store/search?q=Mero%20Kitab&c=apps"
      : "https://apps.apple.com/";
    try {
      const canOpen = await Linking.canOpenURL(url);
      if (!canOpen) {
        showAlert({ title: "Rate Our App", message: "Store link is not available on this device.", type: "warning", confirmText: "OK" });
        return;
      }
      await Linking.openURL(url);
      showToast("Thank you for rating Mero Kitab!", "success", 2200, "Rate App");
    } catch {
      showAlert({ title: "Rate Our App", message: "Could not open app store link.", type: "error", confirmText: "OK" });
    }
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={{ paddingBottom: 120 }} showsVerticalScrollIndicator={false}>
        {/* Header */}
        <LinearGradient
          colors={[colors.gradient1, colors.gradient2]}
          style={[styles.header, { paddingTop: topInset + 20 }]}
        >
          <View style={styles.headerTop}>
            <Pressable onPress={() => router.back()} style={styles.backBtn}>
              <Ionicons name="arrow-back" size={24} color="#fff" />
            </Pressable>
            <Text style={styles.headerTitle}>{t("settings")}</Text>
            <View style={{ width: 44 }} />
          </View>

          <View style={styles.profileSection}>
            <View style={[styles.avatar, { borderColor: "rgba(255,255,255,0.4)" }]}>
              {profile.imageUri ? (
                <Image source={{ uri: profile.imageUri }} style={styles.avatarImg} />
              ) : (
                <Text style={styles.avatarText}>{(profile.name || "U").charAt(0).toUpperCase()}</Text>
              )}
            </View>
            <View style={styles.profileInfo}>
              <Text style={styles.name}>{profile.name}</Text>
              <Text style={styles.email}>{profile.email || "User Account"}</Text>
            </View>
            <Pressable style={styles.editBtn} onPress={() => router.push("/edit-profile")}>
              <Ionicons name="create-outline" size={20} color="#fff" />
            </Pressable>
          </View>
        </LinearGradient>

        <View style={styles.content}>
          {/* Appearance */}
          <SectionTitle title={t("appearance")} icon="color-palette-outline" colors={colors} />
          <View style={[styles.card, { backgroundColor: colors.card }]}>
            <Text style={[styles.cardSub, { color: colors.textTertiary }]}>{t("standardThemes")}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.themeRow}>
              {THEME_OPTIONS.map(opt => (
                <ThemeButton key={opt.key} opt={opt} currentTheme={theme} onPress={handleThemeChange} colors={colors} />
              ))}
            </ScrollView>

            <Text style={[styles.cardSub, { color: colors.textTertiary, marginTop: 20 }]}>{t("premiumAetherThemes")}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.themeRow}>
              {PREMIUM_THEMES.map(opt => (
                <ThemeButton key={opt.key} opt={opt} currentTheme={theme} onPress={handleThemeChange} colors={colors} />
              ))}
            </ScrollView>

            <View style={[styles.divider, { backgroundColor: colors.border }]} />

            <View style={styles.settingRow}>
              <View style={styles.settingLeft}>
                <Ionicons name="language" size={18} color={colors.primary} />
                <Text style={[styles.settingLabel, { color: colors.textPrimary }]}>{t("language")}</Text>
              </View>
              <View style={styles.langToggle}>
                <Pressable onPress={() => setLanguage("en")} style={[styles.langBtn, language === "en" && { backgroundColor: colors.primary }]}>
                  <Text style={[styles.langBtnText, { color: language === "en" ? "#fff" : colors.textTertiary }]}>EN</Text>
                </Pressable>

              </View>
            </View>
          </View>

          {/* Notifications */}
          <SectionTitle title={t("notifications")} icon="notifications-outline" colors={colors} />
          <View style={[styles.card, { backgroundColor: colors.card }]}>
            <SettingRow icon="notifications-outline" label={t("allNotifications")} colors={colors}
              right={<Switch value={notifs} onValueChange={setNotifs} trackColor={{ false: colors.border, true: colors.primary }} thumbColor="#fff" />} />
            <SettingRow icon="bag-outline" label={t("orderUpdates")} colors={colors}
              right={<Switch value={orderNotifs} onValueChange={setOrderNotifs} trackColor={{ false: colors.border, true: colors.primary }} thumbColor="#fff" />} />
            <SettingRow icon="chatbubble-outline" label={t("newMessages")} colors={colors} last
              right={<Switch value={chatNotifs} onValueChange={setChatNotifs} trackColor={{ false: colors.border, true: colors.primary }} thumbColor="#fff" />} />
          </View>

          {/* Account */}
          <SectionTitle title={t("accountActivity")} icon="person-outline" colors={colors} />
          <View style={[styles.card, { backgroundColor: colors.card }]}>
            <SettingRow icon="create-outline" label={t("editProfile")} colors={colors}
              onPress={() => router.push("/edit-profile")} />
            <SettingRow icon="rocket-outline" label={t("unlockPremiumFeature")} colors={colors}
              onPress={() => router.push("/features" as any)} />
            <SettingRow icon="receipt-outline" label={t("transactionHistory")} colors={colors}
              onPress={() => router.push("/transactions")} />
            <SettingRow icon="document-text-outline" label={t("printStatement")} colors={colors}
              onPress={() => router.push("/transactions")} />
            <SettingRow icon="wallet-outline" label={t("wallet")} colors={colors}
              onPress={() => showAlert({ title: t("wallet"), message: "Wallet feature coming soon!", type: "info", confirmText: "OK" })} />
            <SettingRow icon="shield-checkmark-outline" label={t("privacyPolicy")} colors={colors}
              onPress={() => showAlert({ title: t("privacyPolicy"), message: "We respect your privacy. Your data is secure.", type: "info", confirmText: "OK" })} last />
          </View>

          {/* Support */}
          <SectionTitle title={t("supportLegal")} icon="help-circle-outline" colors={colors} />
          <View style={[styles.card, { backgroundColor: colors.card }]}>
            <SettingRow icon="chatbubbles-outline" label={t("contactUsHelp")} colors={colors}
              onPress={() => setShowChatbot(true)} />
            <SettingRow icon="information-circle-outline" label={t("about")} colors={colors}
              onPress={() => showAlert({ title: t("aboutMeroKitab"), message: "Mero Kitab v1.1.0 — Sustainable Second-hand Book Store", type: "info", confirmText: "OK" })} />
            <SettingRow icon="document-outline" label={t("termsOfService")} colors={colors}
              onPress={() => showAlert({ title: t("terms"), message: "By using the app you agree to our terms of service.", type: "info", confirmText: "OK" })} />
            <SettingRow icon="star-outline" label={t("rateOurApp")} colors={colors}
              onPress={handleRateApp} />
            <SettingRow icon="log-out-outline" label={t("logout")} colors={colors} color={colors.error} last
              onPress={handleLogout} />
          </View>

          {/* Chatbot Modal */}
          <Modal visible={showChatbot} animationType="slide" transparent>
            <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
              <View style={[styles.chatbotOverlay]}>
                <View style={[styles.chatbotContainer, { backgroundColor: colors.background }]}>
                  <View style={[styles.chatbotHeader, { backgroundColor: colors.primary }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.chatbotTitle}>{t("meroKitabSupport")}</Text>
                      <Text style={styles.chatbotSubtitle}>{t("chatbotAssistant")}</Text>
                    </View>
                    <Pressable onPress={() => setShowChatbot(false)} style={styles.chatbotClose}>
                      <Ionicons name="close" size={22} color="#fff" />
                    </Pressable>
                  </View>
                  <ScrollView style={styles.chatbotMessages} contentContainerStyle={{ padding: 12, gap: 10 }}>
                    {chatbotMessages.map((m, i) => (
                      <View key={i} style={[styles.chatbotMsgRow, m.role === "user" ? { alignItems: "flex-end" } : { alignItems: "flex-start" }]}>
                        <View style={[styles.chatbotBubble, { backgroundColor: m.role === "user" ? colors.primary : colors.card }]}>
                          <Text style={[styles.chatbotBubbleText, { color: m.role === "user" ? "#fff" : colors.textPrimary }]}>{m.text}</Text>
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
                            style={[styles.chatbotSuggestionBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
                            onPress={() => setChatbotInput(item)}
                          >
                            <Text style={[styles.chatbotSuggestionText, { color: colors.textSecondary }]} numberOfLines={2}>
                              {item}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    )}
                  </ScrollView>
                  <View style={[styles.chatbotInputRow, { backgroundColor: colors.surface, borderTopColor: colors.border }]}>
                    <TextInput
                      style={[styles.chatbotInput, { backgroundColor: colors.inputBg, color: colors.textPrimary, borderColor: colors.border }]}
                      placeholder={t("typeYourQuestion")}
                      placeholderTextColor={colors.textTertiary}
                      value={chatbotInput}
                      onChangeText={setChatbotInput}
                      editable={!chatbotLoading}
                      onSubmitEditing={handleChatbotSend}
                    />
                    <Pressable
                      style={[styles.chatbotSendBtn, { backgroundColor: colors.primary, opacity: chatbotLoading ? 0.7 : 1 }]}
                      onPress={handleChatbotSend}
                      disabled={chatbotLoading}
                    >
                      {chatbotLoading ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="send" size={18} color="#fff" />}
                    </Pressable>
                  </View>
                </View>
              </View>
            </KeyboardAvoidingView>
          </Modal>

          <View style={styles.footer}>
            <Text style={[styles.versionText, { color: colors.textTertiary }]}>Mero Kitab v1.1.0</Text>
            <Text style={[styles.madeText, { color: colors.textTertiary }]}>Made with ðŸ’š in Nepal</Text>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

function ThemeButton({ opt, currentTheme, onPress, colors }: any) {
  const isActive = currentTheme === opt.key;
  return (
    <Pressable
      style={[styles.themeBtn, { borderColor: isActive ? colors.primary : colors.border }]}
      onPress={() => onPress(opt.key)}
    >
      <View style={[styles.themeColor, { backgroundColor: opt.color }]}>
        <Ionicons name={opt.icon as any} size={14} color="#fff" />
      </View>
      <Text style={[styles.themeText, { color: isActive ? colors.primary : colors.textSecondary }]}>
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

function SettingRow({ icon, label, colors, right, onPress, color, last }: any) {
  return (
    <Pressable
      style={[styles.row, !last && { borderBottomWidth: 1, borderBottomColor: colors.border }]}
      onPress={onPress}
      android_ripple={{ color: colors.border }}
    >
      <View style={styles.rowLeft}>
        <View style={[styles.rowIconWrap, { backgroundColor: (color || colors.primary) + "15" }]}>
          <Ionicons name={icon} size={16} color={color || colors.primary} />
        </View>
        <Text style={[styles.rowLabel, { color: color || colors.textPrimary }]}>{label}</Text>
      </View>
      {right ? right : <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingBottom: 30, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 },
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
  editBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: "rgba(255,255,255,0.2)", justifyContent: "center", alignItems: "center" },
  content: { padding: 16 },
  sectionTitleRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 16, marginBottom: 8, paddingHorizontal: 4 },
  sectionTitleText: { fontSize: 11, fontFamily: "Poppins_700Bold", letterSpacing: 0.8 },
  card: { borderRadius: 20, paddingHorizontal: 16, paddingVertical: 4, marginBottom: 4, elevation: 2, shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 4 },
  cardSub: { fontSize: 11, fontFamily: "Poppins_600SemiBold", marginTop: 14, marginBottom: 12 },
  themeRow: { gap: 10, paddingBottom: 8 },
  themeBtn: { width: 72, height: 80, borderRadius: 14, borderWidth: 2, alignItems: "center", justifyContent: "center", gap: 6, padding: 6 },
  themeColor: { width: 28, height: 28, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  themeText: { fontSize: 10, fontFamily: "Poppins_700Bold" },
  activeDot: { height: 3, width: 16, borderRadius: 2, position: "absolute", bottom: 6 },
  divider: { height: 1, marginVertical: 14 },
  settingRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 12 },
  settingLeft: { flexDirection: "row", alignItems: "center", gap: 10 },
  settingLabel: { fontSize: 14, fontFamily: "Poppins_600SemiBold" },
  langToggle: { flexDirection: "row", backgroundColor: "rgba(0,0,0,0.04)", borderRadius: 10, padding: 2, gap: 2 },
  langBtn: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 8 },
  langBtnText: { fontSize: 12, fontFamily: "Poppins_700Bold" },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 14 },
  rowLeft: { flexDirection: "row", alignItems: "center", gap: 12 },
  rowIconWrap: { width: 32, height: 32, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  rowLabel: { flexShrink: 1, fontSize: 14, fontFamily: "Poppins_500Medium" },
  footer: { alignItems: "center", marginTop: 24, marginBottom: 8, gap: 4 },
  versionText: { fontSize: 12, fontFamily: "Poppins_600SemiBold" },
  madeText: { fontSize: 11, fontFamily: "Poppins_400Regular" },
  chatbotOverlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.4)" },
  chatbotContainer: { height: "75%", borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: "hidden" },
  chatbotHeader: { flexDirection: "row", alignItems: "center", padding: 16, paddingTop: 18 },
  chatbotTitle: { color: "#fff", fontSize: 15, fontFamily: "Poppins_700Bold" },
  chatbotSubtitle: { color: "rgba(255,255,255,0.8)", fontSize: 11, fontFamily: "Poppins_400Regular" },
  chatbotClose: { width: 32, height: 32, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center" },
  chatbotMessages: { flex: 1 },
  chatbotMsgRow: { marginBottom: 4 },
  chatbotBubble: { maxWidth: "85%", padding: 12, borderRadius: 16, elevation: 1 },
  chatbotBubbleText: { fontSize: 13, fontFamily: "Poppins_400Regular", lineHeight: 19 },
  chatbotSuggestions: { gap: 8, marginTop: 4 },
  chatbotSuggestionBtn: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8 },
  chatbotSuggestionText: { fontSize: 12, fontFamily: "Poppins_500Medium" },
  chatbotInputRow: { flexDirection: "row", alignItems: "center", padding: 10, gap: 8, borderTopWidth: 1 },
  chatbotInput: { flex: 1, borderRadius: 20, borderWidth: 1.5, paddingHorizontal: 14, paddingVertical: 10, fontSize: 13, fontFamily: "Poppins_400Regular" },
  chatbotSendBtn: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
});

