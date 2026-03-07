import { Platform } from "react-native";
import * as LegacyFileSystem from "expo-file-system/legacy";
import * as ImageManipulator from "expo-image-manipulator";
import { PDFDocument } from "pdf-lib";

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

export async function optimizeImageForUpload(options: OptimizeImageOptions): Promise<OptimizedUpload> {
  const sourceUri = options.uri.trim();
  const originalSize = normalizePositiveSize(options.originalSize) || await getFileSizeBytes(sourceUri);
  const fallbackBase = `image-${Date.now()}`;
  const name = `${sanitizeBaseName(options.name || "", fallbackBase)}.jpg`;
  const actions: ImageManipulator.Action[] = [];
  const targetCompress = Math.max(0.35, Math.min(0.95, options.compress ?? 0.7));

  if (options.maxWidth || options.maxHeight) {
    actions.push({
      resize: {
        ...(options.maxWidth ? { width: options.maxWidth } : {}),
        ...(options.maxHeight ? { height: options.maxHeight } : {}),
      },
    });
  }

  const primary = await ImageManipulator.manipulateAsync(
    sourceUri,
    actions,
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
        actions,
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

  if (originalSize > 0 && bestSize > originalSize) {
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

  try {
    const originalBase64 = await LegacyFileSystem.readAsStringAsync(options.uri, {
      encoding: LegacyFileSystem.EncodingType.Base64,
    });
    const document = await PDFDocument.load(originalBase64, { ignoreEncryption: false });
    const optimizedBase64 = await document.saveAsBase64({
      dataUri: false,
      useObjectStreams: true,
      addDefaultPage: false,
      updateFieldAppearances: false,
    });

    const optimizedUri = `${LegacyFileSystem.cacheDirectory}mk-upload-${Date.now()}-${Math.random().toString(36).slice(2)}.pdf`;
    await LegacyFileSystem.writeAsStringAsync(optimizedUri, optimizedBase64, {
      encoding: LegacyFileSystem.EncodingType.Base64,
    });

    const optimizedSize = await getFileSizeBytes(optimizedUri);
    if (optimizedSize > 0) {
      const useOptimized = originalSize <= 0 || optimizedSize <= originalSize;
      return {
        uri: useOptimized ? optimizedUri : options.uri,
        originalSize: originalSize || optimizedSize,
        compressedSize: useOptimized ? optimizedSize : originalSize || optimizedSize,
        name,
      };
    }
    if (options.strict) {
      throw new Error("Unable to generate optimized PDF.");
    }
  } catch (error) {
    if (options.strict) {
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
