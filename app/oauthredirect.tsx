import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSessionState } from "@/context/AppContext";

function firstParam(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0] || "";
  return typeof value === "string" ? value : "";
}

export default function OauthRedirectScreen() {
  const { colors, isLoggedIn, completeGoogleOAuthCallback } = useSessionState();
  const params = useLocalSearchParams<{
    code?: string | string[];
    id_token?: string | string[];
    access_token?: string | string[];
    error?: string | string[];
    error_description?: string | string[];
  }>();
  const hasStartedRef = useRef(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (isLoggedIn) {
      router.replace("/(tabs)");
    }
  }, [isLoggedIn]);

  useEffect(() => {
    if (isLoggedIn) return;
    if (hasStartedRef.current) return;
    hasStartedRef.current = true;

    const payload = {
      code: firstParam(params.code),
      idToken: firstParam(params.id_token),
      accessToken: firstParam(params.access_token),
      error: firstParam(params.error),
      errorDescription: firstParam(params.error_description),
    };

    const hasAnyOAuthParam = Boolean(
      payload.code ||
      payload.idToken ||
      payload.accessToken ||
      payload.error ||
      payload.errorDescription,
    );

    if (!hasAnyOAuthParam) {
      setError("Google sign-in callback data is missing. Please try again.");
      return;
    }

    void (async () => {
      try {
        if (payload.error === "redirect_uri_mismatch") {
          const detail = payload.errorDescription
            ? `\n\nRedirect URI: ${payload.errorDescription}`
            : "";
          setError(
            "OAuth Configuration Error: redirect_uri_mismatch\n\n" +
            "The redirect URI used by this app is not registered in your Google Cloud Console.\n" +
            "Fix: Add the URI shown below to your 'Authorized redirect URIs' in the Google Cloud Console." +
            detail +
            "\n\nSee OAUTH_FIX_ANALYSIS.md in the project root for help."
          );
          return;
        }
        if (payload.error === "invalid_client") {
          setError(
            "OAuth configuration error: invalid client.\n" +
            "Verify your Google Client ID environment variables and restart the app.",
          );
          return;
        }
        if (payload.error === "access_denied") {
          setError("Sign-in was cancelled. Please try again.");
          return;
        }

        const ok = await completeGoogleOAuthCallback(payload);
        if (!ok) {
          setError("Google sign-in could not be completed. Please try again.");
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setError(`Sign-in error: ${message}`);
      }
    })();
  }, [
    completeGoogleOAuthCallback,
    isLoggedIn,
    params.code,
    params.id_token,
    params.access_token,
    params.error,
    params.error_description,
  ]);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {error ? (
        <>
          <Text style={[styles.title, { color: colors.textPrimary }]}>{error}</Text>
          <Pressable
            style={[styles.button, { backgroundColor: colors.primary }]}
            onPress={() => router.replace("/login")}
          >
            <Text style={styles.buttonText}>Back to login</Text>
          </Pressable>
        </>
      ) : (
        <>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            Completing Google sign-in...
          </Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            Please wait a moment.
          </Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    gap: 12,
  },
  title: {
    fontSize: 18,
    fontFamily: "Poppins_700Bold",
    textAlign: "center",
  },
  subtitle: {
    fontSize: 13,
    fontFamily: "Poppins_400Regular",
    textAlign: "center",
  },
  button: {
    marginTop: 16,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
  },
  buttonText: {
    color: "#fff",
    fontFamily: "Poppins_600SemiBold",
    fontSize: 14,
  },
});
