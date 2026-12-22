/**
 * Cover authenticity.
 *
 * A marketplace loses trust when sellers list a stock photo of the book instead of the copy they
 * actually own. There is no reliable client-side way to prove "this is my photo", so the app uses
 * the strongest signals it can get for free and refuses the obvious web/screenshot cases:
 *
 *   - an in-app camera capture is authentic by construction,
 *   - EXIF camera make/model/timestamp only exists for a real photograph,
 *   - phone screenshot resolutions, 1:1 catalogue crops, PNG saves and heavily re-compressed files
 *     are the fingerprints of a downloaded image.
 *
 * The rule accepts a real photo that lost its EXIF (for example a forwarded picture) and rejects
 * the patterns that are almost never a personal photo.
 */
export type CoverSource = "camera" | "library";

export type CoverAssetInfo = {
  source: CoverSource;
  fileName?: string;
  mimeType?: string;
  width?: number;
  height?: number;
  fileSize?: number;
  /** EXIF block returned by expo-image-picker when exif: true. */
  exif?: Record<string, unknown> | null;
};

export type CoverVerdict = {
  accepted: boolean;
  /** 0..1, higher means more likely a genuine photo taken by this user. */
  authenticity: number;
  reasons: string[];
  message?: string;
};

const SCREEN_SIZES: number[][] = [
  [720, 1600], [1080, 1920], [1080, 2160], [1080, 2340], [1080, 2400],
  [1170, 2532], [1179, 2556], [1284, 2778], [1290, 2796], [1440, 2560],
  [1440, 3040], [1440, 3120], [750, 1334], [828, 1792], [1125, 2436],
];

const WEB_FILENAME_PATTERNS = [
  "screenshot", "screen-shot", "screen_shot", "screen shot",
  "download", "wallpaper", "pinterest", "goodreads", "amazon-",
  "google", "bing", "stock", "shutterstock", "pngtree", "freepik",
];

function readString(exif: Record<string, unknown> | null | undefined, keys: string[]): string {
  if (!exif) return "";
  for (const key of keys) {
    const value = exif[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function isScreenResolution(width: number, height: number): boolean {
  const short = Math.min(width, height);
  const long = Math.max(width, height);
  return SCREEN_SIZES.some((size) => (short === size[0] && long === size[1]) || (short === size[1] && long === size[0]));
}

export function assessCoverAuthenticity(info: CoverAssetInfo): CoverVerdict {
  const reasons: string[] = [];
  const width = Number(info.width) || 0;
  const height = Number(info.height) || 0;
  const fileSize = Number(info.fileSize) || 0;
  const fileName = String(info.fileName || "").toLowerCase();
  const mime = String(info.mimeType || "").toLowerCase();

  let score = info.source === "camera" ? 0.62 : 0.36;
  reasons.push(info.source === "camera" ? "camera_capture" : "library_pick");

  const make = readString(info.exif, ["Make", "make"]);
  const model = readString(info.exif, ["Model", "model"]);
  const shot = readString(info.exif, ["DateTimeOriginal", "DateTimeDigitized", "DateTime", "creationTime"]);
  if (make || model) {
    score += 0.3;
    reasons.push("exif_camera_make_model");
  }
  if (shot) {
    score += 0.08;
    reasons.push("exif_capture_time");
  }

  if (width > 0 && height > 0) {
    if (isScreenResolution(width, height)) {
      score -= 0.42;
      reasons.push("screenshot_resolution");
    }
    if (width < 300 || height < 300) {
      score -= 0.3;
      reasons.push("too_small");
    }
    const ratio = height / width;
    if (mime === "image/jpeg" && Math.abs(ratio - 1) > 0.05) {
      // A natural, non-square JPEG is what a phone camera produces — even when EXIF was stripped
      // by a messaging app before it reached the gallery.
      score += 0.06;
      reasons.push("natural_photo_aspect");
    }
    if (Math.abs(ratio - 1) <= 0.02 && Math.min(width, height) >= 800) {
      // Near-perfect squares at catalogue sizes are almost always cropped product shots.
      score -= 0.24;
      reasons.push("square_catalogue_crop");
    }
  }

  if (mime === "image/png" && !make && !model) {
    score -= 0.16;
    reasons.push("png_without_camera_exif");
  }

  if (WEB_FILENAME_PATTERNS.some((pattern) => fileName.includes(pattern))) {
    score -= 0.3;
    reasons.push("web_like_filename");
  }

  if (width > 0 && height > 0 && fileSize > 0) {
    const bytesPerPixel = fileSize / (width * height);
    if (bytesPerPixel < 0.06) {
      score -= 0.18;
      reasons.push("heavily_recompressed");
    } else if (bytesPerPixel > 0.25) {
      score += 0.05;
      reasons.push("rich_detail");
    }
  }

  const authenticity = Math.max(0, Math.min(1, Number(score.toFixed(2))));
  const hardReject =
    reasons.includes("screenshot_resolution") ||
    reasons.includes("too_small") ||
    reasons.includes("web_like_filename") ||
    (reasons.includes("png_without_camera_exif") && reasons.includes("square_catalogue_crop"));

  if (hardReject) {
    return {
      accepted: false,
      authenticity,
      reasons,
      message:
        "This looks like a downloaded or screenshot image. Please photograph the physical book yourself — buyers trust listings with real photos.",
    };
  }

  if (authenticity < 0.4) {
    return {
      accepted: false,
      authenticity,
      reasons,
      message:
        "This photo could not be verified as your own. Take a fresh photo of the book cover with your camera.",
    };
  }

  return {
    accepted: true,
    authenticity,
    reasons,
    message:
      info.source === "library" && !make && !model
        ? "Using an existing photo. Make sure it shows your own copy of the book."
        : undefined,
  };
}