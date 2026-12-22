import {
  getBreakpoint,
  gridColumnsFor,
  contentMaxWidthFor,
  pagePaddingFor,
  resolveResponsive,
  cardWidth,
  centeredContent,
} from "../responsive";

describe("lib/responsive", () => {
  it("maps widths to breakpoints", () => {
    expect(getBreakpoint(360)).toBe("xs");
    expect(getBreakpoint(480)).toBe("sm");
    expect(getBreakpoint(768)).toBe("md");
    expect(getBreakpoint(1024)).toBe("lg");
    expect(getBreakpoint(1440)).toBe("xl");
    expect(getBreakpoint(2000)).toBe("xl");
  });

  it("grows grid columns with width", () => {
    expect(gridColumnsFor(360)).toBe(2);
    expect(gridColumnsFor(500)).toBe(3);
    expect(gridColumnsFor(800)).toBe(4);
    expect(gridColumnsFor(1100)).toBe(5);
    expect(gridColumnsFor(1500)).toBe(6);
  });

  it("caps content width only on tablet/desktop", () => {
    expect(contentMaxWidthFor(360)).toBe(Infinity);
    expect(contentMaxWidthFor(768)).toBe(720);
    expect(contentMaxWidthFor(1200)).toBe(960);
    expect(contentMaxWidthFor(1600)).toBe(1200);
  });

  it("increases page padding with width", () => {
    expect(pagePaddingFor(360)).toBeLessThan(pagePaddingFor(1200));
  });

  it("resolveResponsive exposes flags + helpers", () => {
    const phone = resolveResponsive(390, 844);
    expect(phone.isPhone).toBe(true);
    expect(phone.isTablet).toBe(false);
    expect(phone.isDesktop).toBe(false);
    expect(phone.gridColumns).toBe(2);
    expect(phone.contentMaxWidth).toBe(Infinity);

    const tablet = resolveResponsive(820, 1180);
    expect(tablet.isTablet).toBe(true);
    expect(tablet.gridColumns).toBe(4);

    const desktop = resolveResponsive(1280, 800);
    expect(desktop.isDesktop).toBe(true);
    expect(desktop.isWide).toBe(false);
    expect(desktop.contentMaxWidth).toBe(960);
  });

  it("space/scale clamp to a sane band", () => {
    const tiny = resolveResponsive(200, 400);
    const huge = resolveResponsive(3000, 2000);
    // never shrinks below 0.9x or grows past 1.25x of the requested value
    expect(tiny.space(10)).toBeGreaterThanOrEqual(9);
    expect(huge.space(10)).toBeLessThanOrEqual(13);
    expect(tiny.scale(100)).toBeGreaterThanOrEqual(90);
    expect(huge.scale(100)).toBeLessThanOrEqual(125);
  });

  it("cardWidth divides the usable row across columns", () => {
    const w = cardWidth(400, { columns: 2, padding: 16, gap: 12 });
    // (400 - 32 - 12) / 2 = 178
    expect(w).toBeCloseTo(178, 5);
    // never negative
    expect(cardWidth(100, { columns: 6, padding: 40, gap: 20 })).toBe(0);
  });

  it("centeredContent always self-centers and fills", () => {
    const c = centeredContent(1200);
    expect(c.width).toBe("100%");
    expect(c.alignSelf).toBe("center");
    expect(c.maxWidth).toBe(960);
  });

  it("centeredContent omits maxWidth on phones (no Infinity in style)", () => {
    // contentMaxWidthFor is Infinity on phones, but a style value of Infinity
    // crashes react-native-web; the spread key must be absent, not Infinity.
    const c = centeredContent(360);
    expect(Number.isFinite(c.maxWidth as number)).toBe(false);
    expect(c.maxWidth).toBeUndefined();
    expect(c.width).toBe("100%");
  });
});
