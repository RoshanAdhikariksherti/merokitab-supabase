import { Tabs, router } from "expo-router";
import { BlurView } from "expo-blur";
import { Platform, StyleSheet, View, Text } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import React from "react";
import * as Haptics from "expo-haptics";
import {
  useBooksState,
  useCartState,
  useChatsState,
  useNotificationsState,
  useSessionState,
} from "@/context/AppContext";
import { useSafeAreaInsets } from "react-native-safe-area-context";

function hasObjectState(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function Badge({ count, color }: { count: number; color: string }) {
  if (count === 0) return null;
  return (
    <View style={[styles.badge, { backgroundColor: color }]}>
      <Text style={styles.badgeText}>{count > 99 ? "99+" : count}</Text>
    </View>
  );
}

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const { colors, theme, isLoading, isLoggedIn } = useSessionState();
  const { cartCount, hasSeenCart } = useCartState();
  const { chats } = useChatsState();
  const { unreadNotifCount, markNotificationsReadAll } = useNotificationsState();
  const { browseNewBooksCount } = useBooksState();
  const unreadChatCount = chats.reduce((sum, chat) => sum + (chat.unreadCount || 0), 0);



  if (isLoading) return null;

  function markAllNotifsRead() {
    // Optimistically marks locally AND persists server-side; the previous version only changed
    // local state, so the unread badge came back after the next refresh.
    if (markNotificationsReadAll) {
      void markNotificationsReadAll().catch(() => {});
    }
  }
  const isIOS = Platform.OS === "ios";
  const isDark = theme === "dark";

  const CONTENT_HEIGHT = 62;
  const bottomInset = insets.bottom;

  async function handleTabPress() {
    if (Platform.OS !== "web") await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }

  return (
    <Tabs
      UNSTABLE_router={(originalRouter) => ({
        getRehydratedState(partialState, options) {
          if (!hasObjectState(partialState)) {
            return originalRouter.getInitialState(options);
          }
          try {
            return originalRouter.getRehydratedState(partialState, options);
          } catch {
            return originalRouter.getInitialState(options);
          }
        },
      })}
      screenOptions={{
        headerShown: false,
        lazy: true,
        freezeOnBlur: true,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textTertiary,
        tabBarLabelStyle: {
          fontFamily: "Poppins_700Bold",
          fontSize: 10,
          lineHeight: 14,
          marginBottom: 4,
          includeFontPadding: false,
        },
        tabBarStyle: {
          // On web, "absolute" resolves against the nearest positioned RN View, so the root
          // container's paddingTop (80) and any flex/height miscalculation can push the bar's
          // bottom edge below the viewport → "half-cut". "fixed" pins to the real browser viewport
          // regardless of ancestor geometry, and stays out of flow like absolute, so the existing
          // overlay offsets (cart checkoutBar bottom:84, home FAB bottom:100) are unaffected.
          position: Platform.OS === "web" ? "fixed" : "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 50,
          backgroundColor: isIOS ? "transparent" : colors.surface,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          height: CONTENT_HEIGHT + bottomInset,
          paddingBottom: bottomInset + 4,
          paddingTop: 6,
          elevation: 12,
          shadowColor: "#000",
          shadowOffset: { width: 0, height: -3 },
          shadowOpacity: 0.08,
          shadowRadius: 12,
        },
        tabBarBackground: () =>
          isIOS ? (
            <BlurView intensity={90} tint={isDark ? "dark" : "light"} style={StyleSheet.absoluteFill} />
          ) : null,
        tabBarHideOnKeyboard: true,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Home",
          tabBarButtonTestID: "tab-home",
          tabBarIcon: ({ color, focused }) => (
            <View>
              <Ionicons name={focused ? "home" : "home-outline"} size={22} color={color} />
              {/* Only show badge when NOT on this tab */}
              {!focused && <Badge count={unreadNotifCount || 0} color={colors.error} />}
            </View>
          ),
        }}
        listeners={{
          tabPress: (e) => {
            handleTabPress();
            // Clear notif badge when home is tapped
            markAllNotifsRead();
          }
        }}
      />
      <Tabs.Screen
        name="browse"
        options={{
          title: "Browse",
          tabBarButtonTestID: "tab-browse",
          tabBarIcon: ({ color, focused }) => (
            <View>
              <Ionicons name={focused ? "library" : "library-outline"} size={22} color={color} />
              <Badge count={browseNewBooksCount || 0} color={colors.accent} />
            </View>
          ),
        }}
        listeners={{ tabPress: handleTabPress }}
      />
      <Tabs.Screen
        name="sell"
        options={{
          title: "Sell",
          tabBarButtonTestID: "tab-sell",
          tabBarIcon: ({ color, focused }) => (
            <View style={[styles.sellBtn, { backgroundColor: colors.primary }]}>
              <Ionicons name="add" size={26} color="#fff" />
            </View>
          ),
          tabBarLabel: () => null,
        }}
        listeners={{
          tabPress: (e) => {
            // Buying/selling requires a session; guests are sent to login instead of a dead tab.
            if (!isLoggedIn) {
              e.preventDefault();
              router.push("/login");
              return;
            }
            handleTabPress();
          },
        }}
      />
      <Tabs.Screen
        name="cart"
        options={{
          title: "Cart",
          tabBarButtonTestID: "tab-cart",
          tabBarIcon: ({ color, focused }) => (
            <View>
              <Ionicons name={focused ? "cart" : "cart-outline"} size={22} color={color} />
              <Badge count={cartCount === 0 || hasSeenCart ? 0 : cartCount} color={colors.error} />
            </View>
          ),
        }}
        listeners={{
          tabPress: (e) => {
            // Cart is part of the buy flow, so it requires a session too.
            if (!isLoggedIn) {
              e.preventDefault();
              router.push("/login");
              return;
            }
            handleTabPress();
          },
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: "Profile",
          tabBarButtonTestID: "tab-profile",
          tabBarIcon: ({ color, focused }) => (
            <View>
              <Ionicons name={focused ? "person" : "person-outline"} size={22} color={color} />
              <Badge count={unreadChatCount} color={colors.error} />
            </View>
          ),
        }}
        listeners={{
          tabPress: (e) => {
            // if (!isLoggedIn) {
            //   e.preventDefault();
            //   router.push("/login");
            //   return;
            // }
            handleTabPress();
          },
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: "absolute",
    top: -6,
    right: -10,
    borderRadius: 8,
    minWidth: 16,
    height: 16,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 3,
  },
  badgeText: { color: "#fff", fontSize: 9, fontFamily: "Poppins_700Bold" },
  sellBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
    elevation: 6,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
  },
});
