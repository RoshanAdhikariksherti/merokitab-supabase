// Book-cover detection for the sell screen.
//
// The legacy server used sharp for the pixel stats (entropy, channel stdev, edge
// density). The Deno edge runtime has no sharp, so the same score ladder runs on
// pixels decoded by jpeg-js (pure JS, no WASM fetch). When the image cannot be
// decoded the function still returns dimensions and aspect checks and flags
// stats_available=false instead of inventing a score.
import {
  authenticateUser,
  callRpc,
  errorResponse,
  jsonResponse,
  preflight,
} from "../_shared/supabase.ts";

const MAX_BYTES = 12 * 1024 * 1024;
const MAX_PIXELS = 6_000_000;

type Stats = {
  width: number;
  height: number;
  entropy?: number;
  channelStdev?: number;
  edgeDensity?: number;
  decoded: boolean;
  decodeError?: string;
};

function detectFormat(bytes: Uint8Array) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "webp";
  return "";
}

function jpegDimensions(bytes: Uint8Array) {
  let offset = 2;
  while (offset < bytes.length - 8) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1];
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) {
      return {
        height: (bytes[offset + 5] << 8) | bytes[offset + 6],
        width: (bytes[offset + 7] << 8) | bytes[offset + 8],
      };
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const length = (bytes[offset + 2] << 8) | bytes[offset + 3];
    offset += 2 + length;
  }
  return { width: 0, height: 0 };
}

function pngDimensions(bytes: Uint8Array) {
  if (bytes.length < 24) return { width: 0, height: 0 };
  return {
    width: (bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19],
    height: (bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23],
  };
}

/** Shannon entropy of a greyscale histogram, matching sharp's Stats.entropy scale. */
function greyscaleEntropy(luma: Float32Array, count: number) {
  const bins = new Uint32Array(256);
  for (let i = 0; i < count; i++) bins[Math.max(0, Math.min(255, luma[i] | 0))] += 1;
  let entropy = 0;
  for (let i = 0; i < 256; i++) {
    if (!bins[i]) continue;
    const p = bins[i] / count;
    entropy -= p * Math.log2(p);
  }
  return Number(entropy.toFixed(2));
}

function channelStdev(luma: Float32Array, count: number) {
  let sum = 0;
  for (let i = 0; i < count; i++) sum += luma[i];
  const mean = sum / Math.max(1, count);
  let variance = 0;
  for (let i = 0; i < count; i++) variance += (luma[i] - mean) ** 2;
  return Number(Math.sqrt(variance / Math.max(1, count)).toFixed(2));
}

/** Simple Sobel magnitude ratio, mirroring the legacy edge-density band. */
function edgeDensity(gray: Float32Array, width: number, height: number) {
  if (width < 3 || height < 3) return 0;
  let strong = 0;
  let total = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      const gx = gray[idx - width - 1] + 2 * gray[idx - width] + gray[idx - width + 1]
        - gray[idx + width - 1] - 2 * gray[idx + width] - gray[idx + width + 1];
      const gy = gray[idx - width - 1] + 2 * gray[idx - 1] + gray[idx + width - 1]
        - gray[idx - width + 1] - 2 * gray[idx + 1] - gray[idx + width + 1];
      total += 1;
      if (Math.hypot(gx, gy) > 90) strong += 1;
    }
  }
  return Number((strong / Math.max(1, total)).toFixed(4));
}

async function decodeJpeg(bytes: Uint8Array): Promise<Stats | null> {
  const dims = jpegDimensions(bytes);
  if (!dims.width || !dims.height) return null;
  // jpeg-js is pure JS, so the pixel buffer is the cost. A 24MP camera frame would
  // out-run the request budget for no extra signal, so header-only stats cover it.
  if (dims.width * dims.height > MAX_PIXELS) {
    return { ...dims, decoded: false, decodeError: "image_too_large_to_analyze" };
  }
  try {
    // @ts-ignore - resolved by the Edge runtime's npm loader at deploy time.
    const mod = await import("npm:jpeg-js@0.4.4");
    const decode = mod.decode || mod.default?.decode;
    if (typeof decode !== "function") {
      return { ...dims, decoded: false, decodeError: "decoder_unavailable" };
    }
    const image = decode(bytes, { toleratePrefixErrors: true }) as { width: number; height: number; data: Uint8Array };
    const width = image.width;
    const height = image.height;
    const count = width * height;
    if (!count || image.data.length < count * 3) {
      return { ...dims, decoded: false, decodeError: "decoder_returned_no_pixels" };
    }
    const stride = image.data.length >= count * 4 ? 4 : 3;
    const luma = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const o = i * stride;
      luma[i] = 0.299 * image.data[o] + 0.587 * image.data[o + 1] + 0.114 * image.data[o + 2];
    }
    return {
      width,
      height,
      entropy: greyscaleEntropy(luma, count),
      channelStdev: channelStdev(luma, count),
      edgeDensity: edgeDensity(luma, width, height),
      decoded: true,
    };
  } catch (error) {
    // Server-side only: the client still gets the header-based fallback, but the reason the
    // decoder failed is visible in `supabase functions logs` and as decodeError in the reply.
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    console.error(`jpeg decode failed: ${message}`);
    return { ...dims, decoded: false, decodeError: message.slice(0, 200) };
  }
}

function guessTitleFromFilename(name: string) {
  const base = (name || "").replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  const cleaned = base.replace(/^(temp|book|cover|img|dsc|photo)[-\s]*/i, "");
  if (!cleaned || cleaned.length < 3) return "";
  return cleaned.replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 120);
}

function scoreDetection(stats: Stats) {
  const width = stats.width || 0;
  const height = stats.height || 0;
  const aspect = width ? height / width : 0;
  let score = 0;
  const reasons: string[] = [];

  if (height >= 260 && width >= 180) {
    score += 0.2;
    reasons.push("min_dimensions_ok");
  } else {
    reasons.push("low_dimensions");
  }

  if (aspect >= 1.15 && aspect <= 1.9) {
    score += 0.24;
    reasons.push("book_like_aspect");
  } else if (aspect >= 0.9 && aspect <= 2.3) {
    score += 0.1;
    reasons.push("possible_aspect");
  } else {
    reasons.push("bad_aspect");
  }

  if (typeof stats.entropy === "number") {
    if (stats.entropy >= 3.2 && stats.entropy <= 7.8) {
      score += 0.22;
      reasons.push("entropy_ok");
    } else {
      reasons.push("entropy_out_of_range");
    }
  }

  if (typeof stats.channelStdev === "number") {
    if (stats.channelStdev >= 20 && stats.channelStdev <= 90) {
      score += 0.18;
      reasons.push("contrast_ok");
    } else {
      reasons.push("contrast_out_of_range");
    }
  }

  if (typeof stats.edgeDensity === "number") {
    if (stats.edgeDensity >= 0.03 && stats.edgeDensity <= 0.35) {
      score += 0.16;
      reasons.push("edge_density_ok");
    } else {
      reasons.push("edge_density_out_of_range");
    }
  }

  if (!stats.decoded) reasons.push("stats_unavailable");

  const confidence = Number(Math.max(0, Math.min(0.99, score)).toFixed(2));
  return {
    isBook: confidence >= 0.62 && aspect >= 1.05,
    confidence,
    reasons,
    statsAvailable: stats.decoded,
  };
}


/**
 * Optional OCR. When a Google Vision API key is configured for the function, the cover photo is
 * read and the most prominent text block is returned as a title suggestion. Everything is
 * best-effort: a missing key, a timeout or a failed call simply returns an empty string, and the
 * seller can always type the title manually.
 */
function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
}

function pickTitleLine(text: string): string {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length >= 3 && line.length <= 80)
    // Drop lines that are mostly digits/prices/URLs — they are never the title.
    .filter((line) => !/^[\d\s.,:;\-/]+$/.test(line))
    .filter((line) => !/https?:|www\.|@/.test(line))
    .map((line) => line.replace(/^[^A-Za-z0-9]+/, "").replace(/[|_~]+/g, " ").trim());

  if (lines.length === 0) return "";
  // Prefer the longest early line: covers put the title at the top, larger than the author.
  const head = lines.slice(0, 5);
  const best = head.reduce((acc, line) => (line.length > acc.length ? line : acc), "");
  return best.replace(/\s{2,}/g, " ").trim().slice(0, 120);
}

async function readCoverTitle(bytes: Uint8Array): Promise<string> {
  const key = Deno.env.get("GOOGLE_VISION_API_KEY") || Deno.env.get("VISION_API_KEY") || "";
  if (!key) return "";
  try {
    const response = await fetch(
      `https://vision.googleapis.com/v1/images:annotate?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requests: [
            {
              image: { content: bytesToBase64(bytes) },
              features: [{ type: "TEXT_DETECTION", maxResults: 1 }],
            },
          ],
        }),
        signal: AbortSignal.timeout(6000),
      },
    );
    if (!response.ok) return "";
    const payload = (await response.json()) as {
      responses?: Array<{ fullTextAnnotation?: { text?: string }; textAnnotations?: Array<{ description?: string }> }>;
    };
    const first = payload.responses?.[0];
    const text = first?.fullTextAnnotation?.text || first?.textAnnotations?.[0]?.description || "";
    return pickTitleLine(text);
  } catch {
    return "";
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return preflight();

  const auth = await authenticateUser(req);
  if (!auth) return errorResponse("Unauthorized", 401);

  // Each call decodes up to 6M pixels in-process and may bill a Google Vision request,
  // so one account must not be able to loop it.
  const allowed = await callRpc<boolean>("mk_rate_limit_allow", {
    p_bucket: `detect-book-image:${auth.userId}`,
    p_limit: 30,
    p_window_seconds: 3600,
  }).catch(() => false);
  if (allowed !== true) {
    return jsonResponse({ error: "Too many scans. Please try again in a little while." }, 429);
  }

  try {
    const form = await req.formData().catch(() => null);
    const file = form?.get("image");
    if (!(file instanceof File)) {
      return jsonResponse({ error: "No image provided" }, 400);
    }

    if (file.size > MAX_BYTES) return jsonResponse({ error: "Image is too large" }, 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    return await respondWith(bytes, file.name || "cover.jpg");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to process image";
    return jsonResponse({ error: message }, 400);
  }
});

async function respondWith(bytes: Uint8Array, name: string) {
  const format = detectFormat(bytes);
  if (!format || bytes.length < 8_000) {
    return jsonResponse({
      isBook: false,
      confidence: bytes.length < 8_000 ? 0.12 : 0,
      reasons: [format ? "too_small" : "invalid_format"],
      statsAvailable: false,
      message: "This image is too small to use as a book cover.",
      suggestedTitle: guessTitleFromFilename(name),
    });
  }

  let stats: Stats | null = null;
  if (format === "jpeg") stats = await decodeJpeg(bytes);
  if (!stats) {
    const dims = format === "png" ? pngDimensions(bytes) : jpegDimensions(bytes);
    stats = { ...dims, decoded: false };
  }

  const result = scoreDetection(stats);

  // OCR only runs for a plausible cover, and only when a key is configured.
  const filenameTitle = guessTitleFromFilename(name);
  const ocrTitle = result.isBook || result.confidence >= 0.45
    ? await readCoverTitle(bytes)
    : "";

  const body = {
    ...result,
    width: stats.width,
    height: stats.height,
    format,
    suggestedTitle: ocrTitle || filenameTitle,
    ocrTitle,
    message: result.isBook ? "" : "This image does not look like a book cover. You can still continue.",
    ...(!stats.decoded ? { statsReason: stats.decodeError || "decoder_unavailable" } : {}),
  };
  return jsonResponse(body);
}
