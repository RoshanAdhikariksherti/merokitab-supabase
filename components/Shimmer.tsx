import React, { useEffect } from "react";
import { Animated, Easing, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";

/**
 * Shimmer / skeleton system.
 *
 * A single animated highlight sweeps across a grey placeholder instead of a spinner, so screens
 * keep their shape while data loads (no layout jump when the real content arrives).
 */
const USE_NATIVE_DRIVER = Platform.OS !== "web";

// One shared sweep value + one animation loop drive EVERY mounted Shimmer. Previously each
// instance created its own Animated.loop, so a loading grid (e.g. 4 columns x 4 rows = 16 cards,
// each with 4 placeholders) kept 64 identical animations running in parallel — pure CPU/battery
// drain on every list/detail/boot loading state. The value is ref-counted: the loop starts when
// the first shimmer mounts and stops (and resets) when the last one unmounts, so no animation
// outlives its placeholders.
let shimmerValue: Animated.Value | null = null;
let shimmerLoop: Animated.CompositeAnimation | null = null;
let shimmerSubscribers = 0;

function ensureShimmerDriver(): Animated.Value {
  if (!shimmerValue) {
    shimmerValue = new Animated.Value(-320);
    shimmerLoop = Animated.loop(
      Animated.timing(shimmerValue, {
        toValue: 320,
        duration: 1100,
        easing: Easing.linear,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    );
  }
  return shimmerValue;
}

function useShimmerTranslate(): Animated.Value {
  // Stable module singleton; safe to read during render because it is not render input that
  // changes between renders (it is created lazily once and reused).
  const translate = ensureShimmerDriver();
  useEffect(() => {
    shimmerSubscribers += 1;
    if (shimmerSubscribers === 1) shimmerLoop?.start();
    return () => {
      shimmerSubscribers = Math.max(0, shimmerSubscribers - 1);
      if (shimmerSubscribers === 0) {
        shimmerLoop?.stop();
        shimmerLoop = null;
        shimmerValue = null; // next batch restarts from the left edge
      }
    };
  }, []);
  return translate;
}

type ShimmerProps = {
  width?: number | `${number}%`;
  height: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
  baseColor?: string;
  highlightColor?: string;
};

export function Shimmer({ width = "100%", height, borderRadius = 8, style, baseColor = "#E4E7EB", highlightColor = "#F6F7F9" }: ShimmerProps) {
  const translate = useShimmerTranslate();

  return (
    <View style={[{ width, height, borderRadius, backgroundColor: baseColor, overflow: "hidden" }, style]}>
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX: translate }] }]}>
        <LinearGradient
          colors={["transparent", highlightColor, "transparent"]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
    </View>
  );
}

export function ShimmerLine({ width = "80%" as const, height = 12, style }: { width?: number | `${number}%`; height?: number; style?: StyleProp<ViewStyle> }) {
  return <Shimmer width={width} height={height} borderRadius={6} style={style} />;
}

export function ShimmerAvatar({ size = 44 }: { size?: number }) {
  return <Shimmer width={size} height={size} borderRadius={size / 2} />;
}

/** Avatar + two text lines: the shape used by chats, notifications and settings rows. */
export function ShimmerRow({ avatarSize = 44 }: { avatarSize?: number }) {
  return (
    <View style={styles.row}>
      <ShimmerAvatar size={avatarSize} />
      <View style={styles.rowBody}>
        <ShimmerLine width="55%" />
        <ShimmerLine width="85%" height={10} style={{ marginTop: 8 }} />
      </View>
    </View>
  );
}

export function ShimmerRows({ count = 6, avatarSize = 44 }: { count?: number; avatarSize?: number }) {
  return (
    <View style={{ gap: 14 }}>
      {Array.from({ length: count }, (_, index) => (
        <ShimmerRow key={"shimmer-row-" + index} avatarSize={avatarSize} />
      ))}
    </View>
  );
}

/** Mirrors BookCard so the Browse grid does not reflow when listings arrive. */
export function ShimmerBookCard({ width }: { width?: number }) {
  return (
    <View style={[styles.card, width ? { width } : undefined]}>
      <Shimmer height={160} borderRadius={16} />
      <ShimmerLine width="90%" style={{ marginTop: 10 }} />
      <ShimmerLine width="60%" height={10} style={{ marginTop: 8 }} />
      <ShimmerLine width="40%" height={14} style={{ marginTop: 10 }} />
    </View>
  );
}

export function ShimmerBookGrid({ columns = 2, rows = 3, gap = 12 }: { columns?: number; rows?: number; gap?: number }) {
  return (
    <View style={{ gap }}>
      {Array.from({ length: rows }, (_, rowIndex) => (
        <View key={"shimmer-grid-row-" + rowIndex} style={{ flexDirection: "row", gap }}>
          {Array.from({ length: columns }, (_, columnIndex) => (
            <View key={"shimmer-grid-cell-" + columnIndex} style={{ flex: 1 }}>
              <ShimmerBookCard />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

export function ShimmerRail({ items = 3 }: { items?: number }) {
  return (
    <View style={{ flexDirection: "row", gap: 12, paddingHorizontal: 16 }}>
      {Array.from({ length: items }, (_, index) => (
        <View key={"shimmer-rail-" + index} style={{ width: 140 }}>
          <Shimmer height={140} borderRadius={14} />
          <ShimmerLine width="85%" height={10} style={{ marginTop: 8 }} />
          <ShimmerLine width="55%" height={10} style={{ marginTop: 6 }} />
        </View>
      ))}
    </View>
  );
}

/** Card-shaped placeholder used by wallet/statement style screens. */
export function ShimmerCard({ height = 84 }: { height?: number }) {
  return <Shimmer height={height} borderRadius={18} />;
}

/**
 * Full-page skeleton for screens that load their data on mount (book detail, seller profile,
 * boot). It mirrors the usual header + summary + content shape so the layout does not jump.
 */
export function ShimmerPage({
  rows = 4,
  paddingTop = 24,
  style,
}: {
  rows?: number;
  paddingTop?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.page, { paddingTop }, style]}>
      <View style={styles.pageHeader}>
        <Shimmer width={44} height={44} borderRadius={14} />
        <View style={styles.pageHeaderBody}>
          <Shimmer width="55%" height={18} borderRadius={8} />
          <Shimmer width="80%" height={10} borderRadius={5} style={{ marginTop: 8 }} />
        </View>
      </View>
      <View style={styles.pageSummaryRow}>
        <View style={styles.pageSummaryCell}>
          <ShimmerCard height={92} />
        </View>
        <View style={styles.pageSummaryCell}>
          <ShimmerCard height={92} />
        </View>
      </View>
      <Shimmer height={180} borderRadius={18} />
      <ShimmerRows count={rows} avatarSize={40} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  rowBody: { flex: 1 },
  card: { borderRadius: 16, overflow: "hidden" },
  page: { flex: 1, paddingHorizontal: 16, gap: 14 },
  pageHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
  pageHeaderBody: { flex: 1 },
  pageSummaryRow: { flexDirection: "row", gap: 10, marginTop: 2 },
  pageSummaryCell: { flex: 1 },
});
