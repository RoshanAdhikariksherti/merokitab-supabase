import { Stack, router, useGlobalSearchParams, useSegments } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { reloadAppAsync } from "expo";
import React, { useEffect, useRef, useState } from "react";
import { View, StyleSheet, Text, Animated, Platform, Pressable } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { Feather, Ionicons } from "@expo/vector-icons";
import { useFonts } from "expo-font";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { AppProvider, useSessionState } from "@/context/AppContext";
import { MUIProvider } from "@/components/MaterialUI";
import { AetherGrid } from "@/components/AetherGrid";
import { initializeAds } from "@/lib/ads-util";
import {
  NotoSansDevanagari_400Regular,
  NotoSansDevanagari_700Bold,
} from "@expo-google-fonts/noto-sans-devanagari";

const NATIVE_DRIVER = Platform.OS !== "web";
const PUBLIC_ROUTES = new Set(["", "login", "signup", "reset-password", "onboarding", "oauthredirect"]);
const OAUTH_QUERY_KEYS = ["code", "id_token", "access_token", "error", "error_description"] as const;

function hasOAuthQueryParams(params: Record<string, string | string[] | undefined>) {
  for (const key of OAUTH_QUERY_KEYS) {
    const value = params[key];
    if (typeof value === "string" && value.trim()) return true;
    if (Array.isArray(value) && value.some((entry) => Boolean(entry?.trim()))) return true;
  }
  return false;
}
let hasShownInAppSplash = false;

SplashScreen.preventAutoHideAsync();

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

function InAppSplash({ onFinish }: { onFinish: () => void }) {
  const logoScale = useRef(new Animated.Value(0.9)).current;
  const contentOpacity = useRef(new Animated.Value(0)).current;
  const fadeOut = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const sequence = Animated.sequence([
      Animated.parallel([
        Animated.spring(logoScale, {
          toValue: 1,
          tension: 90,
          friction: 9,
          useNativeDriver: NATIVE_DRIVER,
        }),
        Animated.timing(contentOpacity, {
          toValue: 1,
          duration: 240,
          useNativeDriver: NATIVE_DRIVER,
        }),
      ]),
      Animated.delay(350),
      Animated.sequence([
        Animated.timing(contentOpacity, {
          toValue: 0.86,
          duration: 150,
          useNativeDriver: NATIVE_DRIVER,
        }),
        Animated.timing(contentOpacity, {
          toValue: 1,
          duration: 150,
          useNativeDriver: NATIVE_DRIVER,
        }),
      ]),
      Animated.timing(fadeOut, {
        toValue: 0,
        duration: 220,
        useNativeDriver: NATIVE_DRIVER,
      }),
    ]);

    sequence.start(({ finished }) => {
      if (finished) onFinish();
    });

    return () => {
      sequence.stop();
    };
  }, [contentOpacity, fadeOut, logoScale, onFinish]);

  return (
    <Animated.View style={[splashStyles.container, { opacity: fadeOut }]}>
      <View style={splashStyles.bgLayer1} />
      <Animated.View style={[splashStyles.center, { opacity: contentOpacity }]}>
        <Animated.View style={[splashStyles.logoContainer, { transform: [{ scale: logoScale }] }]}>
          <Ionicons name="book" size={52} color="#10B981" />
        </Animated.View>
        <Text style={splashStyles.title}>Mero Kitab</Text>
        <Text style={splashStyles.subtitle}>Buy & Sell Books</Text>
      </Animated.View>
      <Animated.View style={[splashStyles.bottom, { opacity: contentOpacity }]}>
        <Text style={splashStyles.madeIn}>Made with love in Nepal</Text>
        <Text style={splashStyles.version}>v1.1.0</Text>
      </Animated.View>
    </Animated.View>
  );
}

const splashStyles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 9999,
    backgroundColor: "#041D17",
    alignItems: "center",
    justifyContent: "center",
  },
  bgLayer1: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "#041D17",
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
  },
  logoContainer: {
    width: 100,
    height: 100,
    borderRadius: 24,
    backgroundColor: "#083B30",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 24,
    borderWidth: 2,
    borderColor: "rgba(16, 185, 129, 0.3)",
    elevation: 10,
    shadowColor: "#10B981",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
  },
  title: {
    fontSize: 30,
    fontWeight: "800",
    color: "#FFFFFF",
    letterSpacing: 0.8,
    textAlign: "center",
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 13,
    color: "#10B981",
    letterSpacing: 1,
    textAlign: "center",
    fontWeight: "600",
    textTransform: "uppercase",
    marginBottom: 6,
  },
  bottom: {
    position: "absolute",
    bottom: 50,
    alignItems: "center",
  },
  madeIn: {
    fontSize: 13,
    color: "rgba(255,255,255,0.5)",
    marginBottom: 4,
  },
  version: {
    fontSize: 11,
    color: "rgba(255,255,255,0.3)",
  },
});

function RootLayoutNav() {
  const { hasSeenOnboarding, isLoggedIn, isLoading, isGoogleAuthInProgress } = useSessionState();
  const segments = useSegments();
  const globalParams = useGlobalSearchParams();

  const firstSegment = segments[0] || "";
  const isPublicRoute = PUBLIC_ROUTES.has(firstSegment);
  const hasOAuthParams = hasOAuthQueryParams(globalParams as Record<string, string | string[] | undefined>);

  useEffect(() => {
    if (isLoading) return;
    if (hasOAuthParams) return;
    // Don't redirect while Google OAuth is being processed; googleLogin()
    // will navigate directly to /(tabs) once authentication succeeds.
    if (isGoogleAuthInProgress) return;
    if (!hasSeenOnboarding && firstSegment !== "onboarding") {
      router.replace("/onboarding");
      return;
    }
    if (hasSeenOnboarding && firstSegment === "onboarding") {
      router.replace(isLoggedIn ? "/(tabs)" : "/login");
      return;
    }
    if (!isLoggedIn && !isPublicRoute) {
      router.replace("/login");
      return;
    }
    if (isLoggedIn && isPublicRoute && firstSegment !== "onboarding") {
      router.replace("/(tabs)");
    }
  }, [isLoading, hasOAuthParams, isLoggedIn, isPublicRoute, hasSeenOnboarding, firstSegment, isGoogleAuthInProgress]);

  if (isLoading) return null;

  return (
    <Stack
      screenOptions={{
        headerBackTitle: "Back",
        animation: "slide_from_right",
        headerShown: false,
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
      <Stack.Screen name="notifications" />
    </Stack>
  );
}

function SplashHider({ fontsLoaded, fontError }: { fontsLoaded: boolean; fontError: Error | null }) {
  const { isLoading } = useSessionState();
  useEffect(() => {
    if ((fontsLoaded || fontError) && !isLoading) {
      SplashScreen.hideAsync().catch(() => { });
    }
  }, [fontError, fontsLoaded, isLoading]);
  return null;
}

export default function RootLayout() {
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

  const shouldUseInAppSplash = Platform.OS !== "web" && !__DEV__;
  const [showSplash, setShowSplash] = useState(() => shouldUseInAppSplash && !hasShownInAppSplash);

  useEffect(() => {
    void initializeAds();
  }, []);

  // No longer need nav sanitization guard — onboarding state is now robust

  return (
    <ErrorBoundary>
      <AppProvider>
        <AetherGrid />
        <SplashHider fontsLoaded={fontsLoaded} fontError={fontError} />
        {fontError ? (
          <FontBootFailure error={fontError} />
        ) : fontsLoaded ? (
          <GestureHandlerRootView style={styles.container}>
            <KeyboardProvider>
              <MUIProvider>
                <RootLayoutNav />
              </MUIProvider>
            </KeyboardProvider>
            {showSplash && (
              <InAppSplash
                onFinish={() => {
                  hasShownInAppSplash = true;
                  setShowSplash(false);
                }}
              />
            )}
          </GestureHandlerRootView>
        ) : (
          <View style={styles.bootPlaceholder} />
        )}
      </AppProvider>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  bootPlaceholder: { flex: 1, backgroundColor: "#041D17" },
  fontErrorScreen: {
    flex: 1,
    backgroundColor: "#041D17",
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
    color: "#041D17",
    fontSize: 15,
    fontWeight: "700",
    textAlign: "center",
  },
});
