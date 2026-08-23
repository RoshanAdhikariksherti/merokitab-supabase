// ─── RootLayout with custom splash screen ───────────────────────────────────

























import { Stack, router, useGlobalSearchParams, usePathname, useSegments } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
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
import { initializeAds } from "@/lib/ads-util";
import { initAnalyticsMonitoring, setAnalyticsUserId, trackScreenVisit } from "@/lib/analytics";
import {
  NotoSansDevanagari_400Regular,
  NotoSansDevanagari_700Bold,
} from "@expo-google-fonts/noto-sans-devanagari";

// ── NEW: custom splash ──────────────────────────────────────────────────────
import MeroKitabSplash from "@/components/SplashScreen";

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

const PUBLIC_ROUTES = new Set(["", "(tabs)", "book", "categories", "login", "signup", "reset-password", "onboarding", "oauthredirect"]);
const OAUTH_QUERY_KEYS = ["code", "id_token", "access_token", "error", "error_description"] as const;

function hasOAuthQueryParams(params: Record<string, string | string[] | undefined>) {
  for (const key of OAUTH_QUERY_KEYS) {
    const value = params[key];
    if (typeof value === "string" && value.trim()) return true;
    if (Array.isArray(value) && value.some((entry) => Boolean(entry?.trim()))) return true;
  }
  return false;
}
SplashScreen.preventAutoHideAsync().catch(() => {});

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

function RootLayoutNav() {
  const { hasSeenOnboarding, isLoggedIn, isLoading, isGoogleAuthInProgress, profile } = useSessionState();
  const segments = useSegments();
  const pathname = usePathname();
  const globalParams = useGlobalSearchParams();

  const firstSegment = segments[0] || "";
  const isPublicRoute = PUBLIC_ROUTES.has(firstSegment);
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
      router.replace(isLoggedIn ? "/(tabs)" : "/(tabs)");
      return;
    }
    if (!isLoggedIn && !isPublicRoute) {
      router.replace("/login");
      return;
    }
    if (isLoggedIn && (firstSegment === "login" || firstSegment === "signup" || firstSegment === "reset-password")) {
      router.replace("/(tabs)");
    }
  }, [isLoading, hasOAuthParams, isLoggedIn, isPublicRoute, hasSeenOnboarding, firstSegment, isGoogleAuthInProgress]);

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

  if (isLoading) return null;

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
  const [splashDone, setSplashDone] = useState(false);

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
    void initializeAds();
    void initAnalyticsMonitoring();
  }, []);

  // Determine what to render
  const showApp = fontsLoaded && !fontError && splashDone;

  return (
    <View style={styles.container}>
      <AetherGrid />
      
      {fontError ? (
        <FontBootFailure error={fontError} />
      ) : showApp ? (
        <GestureHandlerRootView style={styles.container}>
          <KeyboardProviderWrapper>
            <MUIProvider>
              <RootLayoutNav />
            </MUIProvider>
          </KeyboardProviderWrapper>
        </GestureHandlerRootView>
      ) : (
        <MeroKitabSplash onFinish={() => setSplashDone(true)} />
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
