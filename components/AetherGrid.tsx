import React from "react";
import { View, StyleSheet, Dimensions } from "react-native";
import { useSessionState } from "@/context/AppContext";

const { width, height } = Dimensions.get("window");

export function AetherGrid() {
    const { colors } = useSessionState();

    if (!colors.isPremium) return null;

    const gridSize = 40;
    const horizontalLines = Math.ceil(height / gridSize);
    const verticalLines = Math.ceil(width / gridSize);

    return (
        <View style={[StyleSheet.absoluteFill, styles.container]} pointerEvents="none">
            {/* Background radial glow */}
            <View style={[styles.glow, { backgroundColor: colors.gridColor || colors.primary }]} />

            {/* Grid Lines */}
            {Array.from({ length: horizontalLines }).map((_, i) => (
                <View
                    key={`h-${i}`}
                    style={[
                        styles.line,
                        {
                            top: i * gridSize,
                            width: "100%",
                            height: 1,
                            backgroundColor: colors.gridColor || "rgba(255,255,255,0.05)",
                        },
                    ]}
                />
            ))}
            {Array.from({ length: verticalLines }).map((_, i) => (
                <View
                    key={`v-${i}`}
                    style={[
                        styles.line,
                        {
                            left: i * gridSize,
                            height: "100%",
                            width: 1,
                            backgroundColor: colors.gridColor || "rgba(255,255,255,0.05)",
                        },
                    ]}
                />
            ))}

            {/* Corners or extra accents can be added here */}
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        zIndex: -1,
        overflow: "hidden",
    },
    line: {
        position: "absolute",
    },
    glow: {
        position: "absolute",
        width: width * 1.5,
        height: width * 1.5,
        top: -width * 0.25,
        left: -width * 0.25,
        borderRadius: width * 0.75,
        opacity: 0.15,
        transform: [{ scale: 1 }],
    }
});
