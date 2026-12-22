// ════════════════════════════════════════════════════════════════════════
//  MERO KITAB — Central responsive system
// ════════════════════════════════════════════════════════════════════════
//  One source of truth for breakpoints, spacing, grid columns and content
//  max-width so every screen adapts to small phones, tablets and desktop/web
//  the same way. Screens should use the `useResponsive()` hook (or the pure
//  `resolve*` helpers, which are unit-testable) instead of hard-coded widths.
//
//  Uses react-native's `useWindowDimensions`, which re-renders on rotation /
//  window resize and is mocked by jest-expo in tests.

import { useWindowDimensions } from "react-native";

export type Breakpoint = "xs" | "sm" | "md" | "lg" | "xl";

// Width thresholds in dp.
//   xs  : small phone (< 480)
//   sm  : large phone / phablet (480 – 767)
//   md  : tablet portrait (768 – 1023)
//   lg  : tablet landscape / desktop (1024 – 1439)
//   xl  : wide desktop (>= 1440)
export const BREAKPOINTS = {
  xs: 0,
  sm: 480,
  md: 768,
  lg: 1024,
  xl: 1440,
} as const;

/** Map a width (dp) to its breakpoint name. */
export function getBreakpoint(width: number): Breakpoint {
  if (width >= BREAKPOINTS.xl) return "xl";
  if (width >= BREAKPOINTS.lg) return "lg";
  if (width >= BREAKPOINTS.md) return "md";
  if (width >= BREAKPOINTS.sm) return "sm";
  return "xs";
}

/** Book-grid column count per breakpoint (kept compatible with the old
 *  browse.tsx 2/3/4/5 behaviour, extended to 6 on wide desktop). */
export function gridColumnsFor(width: number): number {
  switch (getBreakpoint(width)) {
    case "xs":
      return 2;
    case "sm":
      return 3;
    case "md":
      return 4;
    case "lg":
      return 5;
    case "xl":
      return 6;
  }
}

/** Max width of a centred content column so forms / detail text do not
 *  stretch edge-to-edge on tablets and desktop. `Infinity` = fill. */
export function contentMaxWidthFor(width: number): number {
  switch (getBreakpoint(width)) {
    case "xs":
    case "sm":
      return Infinity;
    case "md":
      return 720;
    case "lg":
      return 960;
    case "xl":
      return 1200;
  }
}

/** Horizontal page padding that grows with the viewport. */
export function pagePaddingFor(width: number): number {
  switch (getBreakpoint(width)) {
    case "xs":
      return 14;
    case "sm":
      return 16;
    case "md":
      return 24;
    case "lg":
      return 32;
    case "xl":
      return 40;
  }
}

export interface Responsive {
  width: number;
  height: number;
  breakpoint: Breakpoint;
  isPhone: boolean; // xs | sm
  isTablet: boolean; // md
  isDesktop: boolean; // lg | xl
  isWide: boolean; // xl
  /** Book-grid column count for the current width. */
  gridColumns: number;
  /** Centred content max-width (Infinity = full width). */
  contentMaxWidth: number;
  /** Horizontal page padding. */
  pagePadding: number;
  /** Multiply a design spacing step by this to get a viewport-appropriate gap. */
  space: (step: number) => number;
  /** Scale a fixed dp value (designed for a 375dp baseline) to the viewport,
   *  clamped so it never shrinks below 0.9x or grows past 1.25x. */
  scale: (value: number) => number;
}

const BASELINE = 375;

/** Resolve a full responsive descriptor from a width/height pair. Pure +
 *  testable; `useResponsive` is the hook wrapper around it. */
export function resolveResponsive(width: number, height: number): Responsive {
  const breakpoint = getBreakpoint(width);
  const isPhone = breakpoint === "xs" || breakpoint === "sm";
  const isTablet = breakpoint === "md";
  const isDesktop = breakpoint === "lg" || breakpoint === "xl";
  const isWide = breakpoint === "xl";
  const factor = Math.min(Math.max(width / BASELINE, 0.9), 1.25);
  return {
    width,
    height,
    breakpoint,
    isPhone,
    isTablet,
    isDesktop,
    isWide,
    gridColumns: gridColumnsFor(width),
    contentMaxWidth: contentMaxWidthFor(width),
    pagePadding: pagePaddingFor(width),
    space: (step: number) => Math.round(step * factor),
    scale: (value: number) => Math.round(value * factor),
  };
}

/** The hook every screen should use. */
export function useResponsive(): Responsive {
  const { width, height } = useWindowDimensions();
  return resolveResponsive(width, height);
}

/**
 * Style for a centred, width-capped content container. Spread into the outer
 * ScrollView/View of a screen so it fills on phones but stays readable and
 * centred on tablet/desktop.
 *
 * `contentMaxWidthFor` returns `Infinity` for phones ("no cap"), but `Infinity`
 * is an invalid CSS value and crashes react-native-web's ScrollView style
 * handling. For a style object we want the key simply absent, so a non-finite
 * cap is mapped to `undefined` (spreading `{ maxWidth: undefined }` leaves it
 * unset) while the pure `contentMaxWidth` field keeps `Infinity` for logic.
 */
export function centeredContent(width: number): {
  maxWidth?: number;
  width: "100%";
  alignSelf: "center";
} {
  const cap = contentMaxWidthFor(width);
  return {
    maxWidth: Number.isFinite(cap) ? cap : undefined,
    width: "100%",
    alignSelf: "center",
  };
}

/**
 * Compute an equal-width card size for a multi-column grid, given the viewport
 * width, horizontal page padding and inter-card gap.
 */
export function cardWidth(
  width: number,
  opts: { columns?: number; padding?: number; gap?: number } = {}
): number {
  const columns = opts.columns ?? gridColumnsFor(width);
  const padding = opts.padding ?? pagePaddingFor(width);
  const gap = opts.gap ?? 12;
  const usable = width - padding * 2 - gap * (columns - 1);
  return Math.max(0, usable / columns);
}
