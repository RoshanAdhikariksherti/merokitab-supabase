

import React, { useEffect, useRef } from "react";
import {
  Dimensions,
  Platform,
  Image,
  StyleSheet,
  View,
  Text,
} from "react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withDelay,
  withSpring,
  withSequence,
  Easing,
  runOnJS,
  interpolate,
  Extrapolate,
} from "react-native-reanimated";
import Svg, {
  Defs,
  LinearGradient,
  Stop,
  Rect,
  Path,
  Circle,
  Ellipse,
  Line,
  G,
  Filter,
  FeDropShadow,
  Polygon,
} from "react-native-svg";
import { LinearGradient as ExpoLinearGradient } from "expo-linear-gradient";
import * as SplashScreen from "expo-splash-screen";

const { width: W, height: H } = Dimensions.get("window");

// ─── Brand Palette ────────────────────────────────────────────────────────────
const COLORS = {
  bg1: "#031A14",       // deepest dark green (from app theme)
  bg2: "#052B20",       // rich forest
  bg3: "#073822",       // mid forest
  accent: "#10B981",    // emerald
  accentDark: "#059669",
  blue: "#1A8CD8",
  blueDark: "#0D5FA0",
  orange: "#F97316",
  orangeDark: "#C2410C",
  white: "#FFFFFF",
  white80: "rgba(255,255,255,0.8)",
  white40: "rgba(255,255,255,0.4)",
  white15: "rgba(255,255,255,0.15)",
  white08: "rgba(255,255,255,0.08)",
  particle: "rgba(16,185,129,0.6)",
};

// ─── Floating Particle ────────────────────────────────────────────────────────
function Particle({ x, y, size, delay, color }: {
  x: number; y: number; size: number; delay: number; color: string;
}) {
  const opacity = useSharedValue(0);
  const translateY = useSharedValue(0);

  useEffect(() => {
    opacity.value = withDelay(
      delay,
      withSequence(
        withTiming(0.7, { duration: 800 }),
        withTiming(0, { duration: 1200, easing: Easing.out(Easing.ease) })
      )
    );
    translateY.value = withDelay(
      delay,
      withTiming(-60, { duration: 2000, easing: Easing.out(Easing.ease) })
    );
  }, []);

  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
    position: "absolute",
    left: x,
    top: y,
    width: size,
    height: size,
    borderRadius: size / 2,
    backgroundColor: color,
  }));

  return <Animated.View style={style} />;
}

// ─── Ring Pulse ───────────────────────────────────────────────────────────────
function PulseRing({ delay, size }: { delay: number; size: number }) {
  const scale = useSharedValue(0.4);
  const opacity = useSharedValue(0);

  useEffect(() => {
    scale.value = withDelay(delay, withTiming(1, { duration: 1400, easing: Easing.out(Easing.ease) }));
    opacity.value = withDelay(
      delay,
      withSequence(
        withTiming(0.35, { duration: 200 }),
        withTiming(0, { duration: 1200 })
      )
    );
  }, []);

  const style = useAnimatedStyle(() => ({
    position: "absolute",
    width: size,
    height: size,
    borderRadius: size / 2,
    borderWidth: 1.5,
    borderColor: COLORS.accent,
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
    alignSelf: "center",
    top: (H * 0.35) - size / 2 + 10,
    left: (W / 2) - size / 2,
  }));

  return <Animated.View style={style} />;
}

// ─── MeroKitab Logo (Image) ──────────────────────────────────────────────────
function MeroKitabLogo({ size = 180 }: { size?: number }) {
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Image
        source={require("../assets/images/icon.png")}
        style={{
          width: size,
          height: size,
          borderRadius: size * 0.22, // iOS-style squircle approximate
        }}
        resizeMode="contain"
      />
    </View>
  );
}

// ─── Typewriter Text ──────────────────────────────────────────────────────────
function TypewriterText({
  text,
  style,
  delay = 0,
  duration = 600,
}: {
  text: string;
  style?: object;
  delay?: number;
  duration?: number;
}) {
  const opacity = useSharedValue(0);
  const translateY = useSharedValue(12);

  useEffect(() => {
    opacity.value = withDelay(delay, withTiming(1, { duration, easing: Easing.out(Easing.cubic) }));
    translateY.value = withDelay(delay, withTiming(0, { duration, easing: Easing.out(Easing.back(1.5)) }));
  }, []);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  }));

  return (
    <Animated.Text style={[style, animStyle]}>{text}</Animated.Text>
  );
}

// ─── Progress Bar ─────────────────────────────────────────────────────────────
function ProgressBar({ onComplete }: { onComplete: () => void }) {
  const progress = useSharedValue(0);

  useEffect(() => {
    // Short brand moment (~1.1s to full) instead of blocking the app for seconds;
    // fonts load in parallel behind this gate via _layout's showApp check.
    progress.value = withDelay(
      250,
      withTiming(1, { duration: 850, easing: Easing.bezier(0.4, 0, 0.2, 1) }, (finished) => {
        if (finished) runOnJS(onComplete)();
      })
    );
  }, []);

  const barStyle = useAnimatedStyle(() => ({
    width: `${progress.value * 100}%`,
  }));

  const dotStyle = useAnimatedStyle(() => {
    const pct = progress.value * 100;
    return {
      left: `${pct}%`,
      transform: [{ translateX: -6 }],
    };
  });

  return (
    <View style={styles.progressContainer}>
      <View style={styles.progressTrack}>
        <Animated.View style={[styles.progressFill, barStyle]} />
        <Animated.View style={[styles.progressDot, dotStyle]} />
      </View>
    </View>
  );
}

// ─── Splash Screen (main export) ─────────────────────────────────────────────
interface Props {
  onFinish?: () => void;
}

export default function MeroKitabSplash({ onFinish }: Props) {
  // Master animation values
  const bgOpacity = useSharedValue(0);
  const logoScale = useSharedValue(0.55);
  const logoOpacity = useSharedValue(0);
  const overlayOut = useSharedValue(1);

  useEffect(() => {
    // BG fade in
    bgOpacity.value = withTiming(1, { duration: 400 });

    // Logo spring in
    logoOpacity.value = withDelay(200, withTiming(1, { duration: 500 }));
    logoScale.value = withDelay(
      200,
      withSpring(1, { damping: 14, stiffness: 120, mass: 0.8 })
    );

    // Hide native splash screen once custom splash is mounted
    if (Platform.OS !== "web") {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, []);

  const handleProgressComplete = () => {
    // Fade out
    overlayOut.value = withTiming(0, { duration: 400, easing: Easing.out(Easing.ease) }, (finished) => {
      if (finished && onFinish) runOnJS(onFinish)();
    });
  };

  const containerStyle = useAnimatedStyle(() => ({ opacity: overlayOut.value }));
  const logoStyle = useAnimatedStyle(() => ({
    opacity: logoOpacity.value,
    transform: [{ scale: logoScale.value }],
  }));

  // Particles config
  const particles = [
    { x: W * 0.12, y: H * 0.25, size: 5, delay: 600, color: COLORS.accent },
    { x: W * 0.85, y: H * 0.20, size: 4, delay: 900, color: COLORS.blue },
    { x: W * 0.08, y: H * 0.60, size: 6, delay: 400, color: COLORS.accent },
    { x: W * 0.90, y: H * 0.65, size: 3, delay: 1100, color: COLORS.orange },
    { x: W * 0.25, y: H * 0.15, size: 4, delay: 700, color: COLORS.blue },
    { x: W * 0.72, y: H * 0.78, size: 5, delay: 500, color: COLORS.accent },
    { x: W * 0.50, y: H * 0.12, size: 3, delay: 1300, color: COLORS.white40 },
    { x: W * 0.35, y: H * 0.82, size: 4, delay: 800, color: COLORS.blue },
    { x: W * 0.65, y: H * 0.10, size: 5, delay: 1000, color: COLORS.orange },
    { x: W * 0.15, y: H * 0.42, size: 3, delay: 1200, color: COLORS.accent },
    { x: W * 0.80, y: H * 0.45, size: 4, delay: 650, color: COLORS.white40 },
    { x: W * 0.45, y: H * 0.90, size: 3, delay: 950, color: COLORS.blue },
  ];

  return (
    <Animated.View style={[styles.root, containerStyle]}>
      {/* ── Background ── */}
      <ExpoLinearGradient
        colors={[COLORS.bg1, COLORS.bg2, COLORS.bg3]}
        locations={[0, 0.5, 1]}
        start={{ x: 0.2, y: 0 }}
        end={{ x: 0.8, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      {/* ── Radial glow behind logo ── */}
      <View style={styles.glowCircle} />

      {/* ── Grid pattern overlay ── */}
      <View style={styles.gridOverlay} pointerEvents="none">
        {Array.from({ length: 14 }).map((_, i) => (
          <View
            key={i}
            style={[
              styles.gridLine,
              { top: (H / 14) * i, opacity: 0.04 + (i % 3) * 0.01 },
            ]}
          />
        ))}
        {Array.from({ length: 10 }).map((_, i) => (
          <View
            key={`v${i}`}
            style={[
              styles.gridLineV,
              { left: (W / 10) * i, opacity: 0.03 + (i % 2) * 0.01 },
            ]}
          />
        ))}
      </View>

      {/* ── Particles ── */}
      {particles.map((p, i) => (
        <Particle key={i} {...p} />
      ))}

      {/* ── Pulse rings ── */}
      <PulseRing delay={300} size={180} />
      <PulseRing delay={600} size={240} />
      <PulseRing delay={900} size={300} />

      {/* ── Logo ── */}
      <View style={styles.logoArea}>
        <Animated.View style={logoStyle}>
          <MeroKitabLogo size={200} />
        </Animated.View>

        {/* App name */}
        <TypewriterText
          text="MeroKitab"
          style={styles.appName}
          delay={600}
          duration={700}
        />
        <TypewriterText
          text="आफ्नो पुस्तकहरू किन्नुस् र बेच्नुस्"
          style={styles.tagline}
          delay={900}
          duration={700}
        />

        {/* Divider */}
        <Animated.View
          style={[
            styles.divider,
            useAnimatedStyle(() => ({
              opacity: withDelay(700, withTiming(1, { duration: 500 })),
              scaleX: withDelay(700, withTiming(1, { duration: 600, easing: Easing.out(Easing.exp) })),
            })),
          ]}
        />
      </View>

      {/* ── Progress bar ── */}
      <View style={styles.bottomArea}>
        <ProgressBar onComplete={handleProgressComplete} />
        <TypewriterText
          text="मेरो किताब"
          style={styles.devanagariLabel}
          delay={800}
          duration={450}
        />
      </View>

      {/* ── Corner accents ── */}
      <View style={[styles.cornerAccent, styles.topLeft]} />
      <View style={[styles.cornerAccent, styles.topRight]} />
      <View style={[styles.cornerAccent, styles.bottomLeft]} />
      <View style={[styles.cornerAccent, styles.bottomRight]} />
    </Animated.View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const EMERALD = COLORS.accent;

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.bg1,
  },
  glowCircle: {
    position: "absolute",
    width: 340,
    height: 340,
    borderRadius: 170,
    backgroundColor: "transparent",
    top: H * 0.35 - 170 + 10,
    left: W / 2 - 170,
    // Soft glow via shadow
    ...Platform.select({
      ios: {
        shadowColor: EMERALD,
        shadowOffset: { width: 0, height: 0 },
        shadowOpacity: 0.22,
        shadowRadius: 80,
      },
      android: { elevation: 0 },
    }),
    borderWidth: 1,
    borderColor: "rgba(16,185,129,0.08)",
  },
  gridOverlay: {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
  },
  gridLine: {
    position: "absolute",
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: COLORS.accent,
  },
  gridLineV: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: COLORS.accent,
  },
  logoArea: {
    alignItems: "center",
    marginTop: -H * 0.05,
  },
  appName: {
    fontFamily: "Poppins_700Bold",
    fontSize: 38,
    color: COLORS.white,
    letterSpacing: 1.2,
    marginTop: 16,
    textShadowColor: "rgba(16,185,129,0.6)",
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 16,
  },
  tagline: {
    fontFamily: "NotoSansDevanagari_400Regular",
    fontSize: 13,
    color: "rgba(255,255,255,0.55)",
    letterSpacing: 0.5,
    marginTop: 6,
  },
  divider: {
    width: 56,
    height: 2,
    borderRadius: 1,
    backgroundColor: EMERALD,
    marginTop: 18,
    opacity: 0,
  },
  bottomArea: {
    position: "absolute",
    bottom: 52,
    left: 40,
    right: 40,
    alignItems: "center",
  },
  progressContainer: {
    width: "100%",
    alignItems: "center",
    marginBottom: 14,
  },
  progressTrack: {
    width: "100%",
    height: 3,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.10)",
    overflow: "visible",
    position: "relative",
  },
  progressFill: {
    height: "100%",
    borderRadius: 2,
    backgroundColor: EMERALD,
    // gradient shimmer via shadowColor trick
    ...Platform.select({
      ios: {
        shadowColor: EMERALD,
        shadowOffset: { width: 0, height: 0 },
        shadowOpacity: 1,
        shadowRadius: 4,
      },
    }),
  },
  progressDot: {
    position: "absolute",
    top: -4,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: COLORS.white,
    borderWidth: 2,
    borderColor: EMERALD,
    ...Platform.select({
      ios: {
        shadowColor: EMERALD,
        shadowOffset: { width: 0, height: 0 },
        shadowOpacity: 0.9,
        shadowRadius: 6,
      },
    }),
  },
  devanagariLabel: {
    fontFamily: "NotoSansDevanagari_400Regular",
    fontSize: 12,
    color: "rgba(255,255,255,0.28)",
    letterSpacing: 3,
    textTransform: "uppercase",
  },
  // Corner accent lines
  cornerAccent: {
    position: "absolute",
    width: 32,
    height: 32,
    borderColor: "rgba(16,185,129,0.35)",
  },
  topLeft: {
    top: 40,
    left: 24,
    borderTopWidth: 1.5,
    borderLeftWidth: 1.5,
  },
  topRight: {
    top: 40,
    right: 24,
    borderTopWidth: 1.5,
    borderRightWidth: 1.5,
  },
  bottomLeft: {
    bottom: 40,
    left: 24,
    borderBottomWidth: 1.5,
    borderLeftWidth: 1.5,
  },
  bottomRight: {
    bottom: 40,
    right: 24,
    borderBottomWidth: 1.5,
    borderRightWidth: 1.5,
  },
});
