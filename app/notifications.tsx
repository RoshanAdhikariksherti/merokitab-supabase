import React, { useEffect } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { safeBack } from "@/lib/navigation";
import { useResponsive, centeredContent } from "@/lib/responsive";
import { useNotificationsState, useSessionState } from "@/context/AppContext";
import { redactSensitiveText } from "@/lib/redact";
import type { AppNotification } from "@/context/AppContext";

const ICON_MAP: Record<AppNotification["type"], string> = {
  order: "bag-check-outline",
  chat: "chatbubble-outline",
  promo: "pricetag-outline",
  system: "information-circle-outline",
};

const COLOR_MAP: Record<AppNotification["type"], string> = {
  order: "#16A34A",
  chat: "#194a7a",
  promo: "#D97706",
  system: "#6B7280",
};

export default function NotificationsScreen() {
  const insets = useSafeAreaInsets();
  const { notifications, markNotificationRead, markNotificationsReadAll } = useNotificationsState();
  const { colors } = useSessionState();
  const r = useResponsive();
  const topInset = Platform.OS === "web" ? 67 : insets.top;

  // Auto-mark all notifications as read (server-synced) when page is opened
  useEffect(() => {
    if (!notifications.some(n => !n.read)) return;
    const timer = setTimeout(() => {
      void markNotificationsReadAll();
    }, 1500);
    return () => clearTimeout(timer);
  }, [notifications, markNotificationsReadAll]);

  function markAllRead() {
    void markNotificationsReadAll();
  }

  function markRead(id: string, type: AppNotification["type"], referenceId?: string) {
    void markNotificationRead(id);
    const cleanReferenceId = String(referenceId || "").trim();
    if (type === "chat" && cleanReferenceId) {
      router.push({ pathname: "/chat/[id]", params: { id: cleanReferenceId } });
    } else if (type === "order") {
      router.push(`/transactions`);
    }
  }

  const unread = notifications.filter(n => !n.read).length;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <LinearGradient
        colors={[colors.gradient1, colors.gradient2]}
        style={[styles.header, { paddingTop: topInset + 12 }]}
      >
        <View style={styles.headerRow}>
          <Pressable style={styles.backBtn} onPress={() => safeBack()}>
            <Ionicons name="arrow-back" size={22} color="#fff" />
          </Pressable>
          <Text style={styles.headerTitle}>Notifications</Text>
          {unread > 0 && (
            <Pressable style={styles.markAllBtn} onPress={markAllRead}>
              <Text style={styles.markAllText}>Mark all read</Text>
            </Pressable>
          )}
        </View>
        {unread > 0 && (
          <View style={styles.unreadBadge}>
            <Text style={styles.unreadText}>{unread} unread</Text>
          </View>
        )}
      </LinearGradient>

      <ScrollView
          contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 100, ...centeredContent(r.width) }}
        showsVerticalScrollIndicator={false}
      >
        {notifications.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="notifications-off-outline" size={56} color={colors.border} />
            <Text style={[styles.emptyTitle, { color: colors.textSecondary }]}>No notifications</Text>
            <Text style={[styles.emptySub, { color: colors.textTertiary }]}>
              You&apos;ll be notified about orders, messages, and more
            </Text>
          </View>
        ) : (
          notifications.map(notif => (
            <Pressable
              key={notif.id}
              style={[
                styles.notifCard,
                { backgroundColor: notif.read ? colors.card : colors.gradientLight, borderColor: notif.read ? colors.border : colors.primary + "40" }
              ]}
              onPress={() => markRead(notif.id, notif.type, notif.referenceId)}
            >
              <View style={[styles.notifIcon, { backgroundColor: COLOR_MAP[notif.type] + "20" }]}>
                <Ionicons name={ICON_MAP[notif.type] as any} size={22} color={COLOR_MAP[notif.type]} />
              </View>
              <View style={styles.notifContent}>
                <View style={styles.notifTitleRow}>
                  <Text style={[styles.notifTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                    {redactSensitiveText(notif.title)}
                  </Text>
                  {!notif.read && <View style={[styles.unreadDot, { backgroundColor: colors.primary }]} />}
                </View>
                <Text style={[styles.notifBody, { color: colors.textSecondary }]} numberOfLines={2}>
                  {redactSensitiveText(notif.body)}
                </Text>
                <Text style={[styles.notifTime, { color: colors.textTertiary }]}>
                  {new Date(notif.createdAt).toLocaleDateString("en", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                </Text>
              </View>
            </Pressable>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingBottom: 20 },
  headerRow: { flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingBottom: 8, gap: 12 },
  backBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center" },
  headerTitle: { flex: 1, fontSize: 18, fontFamily: "Poppins_700Bold", color: "#fff" },
  markAllBtn: { padding: 6 },
  markAllText: { color: "rgba(255,255,255,0.85)", fontSize: 12, fontFamily: "Poppins_600SemiBold" },
  unreadBadge: { marginHorizontal: 20, backgroundColor: "rgba(255,255,255,0.2)", borderRadius: 20, paddingHorizontal: 14, paddingVertical: 5, alignSelf: "flex-start" },
  unreadText: { color: "#fff", fontSize: 12, fontFamily: "Poppins_700Bold" },
  empty: { alignItems: "center", paddingTop: 80, gap: 10 },
  emptyTitle: { fontSize: 16, fontFamily: "Poppins_600SemiBold" },
  emptySub: { fontSize: 13, fontFamily: "Poppins_400Regular", textAlign: "center" },
  notifCard: { flexDirection: "row", gap: 12, padding: 14, borderRadius: 16, borderWidth: 1 },
  notifIcon: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  notifContent: { flex: 1, gap: 3 },
  notifTitleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  notifTitle: { flex: 1, fontSize: 14, fontFamily: "Poppins_700Bold" },
  unreadDot: { width: 8, height: 8, borderRadius: 4 },
  notifBody: { fontSize: 13, fontFamily: "Poppins_400Regular", lineHeight: 18 },
  notifTime: { fontSize: 11, fontFamily: "Poppins_400Regular" },
});
