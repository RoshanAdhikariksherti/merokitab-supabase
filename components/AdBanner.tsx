import React from "react";
import { View, Text, StyleSheet } from "react-native";

/**
 * Web fallback for AdBanner.
 * On native platforms, Metro resolves AdBanner.native.tsx instead.
 * This stub renders a subtle placeholder so web users see something
 * rather than a crash from native-only modules.
 */
export function AdBanner({ size = "banner", style }: { size?: "banner" | "medium" | "large"; style?: any }) {
  return (
    <View accessibilityLabel={`${size} advertisement`} style={[styles.container, style]}>
      <Text style={styles.text}>Ad Space</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginHorizontal: 16,
    marginVertical: 8,
    minHeight: 60,
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.08)",
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.02)",
  },
  text: {
    fontSize: 12,
    color: "rgba(0,0,0,0.3)",
    fontFamily: "Poppins_500Medium",
  },
});
