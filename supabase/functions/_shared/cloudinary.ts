import { requiredEnv, safeObjectSegments } from "./supabase.ts";

export type CloudinaryUploadKind = "book-cover" | "avatar" | "softcopy" | "chat-media";
export type CloudinaryResourceType = "image" | "raw";
export type CloudinaryDeliveryType = "upload" | "authenticated";

type CloudinaryConfig = {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
};

function cloudinaryConfig(): CloudinaryConfig {
  return {
    cloudName: requiredEnv("CLOUDINARY_CLOUD_NAME"),
    apiKey: requiredEnv("CLOUDINARY_API_KEY"),
    apiSecret: requiredEnv("CLOUDINARY_API_SECRET"),
  };
}

/**
 * Bucket -> top-level Cloudinary folder. Must stay in sync with folderGroupFor in lib/cloudinary.ts so
 * the upload public_id matches the read public_id. Covers/avatars = merokitab_media; chat + softcopy = merokitab_upload.
 */
function folderGroupFor(bucket: string): "merokitab_media" | "merokitab_upload" {
  return bucket === "book-covers" || bucket === "avatars" ? "merokitab_media" : "merokitab_upload";
}

function sha1Hex(value: string) {
  return crypto.subtle.digest("SHA-1", new TextEncoder().encode(value)).then((digest) =>
    Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(""),
  );
}

async function signedParams(params: Record<string, string>, apiSecret: string) {
  const source = Object.entries(params)
    .filter(([, value]) => value !== "")
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
  return sha1Hex(`${source}${apiSecret}`);
}

export function expectedMediaPath(kind: CloudinaryUploadKind, path: string, userId: string) {
  const segments = safeObjectSegments(path);
  if (!segments || !userId) return null;
  const fileName = segments[segments.length - 1] || "";
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(fileName)) return null;

  const isImage = /\.(jpe?g|png|webp|gif)$/i.test(fileName);
  const isPdf = /\.pdf$/i.test(fileName);
  if (kind === "book-cover" && segments.length === 3 && segments[0] === "books" && segments[1] === userId && isImage) {
    return { bucket: "book-covers", resourceType: "image" as const, deliveryType: "upload" as const };
  }
  if (kind === "avatar" && segments.length === 3 && segments[0] === "avatars" && segments[1] === userId && isImage) {
    return { bucket: "avatars", resourceType: "image" as const, deliveryType: "upload" as const };
  }
  if (
    kind === "softcopy" && segments.length === 4 && segments[0] === "softcopies" &&
    segments[1] === userId && ["pending", "preview"].includes(segments[2]) && isPdf
  ) {
    return { bucket: "softcopies", resourceType: "raw" as const, deliveryType: "authenticated" as const };
  }
  if (
    kind === "chat-media" && segments.length === 4 && segments[0] === "chats" &&
    segments[2] === userId && isImage
  ) {
    return { bucket: "chat-media", resourceType: "image" as const, deliveryType: "authenticated" as const };
  }
  return null;
}

/** True only when every Cloudinary credential is present; when false the media functions fail loudly. */
export function isCloudinaryConfigured(): boolean {
  try {
    cloudinaryConfig();
    return true;
  } catch {
    return false;
  }
}

export async function createCloudinaryUploadSignature(kind: CloudinaryUploadKind, path: string, userId: string) {
  const target = expectedMediaPath(kind, path, userId);
  if (!target) throw new Error("Upload path is invalid");

  const config = cloudinaryConfig();
  const segments = safeObjectSegments(path);
  if (!segments) throw new Error("Upload path is invalid");
  const image = target.resourceType === "image";
  const resourcePath = image ? path.replace(/\.[^/.]+$/, "") : path;
  const publicId = `${folderGroupFor(target.bucket)}/${resourcePath}`;
  const timestamp = Math.floor(Date.now() / 1000);
  const params = {
    overwrite: "false",
    public_id: publicId,
    timestamp: String(timestamp),
    type: target.deliveryType,
  };

  return {
    cloudName: config.cloudName,
    apiKey: config.apiKey,
    timestamp,
    signature: await signedParams(params, config.apiSecret),
    publicId,
    resourceType: target.resourceType,
    deliveryType: target.deliveryType,
  };
}

export async function createPrivateDownloadUrl(
  bucket: "softcopies" | "chat-media",
  path: string,
  expiresIn: number,
  attachment = false,
  downloadName?: string,
) {
  // Media delivery is Cloudinary-only. When Cloudinary is not configured we fail loudly instead of
  // issuing a Supabase Storage signed URL (a bucket the product has retired). Callers already run
  // their entitlement RPC before reaching here, and both callers wrap this in try/catch.
  if (!isCloudinaryConfigured()) {
    throw new Error(
      "Cloudinary is not configured on the server. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET and redeploy this function.",
    );
  }
  const segments = safeObjectSegments(path);
  if (!segments) throw new Error("Invalid media path");
  const fileName = segments[segments.length - 1] || "";
  const extension = fileName.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() || "";
  if (!extension) throw new Error("Invalid media format");

  const resourceType = bucket === "softcopies" ? "raw" : "image";
  const publicPath = resourceType === "image" ? path.replace(/\.[^/.]+$/, "") : path;
  const publicId = `${folderGroupFor(bucket)}/${publicPath}`;
  const config = cloudinaryConfig();
  const timestamp = Math.floor(Date.now() / 1000);
  const params: Record<string, string> = {
    expires_at: String(timestamp + Math.max(60, Math.min(3600, Math.floor(expiresIn)))),
    format: extension,
    public_id: publicId,
    timestamp: String(timestamp),
    type: "authenticated",
  };
  if (attachment) params.attachment = "true";

  const signature = await signedParams(params, config.apiSecret);
  const query = new URLSearchParams({ ...params, signature, api_key: config.apiKey });
  return `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/${resourceType}/download?${query.toString()}`;
}

/**
 * The Cloudinary public_id + resource type for a media reference. Mirrors
 * createCloudinaryUploadSignature so a delete targets the exact asset the upload created.
 * Returns null when the path is not a valid, owned media reference.
 */
export function cloudinaryAssetRef(kind: CloudinaryUploadKind, path: string, userId: string) {
  const target = expectedMediaPath(kind, path, userId);
  if (!target) return null;
  const segments = safeObjectSegments(path);
  if (!segments) return null;
  const image = target.resourceType === "image";
  const resourcePath = image ? path.replace(/\.[^/.]+$/, "") : path;
  return {
    publicId: `${folderGroupFor(target.bucket)}/${resourcePath}`,
    resourceType: target.resourceType,
  };
}

/**
 * Permanently removes a Cloudinary asset. Used only by the cloudinary-delete edge function,
 * which authenticates the caller and verifies the path is theirs before reaching here.
 * Cloudinary's destroy signature is sha1(public_id + timestamp + api_secret).
 */
export async function destroyCloudinaryAsset(publicId: string, resourceType: CloudinaryResourceType) {
  const config = cloudinaryConfig();
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = await sha1Hex(`${publicId}${timestamp}${config.apiSecret}`);

  const form = new FormData();
  form.append("api_key", config.apiKey);
  form.append("public_id", publicId);
  form.append("timestamp", String(timestamp));
  form.append("signature", signature);

  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/${resourceType}/destroy`,
    { method: "POST", body: form },
  );
  const json = (await res.json().catch(() => ({}))) as { result?: string };
  if (!res.ok) throw new Error(`Cloudinary delete failed (${res.status})`);
  // Cloudinary returns "ok" when removed and "not_found" when already gone; both are success.
  return json.result === "ok" || json.result === "not_found";
}
