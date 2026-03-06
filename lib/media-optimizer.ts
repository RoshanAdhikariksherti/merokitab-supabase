import { Platform } from "react-native";
import * as FileSystem from "expo-file-system";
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

export async function getFileSizeBytes(uri: string) {
  try {
    const info = await FileSystem.getInfoAsync(uri);
    if (!info.exists) return 0;
    const size = (info as { size?: number }).size;
    return typeof size === "number" ? size : 0;
  } catch {
    return 0;
  }
}

export async function optimizeImageForUpload(options: OptimizeImageOptions): Promise<OptimizedUpload> {
  const originalSize = options.originalSize || await getFileSizeBytes(options.uri);
  const fallbackBase = `image-${Date.now()}`;
  const name = `${sanitizeBaseName(options.name || "", fallbackBase)}.jpg`;
  const actions: ImageManipulator.Action[] = [];

  if (options.maxWidth || options.maxHeight) {
    actions.push({
      resize: {
        ...(options.maxWidth ? { width: options.maxWidth } : {}),
        ...(options.maxHeight ? { height: options.maxHeight } : {}),
      },
    });
  }

  const optimized = await ImageManipulator.manipulateAsync(
    options.uri,
    actions,
    {
      compress: options.compress ?? 0.7,
      format: ImageManipulator.SaveFormat.JPEG,
    },
  );

  const compressedSize = await getFileSizeBytes(optimized.uri);

  return {
    uri: optimized.uri || options.uri,
    originalSize,
    compressedSize: compressedSize || originalSize,
    name,
  };
}

export async function optimizePdfForUpload(options: OptimizePdfOptions): Promise<OptimizedUpload> {
  const fallbackBase = `document-${Date.now()}`;
  const name = `${sanitizeBaseName(options.name || "", fallbackBase)}.pdf`;
  const originalSize = await getFileSizeBytes(options.uri);

  if (Platform.OS === "web" || !LegacyFileSystem.cacheDirectory) {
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
    if (optimizedSize > 0 && (originalSize === 0 || optimizedSize < originalSize)) {
      return {
        uri: optimizedUri,
        originalSize,
        compressedSize: optimizedSize,
        name,
      };
    }
  } catch {
  }

  return {
    uri: options.uri,
    originalSize,
    compressedSize: originalSize,
    name,
  };
}
