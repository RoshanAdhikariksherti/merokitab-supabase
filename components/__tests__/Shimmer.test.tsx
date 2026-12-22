import React from "react";
import { Animated } from "react-native";
import { render } from "@testing-library/react-native";
import { Shimmer, ShimmerBookGrid, ShimmerPage, ShimmerRail, ShimmerRows } from "@/components/Shimmer";

jest.mock("expo-linear-gradient", () => ({
  LinearGradient: ({ children }: { children?: React.ReactNode }) => children ?? null,
}));

describe("shimmer skeletons", () => {
  it("renders a placeholder block", () => {
    const screen = render(<Shimmer width={120} height={20} />);
    expect(screen.toJSON()).toBeTruthy();
  });

  it("renders list, rail and grid skeletons without crashing", () => {
    const screen = render(
      <>
        <ShimmerRows count={3} />
        <ShimmerRail items={2} />
        <ShimmerBookGrid columns={2} rows={2} />
      </>,
    );
    expect(screen.toJSON()).toBeTruthy();
  });

  it("renders a full-page skeleton", () => {
    const screen = render(<ShimmerPage rows={2} />);
    expect(screen.toJSON()).toBeTruthy();
  });

  it("shares a single animation loop across many placeholders", () => {
    // Release any driver left from prior cases so the count below reflects only this render.
    const probe = render(<Shimmer height={10} />);
    probe.unmount();

    const loopSpy = jest.spyOn(Animated, "loop");
    loopSpy.mockClear();

    // 3x3 grid = 9 cards x 4 shimmer blocks = 36 placeholders, but they must reuse ONE loop.
    const { unmount } = render(<ShimmerBookGrid columns={3} rows={3} />);
    expect(loopSpy).toHaveBeenCalledTimes(1);

    unmount();
    loopSpy.mockRestore();
  });
});
