import { assessCoverAuthenticity } from "@/lib/cover-authenticity";

const PHONE_PHOTO = { width: 3000, height: 4000, fileSize: 2_400_000 };

describe("cover authenticity", () => {
  it("accepts an in-app camera capture even without EXIF", () => {
    const verdict = assessCoverAuthenticity({ source: "camera", mimeType: "image/jpeg", ...PHONE_PHOTO });
    expect(verdict.accepted).toBe(true);
    expect(verdict.authenticity).toBeGreaterThanOrEqual(0.6);
  });

  it("accepts a gallery photo that carries camera EXIF", () => {
    const verdict = assessCoverAuthenticity({
      source: "library",
      mimeType: "image/jpeg",
      fileName: "IMG_2043.jpg",
      ...PHONE_PHOTO,
      exif: { Make: "samsung", Model: "SM-G991B", DateTimeOriginal: "2026:03:01 10:00:00" },
    });
    expect(verdict.accepted).toBe(true);
    expect(verdict.reasons).toContain("exif_camera_make_model");
  });

  it("rejects a phone screenshot", () => {
    const verdict = assessCoverAuthenticity({
      source: "library",
      mimeType: "image/png",
      fileName: "Screenshot_20260301-101010.png",
      width: 1080,
      height: 2400,
      fileSize: 900_000,
    });
    expect(verdict.accepted).toBe(false);
    expect(verdict.reasons).toContain("screenshot_resolution");
    expect(verdict.message).toMatch(/downloaded or screenshot/i);
  });

  it("rejects a web-named image", () => {
    const verdict = assessCoverAuthenticity({
      source: "library",
      mimeType: "image/jpeg",
      fileName: "book-cover-download.jpg",
      width: 1200,
      height: 1800,
      fileSize: 220_000,
    });
    expect(verdict.accepted).toBe(false);
    expect(verdict.reasons).toContain("web_like_filename");
  });

  it("rejects a square catalogue crop without camera metadata", () => {
    const verdict = assessCoverAuthenticity({
      source: "library",
      mimeType: "image/png",
      fileName: "cover.png",
      width: 1200,
      height: 1200,
      fileSize: 150_000,
    });
    expect(verdict.accepted).toBe(false);
    expect(verdict.reasons).toContain("square_catalogue_crop");
  });

  it("accepts a forwarded photo without EXIF but warns the user", () => {
    const verdict = assessCoverAuthenticity({
      source: "library",
      mimeType: "image/jpeg",
      fileName: "IMG-20260301-WA0002.jpg",
      width: 1600,
      height: 2133,
      fileSize: 600_000,
    });
    expect(verdict.accepted).toBe(true);
    expect(verdict.message).toMatch(/your own copy/i);
  });

  it("rejects an image that is too small to show a cover", () => {
    const verdict = assessCoverAuthenticity({
      source: "library",
      mimeType: "image/jpeg",
      fileName: "tiny.jpg",
      width: 120,
      height: 160,
      fileSize: 4_000,
    });
    expect(verdict.accepted).toBe(false);
    expect(verdict.reasons).toContain("too_small");
  });

  it("scores a rich, non-square photo above a heavily compressed one", () => {
    const rich = assessCoverAuthenticity({
      source: "library", mimeType: "image/jpeg", fileName: "IMG_1.jpg",
      width: 2000, height: 2600, fileSize: 2_000_000,
    });
    const flat = assessCoverAuthenticity({
      source: "library", mimeType: "image/jpeg", fileName: "IMG_2.jpg",
      width: 2000, height: 2600, fileSize: 80_000,
    });
    expect(rich.authenticity).toBeGreaterThan(flat.authenticity);
  });
});
