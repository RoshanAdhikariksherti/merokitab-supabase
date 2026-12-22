import React, { useCallback, useEffect, useState, useRef } from "react";
import {
  View, Text, StyleSheet, FlatList, Pressable, Dimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useSessionState } from "@/context/AppContext";
import { trackButtonClick, trackFunnelStep } from "@/lib/analytics";

const { width, height } = Dimensions.get("window");

export default function OnboardingScreen() {
  const insets = useSafeAreaInsets();
  const { setHasSeenOnboarding, colors } = useSessionState();
  const [activeIndex, setActiveIndex] = useState(0);
  const flatListRef = useRef<FlatList>(null);
  const completedRef = useRef(false);
  const viewedStepsRef = useRef<Set<number>>(new Set());
  const activeIndexRef = useRef(0);

  const slides = [
    {
      id: "1",
      title: "Discover Rare Gems",
      desc: "Find unique pre-loved books from sellers near you.",
      icon: "library",
      color1: colors.primary,
      color2: colors.primaryDark,
    },
    {
      id: "2",
      title: "Eco-Friendly",
      desc: "Give books a second life and help the environment.",
      icon: "leaf",
      color1: colors.success,
      color2: colors.primaryDark,
    },
    {
      id: "3",
      title: "Secure & Simple",
      desc: "Safe transactions with verified sellers and easy payments.",
      icon: "shield-checkmark",
      color1: colors.accent,
      color2: colors.primary,
    },
  ];

  useEffect(() => {
    activeIndexRef.current = activeIndex;
  }, [activeIndex]);

  useEffect(() => {
    void trackFunnelStep("onboarding", "started", { entry: "screen" });
    return () => {
      if (!completedRef.current) {
        void trackFunnelStep("onboarding", "drop_off", {
          lastStepIndex: activeIndexRef.current + 1,
          totalSteps: slides.length,
        });
      }
    };
  }, []);

  useEffect(() => {
    const currentStep = activeIndex + 1;
    if (viewedStepsRef.current.has(currentStep)) return;
    viewedStepsRef.current.add(currentStep);
    void trackFunnelStep("onboarding", "step_view", {
      stepIndex: currentStep,
      totalSteps: slides.length,
    });
  }, [activeIndex, slides.length]);

  async function handleComplete(source: "skip" | "next") {
    completedRef.current = true;
    void trackFunnelStep("onboarding", "completed", {
      source,
      completedAtStep: activeIndex + 1,
      totalSteps: slides.length,
    });
    await setHasSeenOnboarding(true);
  }

  function handleNext() {
    void trackButtonClick("onboarding_next", {
      screenName: "/onboarding",
      properties: { stepIndex: activeIndex + 1 },
    });
    if (activeIndex < slides.length - 1) {
      const nextIndex = activeIndex + 1;
      // scrollToIndex is unreliable on react-native-web (VirtualizedList needs the offset),
      // so scroll by an explicit page offset and advance state directly so the button/dots
      // update even if onViewableItemsChanged is delayed on web.
      flatListRef.current?.scrollToOffset({ offset: nextIndex * width, animated: true });
      setActiveIndex(nextIndex);
    } else {
      void handleComplete("next");
    }
  }

  // FlatList requires a stable identity for this prop, and useCallback with no changing
  // dependencies gives exactly that without reading a ref during render.
  const onViewableItemsChanged = useCallback(({ viewableItems }: any) => {
    if (viewableItems[0]) setActiveIndex(viewableItems[0].index);
  }, []);

  return (
    <View testID="onboarding-screen" style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList
        ref={flatListRef}
        data={slides}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={{ itemVisiblePercentThreshold: 50 }}
        keyExtractor={item => item.id}
        getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
        renderItem={({ item }) => (
          <View style={styles.slide}>
            <LinearGradient
              colors={[item.color1, item.color2]}
              style={styles.imageContainer}
            >
              <Ionicons name={item.icon as any} size={120} color="#fff" />
              <View style={styles.circle1} />
              <View style={styles.circle2} />
            </LinearGradient>
            <View style={styles.info}>
              <Text style={[styles.title, { color: colors.textPrimary }]}>{item.title}</Text>
              <Text style={[styles.desc, { color: colors.textSecondary }]}>{item.desc}</Text>
            </View>
          </View>
        )}
      />

      <View style={[styles.footer, { paddingBottom: insets.bottom + 30 }]}>
        <View style={styles.dotRow}>
          {slides.map((_, i) => (
            <View
              key={i}
              style={[
                styles.dot,
                { backgroundColor: i === activeIndex ? colors.primary : colors.border },
                i === activeIndex && { width: 24 },
              ]}
            />
          ))}
        </View>

        <Pressable
          testID="onboarding-next-button"
          style={({ pressed }) => [styles.btn, { backgroundColor: colors.primary, opacity: pressed ? 0.9 : 1 }]}
          onPress={handleNext}
        >
          <Text style={styles.btnText}>
            {activeIndex === slides.length - 1 ? "Get Started" : "Next"}
          </Text>
          <Ionicons name="arrow-forward" size={18} color="#fff" />
        </Pressable>

        <Pressable
          testID="onboarding-skip-button"
          style={styles.skipBtn}
          onPress={() => {
            void trackButtonClick("onboarding_skip", { screenName: "/onboarding" });
            void handleComplete("skip");
          }}
        >
          <Text style={[styles.skipTitle, { color: colors.textTertiary }]}>Skip</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  slide: { width, alignItems: "center" },
  imageContainer: {
    width: Math.min(width * 0.9, 520),
    height: Math.min(height * 0.45, 420),
    borderRadius: 40,
    marginTop: height * 0.08,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    elevation: 10,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.1,
    shadowRadius: 20,
  },
  circle1: { position: "absolute", width: 200, height: 200, borderRadius: 100, backgroundColor: "rgba(255,255,255,0.1)", top: -50, right: -50 },
  circle2: { position: "absolute", width: 150, height: 150, borderRadius: 75, backgroundColor: "rgba(255,255,255,0.05)", bottom: -30, left: -30 },
  info: { padding: 40, alignItems: "center" },
  title: { fontSize: 28, fontFamily: "Poppins_700Bold", textAlign: "center", marginBottom: 16 },
  desc: { fontSize: 16, fontFamily: "Poppins_400Regular", textAlign: "center", lineHeight: 24 },
  footer: { position: "absolute", bottom: 0, width: "100%", alignItems: "center" },
  dotRow: { flexDirection: "row", gap: 8, marginBottom: 40 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  btn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 40,
    paddingVertical: 18,
    borderRadius: 20,
    width: width * 0.8,
  },
  btnText: { color: "#fff", fontSize: 16, fontFamily: "Poppins_700Bold" },
  skipBtn: { marginTop: 20 },
  skipTitle: { fontSize: 14, fontFamily: "Poppins_600SemiBold" },
});
