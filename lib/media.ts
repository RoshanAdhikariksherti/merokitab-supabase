import { supabase } from "@/lib/supabase";
import { cloudinaryPublicImageUrl } from "@/lib/cloudinary";

const SIGNED_URL_TTL_SEC = 3600;
const SIGNED_URL_CACHE_MS = (SIGNED_URL_TTL_SEC - 300) * 1000;
const MAX_SIGNED_URL_CACHE_ENTRIES = 500;
const MAX_PUBLIC_URL_CACHE_ENTRIES = 1000;

type UrlCacheEntry = { url: string; expiresAt: number };

const signedUrlCache = new Map<string, UrlCacheEntry>();
const inflightSignedUrls = new Map<string, Promise<string>>();
const publicUrlCache = new Map<string, string>();

function getCachedSignedUrl(path: string, now = Date.now()) {
  const cached = signedUrlCache.get(path);
  if (!cached) return null;
  if (cached.expiresAt <= now) {
    signedUrlCache.delete(path);
    return null;
  }
  return cached.url;
}

function setCachedSignedUrl(path: string, url: string, now = Date.now()) {
  if (!url) return;
  if (!signedUrlCache.has(path) && signedUrlCache.size >= MAX_SIGNED_URL_CACHE_ENTRIES) {
    const oldest = signedUrlCache.keys().next().value;
    if (oldest !== undefined) signedUrlCache.delete(oldest);
  }
  signedUrlCache.set(path, { url, expiresAt: now + SIGNED_URL_CACHE_MS });
}

function isHttpUrl(value: string) {
  return /^https?:\/\//i.test(value) || value.startsWith("//");
}

type LegacyMediaReference = { bucket: string; path: string };

/** Convert old database references to the deterministic Cloudinary path used by the migration. */
function legacyMediaReference(value: string): LegacyMediaReference | null {
  const clean = value.replace(/^\/+/, "");
  if (!isHttpUrl(clean)) {
    if (clean.startsWith("book-covers/")) return { bucket: "book-covers", path: clean.slice("book-covers/".length) };
    if (clean.startsWith("chat-media/")) return { bucket: "chat-media", path: clean.slice("chat-media/".length) };
    if (clean.startsWith("books/")) return { bucket: "book-covers", path: clean };
    if (clean.startsWith("avatars/")) return { bucket: "avatars", path: clean };
    if (clean.startsWith("softcopies/")) return { bucket: "softcopies", path: clean };
    if (clean.startsWith("chats/")) return { bucket: "chat-media", path: clean };
    return null;
  }

  try {
    const url = new URL(clean.startsWith("//") ? `https:${clean}` : clean);
    if (!url.hostname.toLowerCase().includes("supabase")) return null;
    const match = url.pathname.match(/^\/storage\/v1\/object\/(?:public|authenticated|sign)\/([^/]+)\/(.+)$/);
    if (!match) return null;
    const path = match[2].split("/").map((part) => decodeURIComponent(part)).join("/");
    return { bucket: decodeURIComponent(match[1]), path };
  } catch {
    return null;
  }
}

/** Turns a saved cover/avatar reference into its public Cloudinary URL. */
function publicImageReference(reference: LegacyMediaReference) {
  if (reference.bucket === "book-covers") {
    return cloudinaryPublicImageUrl("book-covers", reference.path.replace(/^book-covers\//, ""));
  }
  if (reference.bucket === "avatars") {
    return cloudinaryPublicImageUrl("avatars", reference.path);
  }
  return "";
}

/** Turns a saved cover/avatar reference into its public Cloudinary URL. */
export function resolvePublicMediaUrl(value: unknown): string {
  const raw = String(value || "").trim();
  if (!raw || /^null$/i.test(raw) || /^undefined$/i.test(raw)) return "";
  if (/^(file|content|data|blob):/i.test(raw)) return raw;
  const cached = publicUrlCache.get(raw);
  if (cached !== undefined) return cached;

  const reference = legacyMediaReference(raw);
  const resolved = reference
    ? publicImageReference(reference) || (isHttpUrl(raw) ? (raw.startsWith("//") ? `https:${raw}` : raw) : raw)
    : isHttpUrl(raw)
      ? (raw.startsWith("//") ? `https:${raw}` : raw)
      : raw.startsWith("/")
        ? raw
        : `/${raw}`;

  if (publicUrlCache.size >= MAX_PUBLIC_URL_CACHE_ENTRIES) {
    const oldest = publicUrlCache.keys().next().value;
    if (oldest !== undefined) publicUrlCache.delete(oldest);
  }
  publicUrlCache.set(raw, resolved);
  return resolved;
}

/** Adds Cloudinary transformations to public image URLs for smaller listing thumbnails. */
export function getOptimizedImageUrl(
  url: string,
  options?: { width?: number; height?: number; quality?: number; resize?: "cover" | "contain" },
): string {
  if (!url || typeof url !== "string") return "";
  const clean = url.trim();
  if (!clean || /^(file|data|blob):/i.test(clean) || !options) return clean;

  const marker = "/image/upload/";
  const markerIndex = clean.indexOf(marker);
  if (markerIndex < 0) return clean;

  const base = clean.slice(0, markerIndex + marker.length);
  const remaining = clean.slice(markerIndex + marker.length).split("?")[0];
  const parts = remaining.split("/").filter(Boolean);
  if (!parts.length) return clean;
  if (/^(f_auto|q_auto|w_\d+|h_\d+|c_[a-z]+)(,|$)/.test(parts[0])) parts.shift();

  const transform = [
    `q_${Math.max(1, Math.min(100, Math.round(options.quality ?? 75)))}`,
    "f_auto",
    ...(options.width ? [`w_${Math.max(1, Math.round(options.width))}`] : []),
    ...(options.height ? [`h_${Math.max(1, Math.round(options.height))}`] : []),
    ...(options.width || options.height
      ? [`c_${options.resize === "cover" ? "fill" : options.resize === "contain" ? "fit" : "limit"}`]
      : []),
  ].join(",");
  return `${base}${transform}/${parts.join("/")}`;
}

function extractPrivateChatPath(raw: string): string | null {
  const reference = legacyMediaReference(raw);
  if (reference?.bucket === "chat-media" && reference.path.startsWith("chats/")) return reference.path;
  const cleaned = raw.replace(/^\/+/, "");
  if (cleaned.startsWith("chats/")) return cleaned;
  if (cleaned.startsWith("chat-media/chats/")) return cleaned.slice("chat-media/".length);
  return null;
}

async function fetchCloudinaryPrivateUrls(paths: string[]) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Private media URL request timed out")), 12_000);
    });
    const request = supabase.functions.invoke<{ urls?: string[] }>("cloudinary-media-url", {
      body: { paths },
    });
    const { data, error } = await Promise.race([request, timeout]);
    if (error) throw error;
    return Array.isArray(data?.urls) ? data.urls : [];
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function resolvePrivateMediaUrl(value: unknown): Promise<string> {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const objectPath = extractPrivateChatPath(raw);
  if (!objectPath) {
    if (isHttpUrl(raw)) return raw.startsWith("//") ? `https:${raw}` : raw;
    return resolvePublicMediaUrl(raw);
  }

  const cached = getCachedSignedUrl(objectPath);
  if (cached) return cached;
  const existing = inflightSignedUrls.get(objectPath);
  if (existing) return existing;

  const request = (async () => {
    try {
      const urls = await fetchCloudinaryPrivateUrls([objectPath]);
      const signedUrl = urls[0] || "";
      if (signedUrl) setCachedSignedUrl(objectPath, signedUrl);
      return signedUrl;
    } catch {
      return "";
    } finally {
      inflightSignedUrls.delete(objectPath);
    }
  })();
  inflightSignedUrls.set(objectPath, request);
  return request;
}

/** Resolves private chat attachments in one Edge Function call and caches expiring links. */
export async function resolvePrivateMediaUrls(values: unknown[]): Promise<string[]> {
  if (!values.length) return [];

  const results = new Array<string>(values.length).fill("");
  const indicesByPath = new Map<string, number[]>();
  for (let index = 0; index < values.length; index += 1) {
    const raw = String(values[index] || "").trim();
    if (!raw) continue;
    const path = extractPrivateChatPath(raw);
    if (!path) {
      results[index] = resolvePublicMediaUrl(raw);
      continue;
    }
    const cached = getCachedSignedUrl(path);
    if (cached) {
      results[index] = cached;
      continue;
    }
    const indices = indicesByPath.get(path);
    if (indices) indices.push(index);
    else indicesByPath.set(path, [index]);
  }

  const paths = Array.from(indicesByPath.keys());
  if (!paths.length) return results;
  try {
    const urls = await fetchCloudinaryPrivateUrls(paths);
    for (let index = 0; index < paths.length; index += 1) {
      const path = paths[index];
      const url = urls[index] || "";
      if (url) setCachedSignedUrl(path, url);
      for (const targetIndex of indicesByPath.get(path) || []) results[targetIndex] = url;
    }
  } catch {
    // Keep unresolved paths empty so the attachment UI can show its unavailable state.
  }
  return results;
}
