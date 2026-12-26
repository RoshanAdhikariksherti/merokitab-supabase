import React, { useEffect } from "react";
import {
  Animated,
  Easing,
  Platform,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import type { ThemeColors } from "@/constants/colors";

/**
 * Shimmer / skeleton system.
 *
 * A single shared animated highlight sweeps across every mounted placeholder instead of a
 * spinner, keeping every screen's exact geometry while data loads (zero layout jump).
 * All skeletons accept an optional `colors` theme object so they blend seamlessly into every
 * light, tinted, and dark/premium MeroKitab theme.
 */
const USE_NATIVE_DRIVER = Platform.OS !== "web";

// One shared sweep value + one animation loop drive EVERY mounted Shimmer across the screen.
// Ref-counted: starts when the first shimmer mounts and stops/resets when the last unmounts.
let shimmerValue: Animated.Value | null = null;
let shimmerLoop: Animated.CompositeAnimation | null = null;
let shimmerSubscribers = 0;

function ensureShimmerDriver(): Animated.Value {
  if (!shimmerValue) {
    shimmerValue = new Animated.Value(-360);
    shimmerLoop = Animated.loop(
      Animated.timing(shimmerValue, {
        toValue: 360,
        duration: 1150,
        easing: Easing.linear,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    );
  }
  return shimmerValue;
}

function useShimmerTranslate(): Animated.Value {
  const translate = ensureShimmerDriver();
  useEffect(() => {
    shimmerSubscribers += 1;
    if (shimmerSubscribers === 1) shimmerLoop?.start();
    return () => {
      shimmerSubscribers = Math.max(0, shimmerSubscribers - 1);
      if (shimmerSubscribers === 0) {
        shimmerLoop?.stop();
        shimmerLoop = null;
        shimmerValue = null;
      }
    };
  }, []);
  return translate;
}

export type ShimmerPalette = {
  base: string;
  highlight: string;
  softHighlight: string;
  cardBg: string;
  border: string;
  isDark: boolean;
};

function parseHexLuminance(hex?: string): number | null {
  if (!hex || typeof hex !== "string") return null;
  const clean = hex.trim().replace("#", "");
  if (clean.length !== 3 && clean.length !== 6) return null;
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) return null;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/**
 * Derives crisp, low-contrast skeleton colors from any active ThemeColors object.
 * Works safely without ThemeColors (e.g. standalone unit tests) by falling back to a clean neutral.
 */
export function getShimmerPalette(colors?: Partial<ThemeColors>): ShimmerPalette {
  const lum = parseHexLuminance(colors?.background) ?? parseHexLuminance(colors?.card);
  const isDark = Boolean(colors?.isPremium) || (lum !== null && lum < 0.45);

  if (isDark) {
    return {
      base: "rgba(255,255,255,0.09)",
      softHighlight: "rgba(255,255,255,0.04)",
      highlight: "rgba(255,255,255,0.20)",
      cardBg: colors?.card || "rgba(255,255,255,0.05)",
      border: colors?.border || "rgba(255,255,255,0.08)",
      isDark: true,
    };
  }

  return {
    base: "rgba(18, 59, 93, 0.09)",
    softHighlight: "rgba(255, 255, 255, 0.35)",
    highlight: "rgba(255, 255, 255, 0.78)",
    cardBg: colors?.card || "#FFFFFF",
    border: colors?.border || "rgba(18, 59, 93, 0.08)",
    isDark: false,
  };
}

type ShimmerProps = {
  width?: number | `${number}%`;
  height: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
  baseColor?: string;
  highlightColor?: string;
  colors?: Partial<ThemeColors>;
};

export const Shimmer = React.memo(function Shimmer({
  width = "100%",
  height,
  borderRadius = 8,
  style,
  baseColor,
  highlightColor,
  colors,
}: ShimmerProps) {
  const translate = useShimmerTranslate();
  const palette = getShimmerPalette(colors);
  const resolvedBase = baseColor ?? palette.base;
  const resolvedHighlight = highlightColor ?? palette.highlight;

  return (
    <View
      style={[
        { width, height, borderRadius, backgroundColor: resolvedBase, overflow: "hidden" },
        style,
      ]}
    >
      <Animated.View
        style={[
          styles.sheen,
          { transform: [{ translateX: translate }] },
        ]}
      >
        <LinearGradient
          colors={["transparent", palette.softHighlight, resolvedHighlight, palette.softHighlight, "transparent"]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
    </View>
  );
});

export function ShimmerLine({
  width = "80%" as const,
  height = 12,
  borderRadius = 6,
  style,
  colors,
}: {
  width?: number | `${number}%`;
  height?: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
  colors?: Partial<ThemeColors>;
}) {
  return <Shimmer width={width} height={height} borderRadius={borderRadius} style={style} colors={colors} />;
}

export function ShimmerPill({
  width = 72,
  height = 24,
  style,
  colors,
}: {
  width?: number | `${number}%`;
  height?: number;
  style?: StyleProp<ViewStyle>;
  colors?: Partial<ThemeColors>;
}) {
  return <Shimmer width={width} height={height} borderRadius={height / 2} style={style} colors={colors} />;
}

export function ShimmerAvatar({
  size = 44,
  colors,
  style,
}: {
  size?: number;
  colors?: Partial<ThemeColors>;
  style?: StyleProp<ViewStyle>;
}) {
  return <Shimmer width={size} height={size} borderRadius={size / 2} colors={colors} style={style} />;
}

/** Avatar + two text lines: used by compact list rows. */
export function ShimmerRow({
  avatarSize = 44,
  colors,
  showTrailing = false,
}: {
  avatarSize?: number;
  colors?: Partial<ThemeColors>;
  showTrailing?: boolean;
}) {
  const palette = getShimmerPalette(colors);
  return (
    <View style={[styles.row, { backgroundColor: palette.cardBg, borderColor: palette.border }]}>
      <ShimmerAvatar size={avatarSize} colors={colors} />
      <View style={styles.rowBody}>
        <ShimmerLine width="58%" height={12} colors={colors} />
        <ShimmerLine width="82%" height={10} style={{ marginTop: 7 }} colors={colors} />
      </View>
      {showTrailing ? <Shimmer width={52} height={22} borderRadius={11} colors={colors} /> : null}
    </View>
  );
}

export function ShimmerRows({
  count = 6,
  avatarSize = 44,
  colors,
  showTrailing = false,
}: {
  count?: number;
  avatarSize?: number;
  colors?: Partial<ThemeColors>;
  showTrailing?: boolean;
}) {
  return (
    <View style={{ gap: 10 }}>
      {Array.from({ length: count }, (_, index) => (
        <ShimmerRow
          key={"shimmer-row-" + index}
          avatarSize={avatarSize}
          colors={colors}
          showTrailing={showTrailing}
        />
      ))}
    </View>
  );
}

/** Mirrors BookCard (both vertical grid card and horizontal list card) with zero reflow. */
export function ShimmerBookCard({
  width,
  horizontal = false,
  colors,
}: {
  width?: number;
  horizontal?: boolean;
  colors?: Partial<ThemeColors>;
}) {
  const palette = getShimmerPalette(colors);

  if (horizontal) {
    return (
      <View
        style={[
          styles.hCard,
          {
            backgroundColor: palette.cardBg,
            borderColor: palette.border,
          },
          width ? { width } : undefined,
        ]}
      >
        <View style={styles.hImageWrap}>
          <Shimmer height={130} borderRadius={12} colors={colors} />
          <View style={styles.badgeOverlayTopLeft}>
            <Shimmer width={48} height={16} borderRadius={6} colors={colors} />
          </View>
        </View>
        <View style={styles.hInfo}>
          <ShimmerLine width="85%" height={14} colors={colors} />
          <ShimmerLine width="50%" height={11} style={{ marginTop: 6 }} colors={colors} />
          <View style={styles.inlineRow}>
            <Shimmer width={68} height={16} borderRadius={6} colors={colors} />
            <Shimmer width={44} height={11} borderRadius={5} colors={colors} />
          </View>
          <View style={styles.inlineRow}>
            <Shimmer width={12} height={12} borderRadius={6} colors={colors} />
            <Shimmer width="55%" height={10} borderRadius={5} colors={colors} />
          </View>
          <Shimmer width={60} height={18} borderRadius={8} style={{ marginTop: 4 }} colors={colors} />
        </View>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: palette.cardBg,
          borderColor: palette.border,
        },
        width ? { width } : { flex: 1 },
      ]}
    >
      <View style={styles.cardImageWrap}>
        <Shimmer height={160} borderRadius={0} colors={colors} />
        <View style={styles.badgeOverlayTopLeft}>
          <Shimmer width={52} height={18} borderRadius={7} colors={colors} />
        </View>
        <View style={styles.badgeOverlayBottomRight}>
          <Shimmer width={30} height={30} borderRadius={15} colors={colors} />
        </View>
      </View>
      <View style={styles.cardInfo}>
        <ShimmerLine width="92%" height={12} colors={colors} />
        <ShimmerLine width="68%" height={12} style={{ marginTop: 5 }} colors={colors} />
        <ShimmerLine width="48%" height={10} style={{ marginTop: 7 }} colors={colors} />
        <ShimmerLine width="42%" height={15} style={{ marginTop: 8 }} colors={colors} />
        <View style={[styles.inlineRow, { marginTop: 5 }]}>
          <Shimmer width={10} height={10} borderRadius={5} colors={colors} />
          <ShimmerLine width="58%" height={9} colors={colors} />
        </View>
      </View>
    </View>
  );
}

export function ShimmerBookGrid({
  columns = 2,
  rows = 3,
  gap = 12,
  colors,
}: {
  columns?: number;
  rows?: number;
  gap?: number;
  colors?: Partial<ThemeColors>;
}) {
  return (
    <View style={{ gap }}>
      {Array.from({ length: rows }, (_, rowIndex) => (
        <View key={"shimmer-grid-row-" + rowIndex} style={{ flexDirection: "row", gap }}>
          {Array.from({ length: columns }, (_, columnIndex) => (
            <View key={"shimmer-grid-cell-" + columnIndex} style={{ flex: 1 }}>
              <ShimmerBookCard colors={colors} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

/** Matches Home's horizontal BookCard rail (`width: 156`, full card chrome). */
export function ShimmerRail({
  items = 3,
  colors,
}: {
  items?: number;
  colors?: Partial<ThemeColors>;
}) {
  return (
    <View style={styles.rail}>
      {Array.from({ length: items }, (_, index) => (
        <ShimmerBookCard key={"shimmer-rail-" + index} width={156} colors={colors} />
      ))}
    </View>
  );
}

/** Matches Home's loading sections: Recommended rail + Near You 2-col grid + New Arrivals rail. */
export function ShimmerHomeSections({ colors }: { colors?: Partial<ThemeColors> }) {
  return (
    <View style={{ marginTop: 18, gap: 20 }}>
      <View style={{ gap: 12 }}>
        <View style={styles.sectionHeaderRow}>
          <View style={styles.inlineRow}>
            <Shimmer width={26} height={26} borderRadius={8} colors={colors} />
            <Shimmer width={158} height={17} borderRadius={6} colors={colors} />
          </View>
          <Shimmer width={54} height={13} borderRadius={6} colors={colors} />
        </View>
        <ShimmerRail items={3} colors={colors} />
      </View>

      <View style={{ gap: 12, paddingHorizontal: 16 }}>
        <View style={[styles.sectionHeaderRow, { paddingHorizontal: 0 }]}>
          <View style={styles.inlineRow}>
            <Shimmer width={26} height={26} borderRadius={8} colors={colors} />
            <Shimmer width={120} height={17} borderRadius={6} colors={colors} />
          </View>
          <Shimmer width={54} height={13} borderRadius={6} colors={colors} />
        </View>
        <ShimmerBookGrid columns={2} rows={2} gap={12} colors={colors} />
      </View>
    </View>
  );
}

/** Matches app/categories.tsx grid tiles (icon circle, title line, count pill). */
export function ShimmerCategoriesGrid({
  count = 12,
  colors,
}: {
  count?: number;
  colors?: Partial<ThemeColors>;
}) {
  const palette = getShimmerPalette(colors);
  return (
    <View style={styles.categoryGrid}>
      {Array.from({ length: count }, (_, index) => (
        <View
          key={"cat-skel-" + index}
          style={[
            styles.categoryCard,
            { backgroundColor: palette.cardBg, borderColor: palette.border },
          ]}
        >
          <Shimmer width={38} height={38} borderRadius={19} colors={colors} />
          <ShimmerLine width="74%" height={10} style={{ marginTop: 10 }} colors={colors} />
          <Shimmer width={32} height={16} borderRadius={8} style={{ marginTop: 8 }} colors={colors} />
        </View>
      ))}
    </View>
  );
}

/** Matches app/(tabs)/cart.tsx layout: header, seller bar, item cards with checkbox/cover/stepper, summary & CTA. */
export function ShimmerCartScreen({
  topInset = 24,
  colors,
}: {
  topInset?: number;
  colors?: Partial<ThemeColors>;
}) {
  const palette = getShimmerPalette(colors);
  return (
    <View style={[styles.fullScreen, { paddingTop: topInset + 14 }]}>
      <View style={styles.cartHeader}>
        <View>
          <Shimmer width={128} height={24} borderRadius={8} colors={colors} />
          <Shimmer width={84} height={12} borderRadius={6} style={{ marginTop: 6 }} colors={colors} />
        </View>
        <Shimmer width={68} height={30} borderRadius={15} colors={colors} />
      </View>

      <View style={[styles.sellerBar, { backgroundColor: palette.cardBg, borderColor: palette.border }]}>
        <ShimmerAvatar size={24} colors={colors} />
        <Shimmer width="42%" height={12} borderRadius={6} colors={colors} />
        <View style={{ flex: 1 }} />
        <Shimmer width={58} height={20} borderRadius={10} colors={colors} />
      </View>

      <View style={{ gap: 12 }}>
        {Array.from({ length: 3 }, (_, index) => (
          <View
            key={"cart-skel-" + index}
            style={[styles.cartCard, { backgroundColor: palette.cardBg, borderColor: palette.border }]}
          >
            <Shimmer width={20} height={20} borderRadius={6} colors={colors} />
            <Shimmer width={68} height={86} borderRadius={10} colors={colors} />
            <View style={{ flex: 1, gap: 6 }}>
              <ShimmerLine width="88%" height={13} colors={colors} />
              <ShimmerLine width="56%" height={10} colors={colors} />
              <Shimmer width={64} height={18} borderRadius={6} colors={colors} />
              <ShimmerLine width="42%" height={15} style={{ marginTop: 2 }} colors={colors} />
            </View>
            <View style={{ alignItems: "flex-end", justifyContent: "space-between", height: 84 }}>
              <Shimmer width={66} height={28} borderRadius={10} colors={colors} />
              <Shimmer width={24} height={24} borderRadius={8} colors={colors} />
            </View>
          </View>
        ))}
      </View>

      <View style={[styles.summaryCard, { backgroundColor: palette.cardBg, borderColor: palette.border }]}>
        <View style={styles.spaceBetween}>
          <Shimmer width={90} height={12} borderRadius={6} colors={colors} />
          <Shimmer width={64} height={12} borderRadius={6} colors={colors} />
        </View>
        <View style={styles.spaceBetween}>
          <Shimmer width={74} height={14} borderRadius={6} colors={colors} />
          <Shimmer width={84} height={18} borderRadius={6} colors={colors} />
        </View>
        <Shimmer height={48} borderRadius={14} style={{ marginTop: 4 }} colors={colors} />
      </View>
    </View>
  );
}

/** Matches app/wallet.tsx: back header, 2x2 metric grid, donate/points card, transaction rows. */
export function ShimmerWalletScreen({
  topInset = 24,
  colors,
}: {
  topInset?: number;
  colors?: Partial<ThemeColors>;
}) {
  const palette = getShimmerPalette(colors);
  return (
    <View style={[styles.fullScreen, { paddingTop: topInset + 14 }]}>
      <View style={styles.inlineRow}>
        <Shimmer width={40} height={40} borderRadius={12} colors={colors} />
        <View style={{ flex: 1 }}>
          <Shimmer width={140} height={22} borderRadius={7} colors={colors} />
          <Shimmer width={180} height={11} borderRadius={5} style={{ marginTop: 6 }} colors={colors} />
        </View>
      </View>

      <View style={{ gap: 10 }}>
        <View style={styles.twoCol}>
          {[0, 1].map((i) => (
            <View
              key={"wallet-stat-a-" + i}
              style={[styles.statCard, { backgroundColor: palette.cardBg, borderColor: palette.border }]}
            >
              <Shimmer width={28} height={28} borderRadius={8} colors={colors} />
              <Shimmer width="55%" height={10} borderRadius={5} style={{ marginTop: 10 }} colors={colors} />
              <Shimmer width="42%" height={20} borderRadius={6} style={{ marginTop: 6 }} colors={colors} />
            </View>
          ))}
        </View>
        <View style={styles.twoCol}>
          {[0, 1].map((i) => (
            <View
              key={"wallet-stat-b-" + i}
              style={[styles.statCard, { backgroundColor: palette.cardBg, borderColor: palette.border }]}
            >
              <Shimmer width={28} height={28} borderRadius={8} colors={colors} />
              <Shimmer width="55%" height={10} borderRadius={5} style={{ marginTop: 10 }} colors={colors} />
              <Shimmer width="42%" height={20} borderRadius={6} style={{ marginTop: 6 }} colors={colors} />
            </View>
          ))}
        </View>
      </View>

      <View style={[styles.summaryCard, { backgroundColor: palette.cardBg, borderColor: palette.border, gap: 12 }]}>
        <Shimmer width="46%" height={16} borderRadius={6} colors={colors} />
        <Shimmer height={44} borderRadius={12} colors={colors} />
        <Shimmer height={44} borderRadius={12} colors={colors} />
        <Shimmer height={46} borderRadius={14} colors={colors} />
      </View>

      <Shimmer width={132} height={15} borderRadius={6} colors={colors} />
      <ShimmerRows count={3} avatarSize={36} showTrailing colors={colors} />
    </View>
  );
}

/** Matches app/book/[id].tsx: full cover hero, title/price/chips, seller card, description, sticky action bar. */
export function ShimmerBookDetail({
  topInset = 0,
  colors,
}: {
  topInset?: number;
  colors?: Partial<ThemeColors>;
}) {
  const palette = getShimmerPalette(colors);
  return (
    <View style={styles.bookDetailRoot}>
      <View style={styles.heroWrap}>
        <Shimmer height={300} borderRadius={0} colors={colors} />
        <View style={[styles.heroNavOverlay, { top: Math.max(12, topInset + 8) }]}>
          <Shimmer width={40} height={40} borderRadius={20} colors={colors} />
          <View style={styles.inlineRow}>
            <Shimmer width={40} height={40} borderRadius={20} colors={colors} />
            <Shimmer width={40} height={40} borderRadius={20} colors={colors} />
          </View>
        </View>
      </View>

      <View style={styles.bookDetailBody}>
        <View style={styles.inlineRow}>
          <ShimmerPill width={72} height={22} colors={colors} />
          <ShimmerPill width={86} height={22} colors={colors} />
        </View>
        <ShimmerLine width="92%" height={22} colors={colors} />
        <ShimmerLine width="56%" height={14} colors={colors} />
        <View style={[styles.inlineRow, { marginTop: 4 }]}>
          <Shimmer width={104} height={28} borderRadius={8} colors={colors} />
          <Shimmer width={64} height={16} borderRadius={6} colors={colors} />
          <ShimmerPill width={62} height={22} colors={colors} />
        </View>

        <View style={[styles.sellerCard, { backgroundColor: palette.cardBg, borderColor: palette.border }]}>
          <ShimmerAvatar size={48} colors={colors} />
          <View style={{ flex: 1, gap: 6 }}>
            <ShimmerLine width="55%" height={14} colors={colors} />
            <ShimmerLine width="75%" height={11} colors={colors} />
          </View>
          <Shimmer width={78} height={34} borderRadius={10} colors={colors} />
        </View>

        <View style={{ gap: 8, marginTop: 4 }}>
          <Shimmer width={118} height={15} borderRadius={6} colors={colors} />
          <ShimmerLine width="100%" height={12} colors={colors} />
          <ShimmerLine width="94%" height={12} colors={colors} />
          <ShimmerLine width="72%" height={12} colors={colors} />
        </View>
      </View>

      <View style={[styles.stickyBar, { backgroundColor: palette.cardBg, borderTopColor: palette.border }]}>
        <Shimmer width={52} height={48} borderRadius={14} colors={colors} />
        <View style={{ flex: 1 }}>
          <Shimmer height={48} borderRadius={14} colors={colors} />
        </View>
        <View style={{ flex: 1 }}>
          <Shimmer height={48} borderRadius={14} colors={colors} />
        </View>
      </View>
    </View>
  );
}

/** Alternating chat bubbles matching QuickChat and ChatDetail. */
export function ShimmerChatThread({
  count = 6,
  colors,
}: {
  count?: number;
  colors?: Partial<ThemeColors>;
}) {
  const widths: `${number}%`[] = ["66%", "52%", "74%", "44%", "68%", "58%"];
  const heights = [48, 38, 62, 36, 52, 40];
  return (
    <View style={{ gap: 12 }}>
      {Array.from({ length: count }, (_, index) => {
        const isMine = index % 2 === 1;
        return (
          <View
            key={"chat-bubble-" + index}
            style={[
              styles.bubbleRow,
              isMine ? { justifyContent: "flex-end" } : { justifyContent: "flex-start" },
            ]}
          >
            {!isMine ? <ShimmerAvatar size={28} colors={colors} /> : null}
            <View style={{ width: widths[index % widths.length], gap: 4 }}>
              <Shimmer
                height={heights[index % heights.length]}
                borderRadius={16}
                colors={colors}
              />
              <Shimmer
                width={42}
                height={8}
                borderRadius={4}
                style={isMine ? { alignSelf: "flex-end" } : { alignSelf: "flex-start" }}
                colors={colors}
              />
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** Matches app/chat/[id].tsx: top bar with back/avatar/name, alternating bubbles, bottom composer bar. */
export function ShimmerChatScreen({
  topInset = 24,
  colors,
}: {
  topInset?: number;
  colors?: Partial<ThemeColors>;
}) {
  const palette = getShimmerPalette(colors);
  return (
    <View style={styles.chatScreenRoot}>
      <View
        style={[
          styles.chatHeader,
          { paddingTop: topInset + 10, backgroundColor: palette.cardBg, borderBottomColor: palette.border },
        ]}
      >
        <Shimmer width={36} height={36} borderRadius={12} colors={colors} />
        <ShimmerAvatar size={42} colors={colors} />
        <View style={{ flex: 1, gap: 6 }}>
          <ShimmerLine width="50%" height={14} colors={colors} />
          <ShimmerLine width="28%" height={10} colors={colors} />
        </View>
        <Shimmer width={36} height={36} borderRadius={12} colors={colors} />
      </View>

      <View style={styles.chatBody}>
        <ShimmerChatThread count={7} colors={colors} />
      </View>

      <View style={[styles.composerBar, { backgroundColor: palette.cardBg, borderTopColor: palette.border }]}>
        <Shimmer width={38} height={38} borderRadius={19} colors={colors} />
        <View style={{ flex: 1 }}>
          <Shimmer height={42} borderRadius={21} colors={colors} />
        </View>
        <Shimmer width={42} height={42} borderRadius={21} colors={colors} />
      </View>
    </View>
  );
}

/** Matches app/seller/[id].tsx review cards: avatar, reviewer name, 5-star row, body lines. */
export function ShimmerSellerReviews({
  count = 2,
  colors,
}: {
  count?: number;
  colors?: Partial<ThemeColors>;
}) {
  const palette = getShimmerPalette(colors);
  return (
    <View style={{ gap: 10 }}>
      {Array.from({ length: count }, (_, index) => (
        <View
          key={"review-skel-" + index}
          style={[styles.reviewCard, { backgroundColor: palette.cardBg, borderColor: palette.border }]}
        >
          <View style={styles.inlineRow}>
            <ShimmerAvatar size={36} colors={colors} />
            <View style={{ flex: 1, gap: 6 }}>
              <ShimmerLine width="46%" height={12} colors={colors} />
              <View style={{ flexDirection: "row", gap: 4 }}>
                {[0, 1, 2, 3, 4].map((star) => (
                  <Shimmer key={"star-" + star} width={11} height={11} borderRadius={3} colors={colors} />
                ))}
              </View>
            </View>
            <Shimmer width={54} height={10} borderRadius={5} colors={colors} />
          </View>
          <ShimmerLine width="92%" height={11} style={{ marginTop: 10 }} colors={colors} />
          <ShimmerLine width="64%" height={11} style={{ marginTop: 6 }} colors={colors} />
        </View>
      ))}
    </View>
  );
}

/** Matches app/checkout.tsx loading skeleton. */
export function ShimmerCheckoutSkeleton({ colors }: { colors?: Partial<ThemeColors> }) {
  const palette = getShimmerPalette(colors);
  return (
    <View style={{ gap: 14, paddingHorizontal: 16, paddingTop: 12 }}>
      <View style={[styles.summaryCard, { backgroundColor: palette.cardBg, borderColor: palette.border }]}>
        <Shimmer width="45%" height={15} borderRadius={6} colors={colors} />
        <View style={[styles.inlineRow, { marginTop: 4 }]}>
          <Shimmer width={56} height={70} borderRadius={8} colors={colors} />
          <View style={{ flex: 1, gap: 6 }}>
            <ShimmerLine width="82%" height={13} colors={colors} />
            <ShimmerLine width="52%" height={10} colors={colors} />
            <ShimmerLine width="36%" height={14} colors={colors} />
          </View>
        </View>
      </View>
      <View style={styles.twoCol}>
        <Shimmer height={64} borderRadius={14} colors={colors} />
        <Shimmer height={64} borderRadius={14} colors={colors} />
      </View>
      <Shimmer height={52} borderRadius={14} colors={colors} />
    </View>
  );
}

/** Card-shaped placeholder used by summary/metric screens. */
export function ShimmerCard({
  height = 84,
  borderRadius = 18,
  colors,
}: {
  height?: number;
  borderRadius?: number;
  colors?: Partial<ThemeColors>;
}) {
  return <Shimmer height={height} borderRadius={borderRadius} colors={colors} />;
}

/**
 * Full-page boot skeleton mirroring the real Home shell: greeting header + search bar +
 * category icon row + horizontal book rail + 2-column grid.
 */
export function ShimmerPage({
  rows = 2,
  paddingTop = 24,
  style,
  colors,
}: {
  rows?: number;
  paddingTop?: number;
  style?: StyleProp<ViewStyle>;
  colors?: Partial<ThemeColors>;
}) {
  return (
    <View style={[styles.page, { paddingTop }, style]}>
      <View style={styles.pageHeader}>
        <View style={{ flex: 1, gap: 7 }}>
          <Shimmer width="42%" height={12} borderRadius={6} colors={colors} />
          <Shimmer width="62%" height={22} borderRadius={8} colors={colors} />
        </View>
        <Shimmer width={40} height={40} borderRadius={14} colors={colors} />
        <ShimmerAvatar size={40} colors={colors} />
      </View>

      <Shimmer height={48} borderRadius={14} colors={colors} />

      <View style={styles.quickCatRow}>
        {[0, 1, 2, 3].map((i) => (
          <View key={"boot-cat-" + i} style={{ flex: 1, alignItems: "center", gap: 6 }}>
            <Shimmer width={52} height={52} borderRadius={16} colors={colors} />
            <Shimmer width="72%" height={10} borderRadius={5} colors={colors} />
          </View>
        ))}
      </View>

      <View style={{ gap: 10 }}>
        <View style={styles.spaceBetween}>
          <Shimmer width={148} height={17} borderRadius={6} colors={colors} />
          <Shimmer width={52} height={12} borderRadius={6} colors={colors} />
        </View>
        <View style={{ flexDirection: "row", gap: 12, overflow: "hidden" }}>
          <ShimmerBookCard width={156} colors={colors} />
          <ShimmerBookCard width={156} colors={colors} />
        </View>
      </View>

      {rows > 0 ? <ShimmerBookGrid columns={2} rows={Math.min(rows, 2)} gap={12} colors={colors} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  sheen: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: "120%",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  rowBody: { flex: 1 },
  inlineRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  spaceBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  twoCol: { flexDirection: "row", gap: 10 },
  card: {
    borderRadius: 16,
    overflow: "hidden",
    borderWidth: 1,
    marginBottom: 8,
  },
  cardImageWrap: { width: "100%", height: 160, position: "relative" },
  cardInfo: { padding: 12 },
  badgeOverlayTopLeft: { position: "absolute", top: 10, left: 10 },
  badgeOverlayBottomRight: { position: "absolute", bottom: 10, right: 10 },
  hCard: {
    flexDirection: "row",
    borderRadius: 16,
    overflow: "hidden",
    borderWidth: 1,
    padding: 10,
    marginBottom: 12,
  },
  hImageWrap: { width: 100, height: 130, borderRadius: 12, overflow: "hidden", position: "relative" },
  hInfo: { flex: 1, paddingLeft: 14, justifyContent: "center", gap: 4 },
  rail: { flexDirection: "row", gap: 12, paddingHorizontal: 16, overflow: "hidden" },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
  },
  categoryGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  categoryCard: {
    width: "23%",
    minWidth: 74,
    alignItems: "center",
    paddingVertical: 14,
    paddingHorizontal: 8,
    borderRadius: 14,
    borderWidth: 1,
  },
  fullScreen: { flex: 1, paddingHorizontal: 16, gap: 14 },
  cartHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sellerBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  cartCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  summaryCard: {
    padding: 16,
    borderRadius: 18,
    borderWidth: 1,
    gap: 10,
  },
  statCard: {
    flex: 1,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  bookDetailRoot: { flex: 1 },
  heroWrap: { position: "relative", width: "100%", height: 300 },
  heroNavOverlay: {
    position: "absolute",
    left: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  bookDetailBody: { flex: 1, paddingHorizontal: 16, paddingTop: 18, gap: 12 },
  sellerCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    marginTop: 6,
  },
  stickyBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  bubbleRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  chatScreenRoot: { flex: 1 },
  chatHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  chatBody: { flex: 1, padding: 16, justifyContent: "flex-end" },
  composerBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: 1,
  },
  reviewCard: {
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  page: { flex: 1, paddingHorizontal: 16, gap: 16 },
  pageHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
  quickCatRow: { flexDirection: "row", gap: 12 },
});
