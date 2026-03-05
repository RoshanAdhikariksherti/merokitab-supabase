import React from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useSessionState } from "@/context/AppContext";

export default function OauthRedirectScreen() {
  const { colors } = useSessionState();

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ActivityIndicator size="large" color={colors.primary} />
      <Text style={[styles.title, { color: colors.textPrimary }]}>
        Completing Google sign-in...
      </Text>
      <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
        Please wait a moment.
      </Text>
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
});
