import React from "react";
import { Animated } from "react-native";
import { render } from "@testing-library/react-native";
import {
  getShimmerPalette,
  Shimmer,
  ShimmerBookCard,
  ShimmerBookDetail,
  ShimmerBookGrid,
  ShimmerCartScreen,
  ShimmerCategoriesGrid,
  ShimmerChatScreen,
  ShimmerChatThread,
  ShimmerCheckoutSkeleton,
  ShimmerHomeSections,
  ShimmerPage,
  ShimmerRail,
  ShimmerRows,
  ShimmerSellerReviews,
  ShimmerWalletScreen,
} from "@/components/Shimmer";
import { themes } from "@/constants/colors";

jest.mock("expo-linear-gradient", () => ({
  LinearGradient: ({ children }: { children?: React.ReactNode }) => children ?? null,
}));

describe("shimmer skeletons", () => {
  it("renders a placeholder block", () => {
    const screen = render(<Shimmer width={120} height={20} />);
    expect(screen.toJSON()).toBeTruthy();
  });

  it("derives distinct light and dark palettes from active themes", () => {
    const lightPalette = getShimmerPalette(themes.system);
    const darkPalette = getShimmerPalette(themes.dark);
    const premiumPalette = getShimmerPalette(themes["premium-gold"]);

    expect(lightPalette.isDark).toBe(false);
    expect(darkPalette.isDark).toBe(true);
    expect(premiumPalette.isDark).toBe(true);
    expect(lightPalette.base).not.toEqual(darkPalette.base);
  });

  it("renders list, rail, horizontal card, and grid skeletons without crashing", () => {
    const screen = render(
      <>
        <ShimmerRows count={3} showTrailing colors={themes.system} />
        <ShimmerRail items={2} colors={themes.system} />
        <ShimmerBookCard horizontal colors={themes.dark} />
        <ShimmerBookGrid columns={2} rows={2} colors={themes.system} />
      </>,
    );
    expect(screen.toJSON()).toBeTruthy();
  });

  it("renders screen-matched skeletons across light and dark themes", () => {
    const screen = render(
      <>
        <ShimmerPage rows={2} colors={themes.system} />
        <ShimmerHomeSections colors={themes.system} />
        <ShimmerCategoriesGrid count={4} colors={themes.dark} />
        <ShimmerCartScreen topInset={24} colors={themes.system} />
        <ShimmerWalletScreen topInset={24} colors={themes.dark} />
        <ShimmerBookDetail topInset={24} colors={themes.system} />
        <ShimmerChatScreen topInset={24} colors={themes.dark} />
        <ShimmerChatThread count={4} colors={themes.system} />
        <ShimmerSellerReviews count={2} colors={themes.dark} />
        <ShimmerCheckoutSkeleton colors={themes.system} />
      </>,
    );
    expect(screen.toJSON()).toBeTruthy();
  });

  it("shares a single animation loop across many placeholders", () => {
    const probe = render(<Shimmer height={10} />);
    probe.unmount();

    const loopSpy = jest.spyOn(Animated, "loop");
    loopSpy.mockClear();

    const { unmount } = render(<ShimmerBookGrid columns={3} rows={3} colors={themes.dark} />);
    expect(loopSpy).toHaveBeenCalledTimes(1);

    unmount();
    loopSpy.mockRestore();
  });
});
