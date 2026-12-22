import { Platform } from "react-native";
import * as LegacyFileSystem from "expo-file-system/legacy";
import * as ImageManipulator from "expo-image-manipulator";

type OptimizeImageOptions = {
  uri: string;
  originalSize?: number;
  maxWidth?: number;
  maxHeight?: number;
  compress?: number;
  name?: string;
};

type OptimizePdfOptions = {
  uri: string;
  name?: string;
  strict?: boolean;
};

export type OptimizedUpload = {
  uri: string;
  originalSize: number;
  compressedSize: number;
  name: string;
};

function sanitizeBaseName(name: string, fallback: string) {
  const trimmed = name.trim();
  const withoutExtension = trimmed.replace(/\.[a-z0-9]+$/i, "");
  const normalized = withoutExtension.replace(/[^a-z0-9_-]+/gi, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  return normalized || fallback;
}

function normalizePositiveSize(value?: number) {
  if (!Number.isFinite(value)) return 0;
  const numeric = Number(value);
  return numeric > 0 ? Math.floor(numeric) : 0;
}

export async function getFileSizeBytes(uri: string) {
  const cleanUri = uri.trim();
  if (!cleanUri) return 0;

  try {
    const info = await LegacyFileSystem.getInfoAsync(cleanUri);
    if (!info.exists) return 0;
    const size = (info as { size?: number }).size;
    const normalized = normalizePositiveSize(size);
    if (normalized > 0) return normalized;
  } catch {
  }

  try {
    const response = await fetch(cleanUri);
    if (!response.ok) return 0;
    const blob = await response.blob();
    return normalizePositiveSize(blob.size);
  } catch {
    return 0;
  }
}

export const MAX_IMAGE_SIZE_BYTES = 3 * 1024 * 1024; // 3MB maximum picture size constraint

export async function optimizeImageForUpload(options: OptimizeImageOptions): Promise<OptimizedUpload> {
  const sourceUri = options.uri.trim();
  const originalSize = normalizePositiveSize(options.originalSize) || await getFileSizeBytes(sourceUri);
  const fallbackBase = `image-${Date.now()}`;
  const name = `${sanitizeBaseName(options.name || "", fallbackBase)}.jpg`;
  
  let targetCompress = Math.max(0.35, Math.min(0.95, options.compress ?? 0.7));
  let currentMaxWidth = options.maxWidth;
  let currentMaxHeight = options.maxHeight;

  const buildActions = (w?: number, h?: number): ImageManipulator.Action[] => {
    if (w || h) {
      return [{
        resize: {
          ...(w ? { width: w } : {}),
          ...(h ? { height: h } : {}),
        },
      }];
    }
    return [];
  };

  // Primary pass
  let primary = await ImageManipulator.manipulateAsync(
    sourceUri,
    buildActions(currentMaxWidth, currentMaxHeight),
    {
      compress: targetCompress,
      format: ImageManipulator.SaveFormat.JPEG,
    },
  );

  let bestUri = primary.uri || sourceUri;
  let bestSize = await getFileSizeBytes(bestUri);

  // If first pass did not reduce size, try one stronger pass before fallback.
  if (originalSize > 0 && (bestSize <= 0 || bestSize >= originalSize)) {
    const strongerCompress = Math.max(0.35, targetCompress - 0.15);
    if (strongerCompress < targetCompress) {
      const stronger = await ImageManipulator.manipulateAsync(
        sourceUri,
        buildActions(currentMaxWidth, currentMaxHeight),
        {
          compress: strongerCompress,
          format: ImageManipulator.SaveFormat.JPEG,
        },
      );
      const strongerUri = stronger.uri || sourceUri;
      const strongerSize = await getFileSizeBytes(strongerUri);
      if (strongerSize > 0 && (bestSize <= 0 || strongerSize < bestSize)) {
        bestUri = strongerUri;
        bestSize = strongerSize;
      }
    }
  }

  // Enforce MAXIMUM 3MB SIZE:
  // If bestSize is still larger than 3MB, iteratively reduce dimensions and compression
  if (bestSize > MAX_IMAGE_SIZE_BYTES) {
    const reductionSteps = [
      { maxWidth: 1200, maxHeight: 1200, compress: 0.65 },
      { maxWidth: 960, maxHeight: 960, compress: 0.55 },
      { maxWidth: 800, maxHeight: 800, compress: 0.45 },
      { maxWidth: 640, maxHeight: 640, compress: 0.38 },
    ];

    for (const step of reductionSteps) {
      if (bestSize <= MAX_IMAGE_SIZE_BYTES) break;

      try {
        const reduced = await ImageManipulator.manipulateAsync(
          sourceUri,
          buildActions(step.maxWidth, step.maxHeight),
          {
            compress: step.compress,
            format: ImageManipulator.SaveFormat.JPEG,
          },
        );
        const reducedSize = await getFileSizeBytes(reduced.uri);
        if (reducedSize > 0 && reducedSize < bestSize) {
          bestUri = reduced.uri;
          bestSize = reducedSize;
        }
      } catch {
        // continue to next step if an error occurs
      }
    }
  }

  // Safety fallback: only revert to original if original was ALREADY under 3MB and smaller
  if (originalSize > 0 && bestSize > originalSize && originalSize <= MAX_IMAGE_SIZE_BYTES) {
    bestUri = sourceUri;
    bestSize = originalSize;
  }

  const finalOriginalSize = originalSize > 0 ? originalSize : bestSize;
  const finalCompressedSize = bestSize > 0 ? bestSize : finalOriginalSize;

  return {
    uri: bestUri || sourceUri,
    originalSize: finalOriginalSize,
    compressedSize: finalCompressedSize,
    name,
  };
}

/**
 * Builds the 20% preview PDF that accompanies a paid softcopy upload.
 * Returns null on web, for encrypted/corrupt files, or when the cache is unavailable.
 */
export async function createPdfPreview(uri: string): Promise<import("./pdf-preview").PreviewResult | null> {
  if (Platform.OS === "web" || !LegacyFileSystem.cacheDirectory) return null;
  const { buildPreviewPdf } = await import("./pdf-preview");
  return buildPreviewPdf(uri, {
    readBase64: (source) =>
      LegacyFileSystem.readAsStringAsync(source, {
        encoding: LegacyFileSystem.EncodingType.Base64,
      }),
    writeBase64: async (base64) => {
      const output = `${LegacyFileSystem.cacheDirectory}mk-preview-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2)}.pdf`;
      await LegacyFileSystem.writeAsStringAsync(output, base64, {
        encoding: LegacyFileSystem.EncodingType.Base64,
      });
      return output;
    },
  });
}

const MAX_PDF_UPLOAD_BYTES = 5 * 1024 * 1024;
const PDF_HARD_LIMIT_BYTES = 60 * 1024 * 1024;

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Uint8Array -> base64 without relying on btoa/Buffer in React Native. */
export function bytesToBase64(bytes: Uint8Array): string {
  let output = "";
  const length = bytes.length;
  for (let index = 0; index < length; index += 3) {
    const byte1 = bytes[index];
    const byte2 = index + 1 < length ? bytes[index + 1] : 0;
    const byte3 = index + 2 < length ? bytes[index + 2] : 0;
    output += BASE64_ALPHABET[byte1 >> 2];
    output += BASE64_ALPHABET[((byte1 & 3) << 4) | (byte2 >> 4)];
    output += index + 1 < length ? BASE64_ALPHABET[((byte2 & 15) << 2) | (byte3 >> 6)] : "=";
    output += index + 2 < length ? BASE64_ALPHABET[byte3 & 63] : "=";
  }
  return output;
}

export function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/[^A-Za-z0-9+/=]/g, "");
  const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  const length = Math.floor((clean.length * 3) / 4) - padding;
  const bytes = new Uint8Array(Math.max(0, length));
  let byteIndex = 0;
  for (let index = 0; index < clean.length; index += 4) {
    const chunk1 = BASE64_ALPHABET.indexOf(clean[index]);
    const chunk2 = BASE64_ALPHABET.indexOf(clean[index + 1]);
    const chunk3 = BASE64_ALPHABET.indexOf(clean[index + 2]);
    const chunk4 = BASE64_ALPHABET.indexOf(clean[index + 3]);
    if (byteIndex < length) bytes[byteIndex++] = (chunk1 << 2) | (chunk2 >> 4);
    if (byteIndex < length) bytes[byteIndex++] = ((chunk2 & 15) << 4) | (chunk3 >> 2);
    if (byteIndex < length) bytes[byteIndex++] = ((chunk3 & 3) << 6) | (chunk4 & 63);
  }
  return bytes;
}

/**
 * Shrinks a PDF before it reaches Cloudinary.
 *
 * The old implementation only re-serialised the file, which barely helps because the size is in
 * the embedded JPEG scans. This version re-encodes every JPEG image XObject at a smaller pixel
 * size and lower quality (expo-image-manipulator), strips metadata/thumbnails, and retries once
 * with stronger settings when the first pass is still above the upload budget.
 */
async function compressPdfBytes(
  base64: string,
  options: { maxDimension: number; quality: number },
): Promise<{ base64: string; images: number; recompressed: number } | null> {
  const { compressPdf } = await import("./pdf-compress");
  const result = await compressPdf(base64, async (jpegBytes) => {
    if (!LegacyFileSystem.cacheDirectory) return null;
    const inputUri = `${LegacyFileSystem.cacheDirectory}mk-pdfimg-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2)}.jpg`;
    const outputUri = inputUri.replace(".jpg", "-out.jpg");
    try {
      await LegacyFileSystem.writeAsStringAsync(inputUri, bytesToBase64(jpegBytes), {
        encoding: LegacyFileSystem.EncodingType.Base64,
      });
      const compressed = await ImageManipulator.manipulateAsync(
        inputUri,
        [{ resize: { width: options.maxDimension } }],
        { compress: options.quality, format: ImageManipulator.SaveFormat.JPEG },
      );
      const outputBase64 = await LegacyFileSystem.readAsStringAsync(compressed.uri || outputUri, {
        encoding: LegacyFileSystem.EncodingType.Base64,
      });
      const bytes = base64ToBytes(outputBase64);
      if (!bytes.length) return null;
      return { bytes, width: compressed.width || 0, height: compressed.height || 0 };
    } catch {
      return null;
    } finally {
      void LegacyFileSystem.deleteAsync(inputUri, { idempotent: true }).catch(() => {});
      void LegacyFileSystem.deleteAsync(outputUri, { idempotent: true }).catch(() => {});
    }
  });

  if (!result.ok) return null;
  return {
    base64: result.base64,
    images: result.totalImages,
    recompressed: result.recompressedImages,
  };
}

export async function optimizePdfForUpload(options: OptimizePdfOptions): Promise<OptimizedUpload> {
  const fallbackBase = `document-${Date.now()}`;
  const name = `${sanitizeBaseName(options.name || "", fallbackBase)}.pdf`;
  const originalSize = await getFileSizeBytes(options.uri);

  if (Platform.OS === "web" || !LegacyFileSystem.cacheDirectory) {
    if (options.strict) {
      throw new Error("PDF optimization is unavailable on this platform.");
    }
    return {
      uri: options.uri,
      originalSize,
      compressedSize: originalSize,
      name,
    };
  }

  if (originalSize > PDF_HARD_LIMIT_BYTES) {
    throw new Error(
      `This PDF is ${Math.round(originalSize / (1024 * 1024))}MB. The limit is ${Math.round(
        PDF_HARD_LIMIT_BYTES / (1024 * 1024),
      )}MB — split the book into parts or export it at a lower quality.`,
    );
  }

  try {
    const originalBase64 = await LegacyFileSystem.readAsStringAsync(options.uri, {
      encoding: LegacyFileSystem.EncodingType.Base64,
    });

    // Pass 1 keeps text sharp and halves typical scanner output.
    let best = await compressPdfBytes(originalBase64, { maxDimension: 1600, quality: 0.6 });
    const firstPassSize = best ? Math.ceil((best.base64.length * 3) / 4) : originalSize;

    // Pass 2 only when pass 1 is still above the upload budget: stronger, smaller images.
    if (firstPassSize > MAX_PDF_UPLOAD_BYTES) {
      const stronger = await compressPdfBytes(originalBase64, { maxDimension: 1200, quality: 0.45 });
      const strongerSize = stronger ? Math.ceil((stronger.base64.length * 3) / 4) : Number.MAX_SAFE_INTEGER;
      if (stronger && (!best || strongerSize < firstPassSize)) best = stronger;
    }

    if (!best) {
      if (options.strict) throw new Error("This PDF could not be read. Try exporting it again.");
      return { uri: options.uri, originalSize, compressedSize: originalSize, name };
    }

    const optimizedUri = `${LegacyFileSystem.cacheDirectory}mk-upload-${Date.now()}-${Math.random().toString(36).slice(2)}.pdf`;
    await LegacyFileSystem.writeAsStringAsync(optimizedUri, best.base64, {
      encoding: LegacyFileSystem.EncodingType.Base64,
    });

    const optimizedSize = await getFileSizeBytes(optimizedUri);
    if (optimizedSize <= 0) {
      if (options.strict) throw new Error("Unable to generate optimized PDF.");
      return { uri: options.uri, originalSize, compressedSize: originalSize, name };
    }

    if (optimizedSize > MAX_PDF_UPLOAD_BYTES) {
      throw new Error(
        `This PDF is still ${(optimizedSize / (1024 * 1024)).toFixed(1)}MB after compression. The limit is ${Math.round(
          MAX_PDF_UPLOAD_BYTES / (1024 * 1024),
        )}MB — remove some pages or split the book into parts.`,
      );
    }

    // Prefer the compressed file, but never hand back something larger than the original.
    const useOptimized = originalSize <= 0 || optimizedSize < originalSize;
    return {
      uri: useOptimized ? optimizedUri : options.uri,
      originalSize: originalSize || optimizedSize,
      compressedSize: useOptimized ? optimizedSize : originalSize || optimizedSize,
      name,
    };
  } catch (error) {
    if (options.strict || (error instanceof Error && /limit is|split the book|remove some pages/.test(error.message))) {
      const message = error instanceof Error ? error.message : "PDF optimization failed";
      throw new Error(message);
    }
  }

  return {
    uri: options.uri,
    originalSize,
    compressedSize: originalSize,
    name,
  };
}
