// ─── RootLayout with custom splash screen ───────────────────────────────────

























import * as SplashScreen from "expo-splash-screen";
import { Stack, router, useGlobalSearchParams, usePathname, useSegments } from "expo-router";
import { reloadAppAsync } from "expo";
import React, { useEffect, useState } from "react";
import { View, StyleSheet, Text, Pressable, Platform } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { Feather, Ionicons } from "@expo/vector-icons";
import { useFonts } from "expo-font";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { AppProvider, useSessionState } from "@/context/AppContext";
import { MUIProvider } from "@/components/MaterialUI";
import { AetherGrid } from "@/components/AetherGrid";
import { ShimmerPage } from "@/components/Shimmer";
import { initializeAds } from "@/lib/ads-util";
import { initAnalyticsMonitoring, setAnalyticsUserId, trackScreenVisit } from "@/lib/analytics";
import {
  NotoSansDevanagari_400Regular,
  NotoSansDevanagari_700Bold,
} from "@expo-google-fonts/noto-sans-devanagari";

SplashScreen.preventAutoHideAsync().catch(() => {});

// Conditionally import KeyboardProvider — it uses native modules that are
// unavailable in Expo Go and on web. Fall back to a plain View wrapper.
let KeyboardProviderWrapper: React.ComponentType<{ children: React.ReactNode }>;
if (Platform.OS !== "web") {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("react-native-keyboard-controller");
    KeyboardProviderWrapper = mod.KeyboardProvider;
  } catch {
    KeyboardProviderWrapper = function KeyboardProviderFallback({ children }: { children: React.ReactNode }) {
      return <>{children}</>;
    };
  }
} else {
  KeyboardProviderWrapper = function KeyboardProviderWeb({ children }: { children: React.ReactNode }) {
    return <>{children}</>;
  };
}

// Catalogue browsing stays public; only AUTH_ONLY_SEGMENTS below require a session (see RootLayoutNav).
const OAUTH_QUERY_KEYS = ["code", "id_token", "access_token", "error", "error_description"] as const;

function hasOAuthQueryParams(params: Record<string, string | string[] | undefined>) {
  for (const key of OAUTH_QUERY_KEYS) {
    const value = params[key];
    if (typeof value === "string" && value.trim()) return true;
    if (Array.isArray(value) && value.some((entry) => Boolean(entry?.trim()))) return true;
  }
  return false;
}

function FontBootFailure({ error }: { error: Error }) {
  const [isReloading, setIsReloading] = useState(false);

  const handleReload = async () => {
    try {
      setIsReloading(true);
      await reloadAppAsync();
    } catch {
      setIsReloading(false);
    }
  };

  return (
    <View style={styles.fontErrorScreen}>
      <Text style={styles.fontErrorTitle}>App fonts failed to load</Text>
      <Text style={styles.fontErrorMessage}>
        The icon font could not be loaded, so the app paused before rendering the UI.
      </Text>
      {__DEV__ ? <Text style={styles.fontErrorDetails}>{error.message}</Text> : null}
      <Pressable
        accessibilityRole="button"
        onPress={handleReload}
        style={({ pressed }) => [
          styles.fontErrorButton,
          { opacity: pressed || isReloading ? 0.9 : 1 },
        ]}
      >
        <Text style={styles.fontErrorButtonText}>
          {isReloading ? "Reloading..." : "Reload App"}
        </Text>
      </Pressable>
    </View>
  );
}

/**
 * Screens that hold a person's own account and therefore need a session: the RPCs behind them
 * reject an anonymous caller anyway, but a signed-out deep link should land on the login screen
 * instead of rendering an empty wallet or a dead chat. Browsing the catalogue stays public.
 */
const AUTH_ONLY_SEGMENTS = new Set([
  "chat",
  "checkout",
  "edit-profile",
  "notifications",
  "settings",
  "transactions",
  "wallet",
]);

function RootLayoutNav() {
  const { hasSeenOnboarding, isLoggedIn, isLoading, isGoogleAuthInProgress, profile, colors } = useSessionState();
  const segments = useSegments();
  const pathname = usePathname();
  const globalParams = useGlobalSearchParams();

  const firstSegment = segments[0] || "";
  const hasOAuthParams = hasOAuthQueryParams(globalParams as Record<string, string | string[] | undefined>);

  useEffect(() => {
    if (isLoading) return;
    if (hasOAuthParams) return;
    if (isGoogleAuthInProgress) return;
    if (!hasSeenOnboarding && firstSegment !== "onboarding") {
      router.replace("/onboarding");
      return;
    }
    if (hasSeenOnboarding && firstSegment === "onboarding") {
      // Intended flow: splash → onboarding → login → home. A fresh (logged-out) user goes to
      // the login screen; only an already-authenticated user skips straight to the tabs.
      router.replace(isLoggedIn ? "/(tabs)" : "/login");
      return;
    }
    if (!isLoggedIn && AUTH_ONLY_SEGMENTS.has(firstSegment)) {
      router.replace("/login");
    }
  }, [isLoading, hasOAuthParams, hasSeenOnboarding, firstSegment, isGoogleAuthInProgress, isLoggedIn]);

  useEffect(() => {
    const stableUserId = (profile?.id || profile?.userId || "").trim();
    setAnalyticsUserId(stableUserId || null);
  }, [profile?.id, profile?.userId]);

  useEffect(() => {
    if (!pathname) return;
    void trackScreenVisit(pathname, {
      segment: firstSegment || "root",
      isLoggedIn,
    });
  }, [pathname, firstSegment, isLoggedIn]);

  // Web only: mobile browsers report html/body/#root height:100% (and 100vh) as the LARGE viewport
  // that sits under the URL bar, so an absolutely-positioned bottom tab bar renders partly
  // off-screen ("half showing"). Pin the root to the dynamic viewport height (100dvh) so the tab
  // bar always sits fully within the visible area. Native is unaffected (guarded by Platform).
  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    const style = document.createElement("style");
    style.setAttribute("data-mk-viewport", "true");
    style.textContent = "html,body,#root{height:100dvh !important;}";
    document.head.appendChild(style);
    return () => {
      style.remove();
    };
  }, []);

  if (isLoading) {
    // A shimmer skeleton keeps the app shell visible while the stored session is restored,
    // instead of a blank white frame between the splash and the first real screen.
    return (
      <View style={[styles.container, { backgroundColor: colors.background, paddingTop: Platform.OS === "web" ? 80 : 70 }]}>
        <ShimmerPage rows={2} colors={colors} />
      </View>
    );
  }

  return (
    <Stack
      screenOptions={{
        headerBackTitle: "Back",
        animation: "slide_from_right",
        headerShown: false,
        freezeOnBlur: true,
      }}
    >
      <Stack.Screen name="onboarding" />
      <Stack.Screen name="login" />
      <Stack.Screen name="signup" />
      <Stack.Screen name="reset-password" />
      <Stack.Screen name="oauthredirect" />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="book/[id]" />
      <Stack.Screen name="categories" />
      <Stack.Screen name="checkout" />
      <Stack.Screen name="settings" />
      <Stack.Screen name="seller/[id]" />
      <Stack.Screen name="chat/[id]" />
      <Stack.Screen name="edit-profile" />
      <Stack.Screen name="transactions" />
      <Stack.Screen name="wallet" />
      <Stack.Screen name="notifications" />
    </Stack>
  );
}


function RootLayoutContent() {
  const [fontsLoaded, fontError] = useFonts({
    ...Ionicons.font,
    ...Feather.font,
    Poppins_400Regular: NotoSansDevanagari_400Regular,
    Poppins_500Medium: NotoSansDevanagari_400Regular,
    Poppins_600SemiBold: NotoSansDevanagari_700Bold,
    Poppins_700Bold: NotoSansDevanagari_700Bold,
    Poppins_800ExtraBold: NotoSansDevanagari_700Bold,
    NotoSansDevanagari_400Regular,
    NotoSansDevanagari_700Bold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsLoaded, fontError]);

  useEffect(() => {
    // Defer non-critical analytics and ads initialization past the initial frame
    // so cold startup and splash dismissal remain responsive on lower-end devices.
    const timer = setTimeout(() => {
      void initializeAds();
      void initAnalyticsMonitoring();
    }, 500);
    return () => clearTimeout(timer);
  }, []);

  const { colors } = useSessionState();

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AetherGrid />
      
      {fontError ? (
        <FontBootFailure error={fontError} />
      ) : (
        <GestureHandlerRootView style={styles.container}>
          <KeyboardProviderWrapper>
            <MUIProvider>
              <RootLayoutNav />
            </MUIProvider>
          </KeyboardProviderWrapper>
        </GestureHandlerRootView>
      )}
    </View>
  );
}

export default function RootLayout() {
  return (
    <AppProvider>
      <ErrorBoundary>
        <RootLayoutContent />
      </ErrorBoundary>
    </AppProvider>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#031A14" },
  fontErrorScreen: {
    flex: 1,
    backgroundColor: "#031A14",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  fontErrorTitle: {
    color: "#FFFFFF",
    fontSize: 24,
    fontWeight: "700",
    textAlign: "center",
    marginBottom: 12,
  },
  fontErrorMessage: {
    color: "rgba(255,255,255,0.8)",
    fontSize: 15,
    lineHeight: 22,
    textAlign: "center",
    maxWidth: 320,
    marginBottom: 16,
  },
  fontErrorDetails: {
    color: "rgba(255,255,255,0.65)",
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
    maxWidth: 340,
    marginBottom: 20,
  },
  fontErrorButton: {
    minWidth: 160,
    borderRadius: 999,
    paddingHorizontal: 22,
    paddingVertical: 14,
    backgroundColor: "#10B981",
  },
  fontErrorButtonText: {
    color: "#031A14",
    fontSize: 15,
    fontWeight: "700",
    textAlign: "center",
  },
});
