/**
 * Supabase-native data access.
 *
 * Every read/write in the app goes through this module. Reads that only touch rows the
 * caller is allowed to see use PostgREST directly; anything involving another user's
 * private columns, money, counters or multi-row transactions calls the `mk_*` RPCs in
 * supabase/migrations. Media is uploaded to Cloudinary and resolved by lib/media.ts.
 *
 * App data reads and writes use the Supabase client or Supabase Edge Functions.
 */
import { Platform } from "react-native";
import * as Linking from "expo-linking";
import { supabase, telemetryClient, getSupabaseProjectUrl, getSupabaseAnonKey } from "@/lib/supabase";
import { uploadCloudinaryMedia, deleteCloudinaryAsset, type CloudinaryUploadKind } from "@/lib/cloudinary";
import { optimizeImageForUpload, optimizePdfForUpload, MAX_IMAGE_SIZE_BYTES } from "@/lib/media-optimizer";

export type BookCondition = "Like New" | "Good" | "Fair" | "Used";
export type BookCategory =
  | "Fiction"
  | "Science"
  | "Education"
  | "Technology"
  | "Literature"
  | "Children"
  | "History"
  | "Self-Help"
  | "Biography"
  | "Comics"
  | "Religion"
  | "Philosophy"
  | "Psychology"
  | "Business"
  | "Finance"
  | "Health"
  | "Travel"
  | "Art"
  | "Language"
  | "Cooking"
  | "Sports"
  | "Music"
  | "Law"
  | "Softcopy";

type JsonRecord = Record<string, unknown>;

// ─────────────────────────────────────────────
// Core helpers
// ─────────────────────────────────────────────

function errorMessage(error: { message?: string; details?: string; hint?: string } | null) {
  if (!error) return "Unknown Supabase error";
  const parts = [error.message, error.details, error.hint].filter(
    (part): part is string => Boolean(part && part.trim()),
  );
  return parts.join(" — ") || "Supabase request failed";
}

/**
 * Mobile networks drop requests without ever closing the socket. Without a deadline the caller
 * (and its spinner) waits for the OS-level timeout — often minutes. Every backend call therefore
 * races a deadline; the message contains "timed out", which the app classifies as a transient
 * network failure so cached data stays on screen instead of an error state.
 */
export const REQUEST_TIMEOUT_MS = 20_000;
const READ_RETRY_DELAYS_MS = [400, 1000, 2000] as const;
const inflightReads = new Map<string, Promise<unknown>>();
const rpcCache = new Map<string, { data: unknown; expiresAt: number }>();

export function isTransientNetworkError(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === "object" && (error as { name?: string }).name === "AbortError") {
    return false;
  }
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : String((error as { message?: unknown })?.message || "");
  const normalized = message.toLowerCase();
  return (
    normalized.includes("timed out") ||
    normalized.includes("network request failed") ||
    normalized.includes("failed to fetch") ||
    normalized.includes("load failed") ||
    normalized.includes("networkerror") ||
    normalized.includes("socket hang up") ||
    normalized.includes("econnreset") ||
    normalized.includes("etimedout") ||
    normalized.includes("502") ||
    normalized.includes("503") ||
    normalized.includes("504")
  );
}

export async function withTimeout<T>(
  thenable: PromiseLike<T>,
  label: string,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(thenable),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(label + " timed out. Please check your connection."));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function withTransientRetry<T>(
  operation: () => Promise<T>,
  delaysMs: readonly number[] = READ_RETRY_DELAYS_MS,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= delaysMs.length; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt >= delaysMs.length || !isTransientNetworkError(error)) {
        throw error;
      }
      const baseDelay = delaysMs[attempt] ?? 350;
      const jitter = Math.floor(Math.random() * 80);
      await new Promise((resolve) => setTimeout(resolve, baseDelay + jitter));
    }
  }
  throw lastError;
}

export function dedupeInFlight<T>(key: string, factory: () => Promise<T>): Promise<T> {
  const existing = inflightReads.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = factory().finally(() => {
    if (inflightReads.get(key) === promise) {
      inflightReads.delete(key);
    }
  });
  inflightReads.set(key, promise);
  return promise;
}

/** Runs a SECURITY DEFINER RPC and turns PostgREST errors into readable messages. */
async function rpc<T>(fn: string, args: JsonRecord = {}, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> {
  const { data, error } = await withTimeout(supabase.rpc(fn, args), "Request " + fn, timeoutMs);
  if (error) throw new Error(errorMessage(error));
  return data as T;
}

/** Runs an idempotent read RPC with transient 2G retry + in-flight deduplication. */
function rpcRead<T>(fn: string, args: JsonRecord = {}, dedupeKey?: string): Promise<T> {
  const key = dedupeKey ?? `rpc:${fn}:${JSON.stringify(args)}`;
  return dedupeInFlight(key, () => withTransientRetry(() => rpc<T>(fn, args)));
}

/** In-memory TTL cached read to prevent redundant round-trips when switching views on 2G. */
function cachedRpcRead<T>(fn: string, args: JsonRecord = {}, ttlMs = 30_000, dedupeKey?: string): Promise<T> {
  const key = dedupeKey ?? `rpc:${fn}:${JSON.stringify(args)}`;
  const cached = rpcCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return Promise.resolve(cached.data as T);
  }
  return rpcRead<T>(fn, args, key).then((result) => {
    rpcCache.set(key, { data: result, expiresAt: Date.now() + ttlMs });
    return result;
  });
}

async function requireUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new Error(`Supabase session unavailable: ${error.message}`);
  const userId = data.session?.user?.id;
  if (!userId) throw new Error("Not signed in");
  return userId;
}

// Non-throwing session lookup for operations that are meaningless when logged out (e.g. marking
// notifications read). Notifications are a signed-in-only feature, so a missing session here is an
// expected state — not an error. Returns null instead of throwing so the caller can no-op cleanly.
async function currentUserId(): Promise<string | null> {
  const { data, error } = await supabase.auth.getSession();
  if (error) return null;
  return data.session?.user?.id ?? null;
}

// Operator switch for logged-out telemetry. Defaults OFF so the current behavior (anon events are
// dropped, no boot 401) is unchanged until the grant migration is actually applied. Turn it on by
// setting EXPO_PUBLIC_TELEMETRY_ANON_ENABLED=true ONLY AFTER 20261220000021_grant_telemetry_insert.sql
// (GRANT INSERT ... TO anon) has been pushed — otherwise the anon insert returns 401/42501.
function anonTelemetryEnabled(): boolean {
  const flag = process.env.EXPO_PUBLIC_TELEMETRY_ANON_ENABLED;
  return flag === "true" || flag === "1";
}

// Pick the right client for a telemetry insert. A valid authenticated session uses the main client
// so the row keeps its user_id (RLS: user_id = auth.uid()). When logged out (or holding a
// stale/expired token):
//   - anonTelemetryEnabled() true  → route through the auth-free telemetryClient with user_id null
//     (valid only once the anon GRANT INSERT migration is applied).
//   - anonTelemetryEnabled() false → SKIP and return null: the live project has no table-level
//     GRANT INSERT to the anon role, so an auth-free insert returns 401
//     ("permission denied for table analytics_events"). Skipping keeps the console clean without a
//     db push.
async function telemetryTarget(): Promise<{ client: typeof supabase; userId: string | null } | null> {
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  const expiresAtSec = session?.expires_at;
  const stillValid =
    Boolean(session?.access_token) &&
    (expiresAtSec === undefined || expiresAtSec * 1000 > Date.now() + 30_000);
  if (session?.user?.id && stillValid) {
    return { client: supabase, userId: session.user.id };
  }
  // Logged out / stale. Route anon only when the operator has confirmed the grant is applied;
  // otherwise drop silently (no 401).
  if (anonTelemetryEnabled()) {
    return { client: telemetryClient, userId: null };
  }
  return null;
}

/**
 * Calls an Edge Function. `path` may include a route segment, e.g.
 * "payments/esewa-initiate", because Supabase appends it to /functions/v1/.
 */
async function invokeFunction<T>(path: string, body?: JsonRecord): Promise<T> {
  const { data, error } = await withTimeout(
    supabase.functions.invoke(path, { body: body ?? {} }),
    "Function " + path,
  );

  if (error) {
    let message = error.message || "Edge Function request failed";
    const context = (error as { context?: Response }).context;
    if (context && typeof context.json === "function") {
      try {
        const payload = (await context.json()) as { error?: string; message?: string };
        message = payload.error || payload.message || message;
      } catch {
        // Response body was not JSON; keep the SDK message.
      }
    }
    throw new Error(message);
  }

  const payload = data as { error?: string } | null;
  if (payload && typeof payload === "object" && payload.error) {
    throw new Error(payload.error);
  }
  return data as T;
}

// ─────────────────────────────────────────────
// Cloudinary upload helpers
// ─────────────────────────────────────────────

function objectId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function abortError() {
  const error = new Error("Aborted");
  error.name = "AbortError";
  return error;
}

function isLocalAssetUri(uri: string) {
  return /^(file|content|ph|assets-library|blob|data):/i.test(uri.trim());
}

async function readUriBytes(uri: string): Promise<Uint8Array> {
  if (Platform.OS === "web") {
    const response = await fetch(uri);
    return new Uint8Array(await response.arrayBuffer());
  }
  const { File } = await import("expo-file-system");
  const file = new File(uri);
  return new Uint8Array(await file.arrayBuffer());
}

async function uploadObject(
  kind: CloudinaryUploadKind,
  path: string,
  uri: string,
  contentType: string,
  signal?: AbortSignal,
) {
  const bytes = await readUriBytes(uri);
  if (contentType.startsWith("image/") && bytes.byteLength > MAX_IMAGE_SIZE_BYTES) {
    throw new Error(
      `Picture size exceeds the maximum allowed 3MB limit (${Math.round(bytes.byteLength / 1024)}KB). Please choose a smaller image.`
    );
  }
  if (contentType === "application/pdf" && bytes.byteLength > 12 * 1024 * 1024) {
    throw new Error("PDF size exceeds the maximum allowed 12MB limit.");
  }
  return uploadCloudinaryMedia({ kind, path, uri, contentType, signal });
}

type PreparedImage = {
  uri: string;
  name: string;
  originalSize?: number;
  compressedSize?: number;
};

async function prepareImage(
  uri: string,
  name: string,
  options: { maxWidth?: number; maxHeight?: number; compress?: number; originalSize?: number },
): Promise<PreparedImage> {
  if (!isLocalAssetUri(uri)) {
    return { uri, name, originalSize: options.originalSize };
  }
  const optimized = await optimizeImageForUpload({
    uri,
    name,
    originalSize: options.originalSize,
    maxWidth: options.maxWidth,
    maxHeight: options.maxHeight,
    compress: options.compress,
  });
  return {
    uri: optimized.uri,
    name: optimized.name || name,
    // The optimizer reports its own sizes; keep the caller's original when available.
    originalSize: optimized.originalSize ?? options.originalSize,
    compressedSize: optimized.compressedSize,
  };
}

async function preparePdf(uri: string, name: string) {
  if (!isLocalAssetUri(uri)) return { uri, name };
  const optimized = await optimizePdfForUpload({ uri, name, strict: true });
  return { uri: optimized.uri, name: optimized.name || name };
}

async function uploadBookImage(userId: string, imageUri: string): Promise<string> {
  const prepared = await prepareImage(imageUri, `book-${objectId()}.jpg`, {
    maxWidth: 800,
    compress: 0.7,
  });
  return uploadObject(
    "book-cover",
    `books/${userId}/${objectId()}.jpg`,
    prepared.uri,
    "image/jpeg",
  );
}

async function uploadBookPdf(userId: string, pdfUri: string): Promise<string> {
  const prepared = await preparePdf(pdfUri, `book-${objectId()}.pdf`);
  return uploadObject(
    "softcopy",
    `softcopies/${userId}/pending/${objectId()}.pdf`,
    prepared.uri,
    "application/pdf",
  );
}

/** The 20% preview is uploaded next to the full file but under its own prefix. */
async function uploadBookPdfPreview(userId: string, pdfUri: string): Promise<string> {
  return uploadObject(
    "softcopy",
    `softcopies/${userId}/preview/${objectId()}.pdf`,
    pdfUri,
    "application/pdf",
  );
}

// ─────────────────────────────────────────────
// Catalog
// ─────────────────────────────────────────────

export type CatalogSort = "near" | "price_low" | "price_high" | "popular" | null;

export type CatalogQuery = {
  page?: number;
  limit?: number;
  /** Only used for distance sorting/`near` filtering; the RPC falls back to the saved position. */
  lat?: number;
  lng?: number;
  category?: string;
  condition?: string;
  search?: string;
  softcopyOnly?: boolean;
  sort?: CatalogSort;
};

/** The catalog RPC clamps p_limit to 100, which is also the right page size for a phone. */
export const CATALOG_PAGE_SIZE = 100;

export async function getBooks(params?: CatalogQuery) {
  const page = Math.max(1, Math.floor(Number(params?.page) || 1));
  const limit = Math.min(
    CATALOG_PAGE_SIZE,
    Math.max(1, Math.floor(Number(params?.limit) || CATALOG_PAGE_SIZE)),
  );
  const lat = Number(params?.lat);
  const lng = Number(params?.lng);
  const hasCoords = Number.isFinite(lat) && Number.isFinite(lng);
  const sort = params?.sort ?? (hasCoords ? "near" : null);
  return rpcRead<{ books: JsonRecord[]; total: number; page: number; limit: number }>(
    "mk_search_books",
    {
      p_page: page,
      p_limit: limit,
      p_category: params?.category || null,
      p_condition: params?.condition || null,
      p_search: params?.search?.trim() || null,
      p_softcopy_only: Boolean(params?.softcopyOnly),
      p_sort: sort,
      p_lat: hasCoords ? lat : null,
      p_lng: hasCoords ? lng : null,
    },
  );
}

export async function getMyBooks() {
  const userId = await requireUserId();
  return dedupeInFlight(`my-books:${userId}`, () =>
    withTransientRetry(async () => {
      const { data, error } = await withTimeout(
        supabase
          .from("books")
          .select("*")
          .eq("seller_id", userId)
          .order("created_at", { ascending: false }),
        "Load my listings",
      );
      if (error) throw new Error(`Failed to load your listings: ${error.message}`);
      return { books: (data ?? []) as JsonRecord[] };
    }),
  );
}

export async function getRecommendations(limit = 12) {
  try {
    return await cachedRpcRead<{ books: JsonRecord[] }>("mk_recommendations", { p_limit: limit }, 45_000);
  } catch {
    return { books: [] };
  }
}

export async function getSimilarBooks(bookId: string, limit = 10) {
  try {
    return await cachedRpcRead<{ books: JsonRecord[] }>("mk_similar_books", {
      p_book_id: bookId,
      p_limit: limit,
    }, 60_000);
  } catch {
    return { books: [] };
  }
}

export async function createBook(
  payload: {
    title: string;
    author: string;
    description?: string;
    category?: string;
    categories?: string[];
    condition?: string;
    price: number;
    original_price?: number;
    negotiable?: boolean;
    is_softcopy?: boolean;
    pickup_location?: string;
    imageUri?: string;
    pdfUri?: string;
    /** Locally built 20% preview; required for paid softcopies to be previewable. */
    pdfPreviewUri?: string;
  },
  signal?: AbortSignal,
) {
  const userId = await requireUserId();
  if (signal?.aborted) throw abortError();

  const imagePath = payload.imageUri
    ? await uploadBookImage(userId, payload.imageUri)
    : "";
  if (signal?.aborted) throw abortError();

  const pdfPath = payload.pdfUri ? await uploadBookPdf(userId, payload.pdfUri) : "";

  const created = await rpc<JsonRecord>("mk_create_book", {
    p_title: payload.title,
    p_author: payload.author,
    p_description: payload.description || "",
    p_category: payload.category || "Fiction",
    p_categories: payload.categories || [payload.category || "Fiction"],
    p_condition: payload.condition || "Good",
    p_price: payload.price,
    p_original_price: payload.original_price ?? payload.price,
    p_negotiable: Boolean(payload.negotiable),
    p_is_softcopy: Boolean(payload.is_softcopy),
    p_pickup_location: payload.pickup_location || "",
    p_image_path: imagePath,
    p_pdf_path: pdfPath,
  });

  // The preview is attached after creation because mk_create_book's signature (and its PDF
  // moderation flow) must not change. A failure here only means "no preview", never "no listing".
  const createdId = String((created as Record<string, unknown>)?.id || "");
  if (createdId && payload.pdfPreviewUri) {
    try {
      const previewPath = await uploadBookPdfPreview(userId, payload.pdfPreviewUri);
      await rpc<JsonRecord>("mk_set_pdf_preview", {
        p_book_id: createdId,
        p_preview_path: previewPath,
      });
    } catch {
      // Listing exists; preview simply stays unavailable until the seller re-attaches a PDF.
    }
  }

  return created;
}

export async function updateBook(
  bookId: string,
  payload: {
    title?: string;
    author?: string;
    price?: number;
    description?: string;
    condition?: string;
    status?: "active" | "sold";
    imageUri?: string;
    pdfUri?: string;
  },
) {
  const userId = await requireUserId();

  // Read the previously stored media paths so a replaced asset can be cleaned up after the
  // update succeeds. This is best-effort: a read failure must never block editing a listing.
  const previous = await Promise.resolve(
    supabase
      .from("books")
      .select("image_url, pdf_url")
      .eq("id", bookId)
      .maybeSingle(),
  )
    .then((res) => res.data as { image_url?: string; pdf_url?: string } | null)
    .catch(() => null);

  const imagePath =
    payload.imageUri && isLocalAssetUri(payload.imageUri)
      ? await uploadBookImage(userId, payload.imageUri)
      : undefined;

  const pdfPath =
    payload.pdfUri && isLocalAssetUri(payload.pdfUri)
      ? await uploadBookPdf(userId, payload.pdfUri)
      : undefined;

  const result = await rpc<JsonRecord>("mk_update_book", {
    p_book_id: bookId,
    p_title: payload.title ?? null,
    p_author: payload.author ?? null,
    p_description: payload.description ?? null,
    p_condition: payload.condition ?? null,
    p_status: payload.status ?? null,
    p_price: payload.price ?? null,
    p_image_path: imagePath ?? null,
    p_pdf_path: pdfPath ?? null,
  });

  // Orphan cleanup: a new cover/pdf replaced the old one, so delete the superseded Cloudinary
  // asset. Fire-and-forget and never throws — a failed delete only leaves an unused asset behind.
  if (imagePath && previous?.image_url && previous.image_url !== imagePath) {
    void deleteCloudinaryAsset({ kind: "book-cover", path: previous.image_url }).catch(() => {});
  }
  if (pdfPath && previous?.pdf_url && previous.pdf_url !== pdfPath) {
    void deleteCloudinaryAsset({ kind: "softcopy", path: previous.pdf_url }).catch(() => {});
  }

  return result;
}

export async function detectBookImage(imageUri: string, signal?: AbortSignal) {
  const prepared = await prepareImage(imageUri, `detect-${objectId()}.jpg`, {
    maxWidth: 800,
    compress: 0.7,
  });

  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) throw new Error("Not signed in");

  const form = new FormData();
  form.append("image", {
    uri: prepared.uri,
    name: prepared.name,
    type: "image/jpeg",
  } as unknown as Blob);

  const base = getSupabaseProjectUrl();
  const response = await fetch(`${base}/functions/v1/detect-book-image`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: getSupabaseAnonKey(),
    },
    body: form,
    signal,
  });

  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(String(payload.error || `Image detection failed (${response.status})`));
  }
  return payload as {
    isBook: boolean;
    confidence: number;
    reasons: string[];
    imageUrl?: string;
    originalSize?: number;
    compressedSize?: number;
    suggestedTitle?: string;
    /** Title read from the cover by the optional OCR provider on the Edge Function. */
    ocrTitle?: string;
    message?: string;
  };
}

// ─────────────────────────────────────────────
// Profile, location, favorites, reporting
// ─────────────────────────────────────────────

export async function updateLocation(payload: {
  latitude: number;
  longitude: number;
  locationName?: string;
}, signal?: AbortSignal) {
  if (signal?.aborted) throw abortError();
  const userId = await requireUserId();
  const { error } = await withTimeout(
    supabase
      .from("users")
      .update({
        latitude: payload.latitude,
        longitude: payload.longitude,
        location_name: payload.locationName || "",
        address: payload.locationName || "",
        updated_at: new Date().toISOString(),
      })
      .eq("id", userId),
    "Update location",
  );
  if (error) throw new Error(`Failed to update location: ${error.message}`);
  return { message: "Location updated" };
}

export async function uploadAvatar(imageUri: string) {
  const userId = await requireUserId();
  const previous = await Promise.resolve(
    supabase
      .from("users")
      .select("avatar_url")
      .eq("id", userId)
      .maybeSingle(),
  )
    .then((res) => (res.data as { avatar_url?: string } | null)?.avatar_url)
    .catch(() => null);
  const prepared = await prepareImage(imageUri, `avatar-${objectId()}.jpg`, {
    maxWidth: 400,
    maxHeight: 400,
    compress: 0.6,
  });
  const path = await uploadObject(
    "avatar",
    `avatars/${userId}/${objectId()}.jpg`,
    prepared.uri,
    "image/jpeg",
  );
  const result = await rpc<{
    avatar_url: string;
    originalSize: number;
    compressedSize: number;
    message: string;
  }>("mk_update_avatar", {
    p_avatar_url: path,
    p_original_size: prepared.originalSize ?? 0,
    p_compressed_size: prepared.compressedSize ?? 0,
  });
  if (previous && previous !== path) {
    void deleteCloudinaryAsset({ kind: "avatar", path: previous }).catch(() => {});
  }
  return result;
}

/**
 * Deletes the signed-in account. Password accounts re-verify their password; OAuth-only accounts
 * (e.g. Google Sign-In) confirm by passing `{ confirmation: "DELETE" }`. The Edge Function purges
 * user data via mk_purge_account and removes the auth user.
 */
export async function deleteAccount(input: string | { password?: string; confirmation?: string }) {
  const payload = typeof input === "string" ? { password: input } : input;
  return invokeFunction<{ message: string; purged?: Record<string, number> }>("account/delete", payload);
}

export async function getFavorites() {
  const userId = await requireUserId();
  return dedupeInFlight(`favorites:${userId}`, () =>
    withTransientRetry(async () => {
      const { data, error } = await withTimeout(
        supabase
          .from("favorites")
          .select("book_id, books(*)")
          .eq("user_id", userId)
          .order("created_at", { ascending: false }),
        "Load favorites",
      );
      if (error) throw new Error(`Failed to load favorites: ${error.message}`);
      return (data ?? []).map((row) => {
        const joined = (row as unknown as { books?: JsonRecord | JsonRecord[] | null }).books;
        const book = Array.isArray(joined) ? joined[0] ?? null : joined ?? null;
        return {
          id: String(row.book_id),
          book,
        };
      });
    }),
  );
}

export async function addFavorite(bookId: string) {
  const userId = await requireUserId();
  const { error } = await withTimeout(
    supabase
      .from("favorites")
      .upsert({ user_id: userId, book_id: bookId }, { onConflict: "user_id,book_id", ignoreDuplicates: true }),
    "Add favorite",
  );
  if (error) throw new Error(`Failed to add favorite: ${error.message}`);
  return { message: "Added to favorites", id: bookId };
}

export async function removeFavorite(bookId: string) {
  const userId = await requireUserId();
  const { error } = await withTimeout(
    supabase
      .from("favorites")
      .delete()
      .eq("user_id", userId)
      .eq("book_id", bookId),
    "Remove favorite",
  );
  if (error) throw new Error(`Failed to remove favorite: ${error.message}`);
  return { message: "Removed from favorites" };
}

export async function submitReport(payload: {
  reportedUserId?: string;
  reportType: string;
  description?: string;
}) {
  return rpc<{ message: string }>("mk_submit_report", {
    p_reported_user_id: payload.reportedUserId || null,
    p_report_type: payload.reportType || "other",
    p_description: payload.description || "",
  });
}

// ─────────────────────────────────────────────
// Cart, coupons, orders
// ─────────────────────────────────────────────

export async function getCart() {
  return rpcRead<{
    items: Array<{ book_id: string; quantity: number }>;
    subtotal: number;
    commission: number;
    total: number;
  }>("mk_cart_snapshot");
}

export async function addToCart(bookId: string) {
  return rpc<{ message: string }>("mk_add_to_cart", { p_book_id: bookId });
}

export async function removeFromCart(bookId: string) {
  return rpc<{ message: string }>("mk_remove_from_cart", { p_book_id: bookId });
}

export async function clearCart() {
  return rpc<{ message: string }>("mk_clear_cart");
}

export async function setCartQuantity(bookId: string, quantity: number) {
  return rpc<{ message: string }>("mk_set_cart_quantity", {
    p_book_id: bookId,
    p_quantity: quantity,
  });
}

export async function placeOrder(paymentMethod: "esewa" | "khalti") {
  return rpc<{
    orders: Array<{ id: string; orderNumber?: string; paymentReference?: string }>;
    total: number;
    paymentRequired?: boolean;
    message: string;
  }>("mk_place_order", {
    p_payment_method: paymentMethod,
    p_delivery_address: "",
  });
}

export async function placeOrderForSeller(
  paymentMethod: "esewa" | "khalti",
  sellerId: string,
  deliveryAddress = "",
) {
  return rpc<{
    orders: Array<{ id: string; orderNumber?: string; paymentReference?: string }>;
    sellerId?: string;
    total: number;
    paymentRequired?: boolean;
    message: string;
  }>("mk_place_order_for_seller", {
    p_payment_method: paymentMethod,
    p_seller_id: sellerId,
    p_delivery_address: deliveryAddress,
  });
}

export async function getOrders(type: "bought" | "sold" = "bought") {
  return rpcRead<{ orders: JsonRecord[] }>("mk_my_orders", {
    p_type: type,
    p_status: "all",
  });
}

export async function cancelOrder(orderId: string) {
  return rpc<{ message: string }>("mk_cancel_order", { p_order_id: orderId });
}

export async function validateCoupon(code: string) {
  return rpc<{
    id: string;
    code: string;
    discount_type: "percentage" | "fixed";
    discount_value: number;
  }>("mk_validate_coupon", { p_code: code });
}

// ─────────────────────────────────────────────
// Reviews
// ─────────────────────────────────────────────

export async function submitSellerReview(payload: {
  userId: string;
  bookId?: string;
  rating: number;
  comment?: string;
}) {
  return rpc<{ message: string; created?: boolean }>("mk_submit_review", {
    p_user_id: payload.userId,
    p_rating: payload.rating,
    p_comment: payload.comment || "",
    p_book_id: payload.bookId || null,
  });
}

export async function getSellerReviews(userId: string) {
  return rpcRead<{ reviews: JsonRecord[] }>("mk_reviews_for_user", {
    p_user_id: userId,
  });
}

// ─────────────────────────────────────────────
// Payments (secrets stay in the Edge Function)
// ─────────────────────────────────────────────

export async function initiateEsewaPayment(orderId: string) {
  const result = await invokeFunction<{
    orderId: string;
    orderNumber: string;
    paymentMethod: "esewa";
    totalAmount: number;
    checkoutUrl: string;
    paymentUrl: string;
    fields: Record<string, string>;
  }>("payments/esewa-initiate", { orderId });

  // `paymentUrl` here is the raw gateway form endpoint, which only accepts POST and cannot
  // be opened directly. `checkoutUrl` is the Edge Function's HTML submit page (used on
  // native/custom-domain deployments); on the default *.supabase.co domain the gateway
  // rewrites HTML responses to text/plain, so web posts the signed form itself via
  // `gatewayUrl` + `fields`.
  return { ...result, gatewayUrl: result.paymentUrl, paymentUrl: result.checkoutUrl || result.paymentUrl };
}

export async function initiateKhaltiPayment(orderId: string) {
  return invokeFunction<{
    orderId: string;
    orderNumber: string;
    paymentMethod: "khalti";
    pidx: string;
    paymentUrl: string;
    expiresAt?: string;
  }>("payments/khalti-initiate", {
    orderId,
    returnUrl: Linking.createURL("checkout"),
    websiteUrl: process.env.EXPO_PUBLIC_APP_URL || "https://merokitab.app",
  });
}

export async function verifyPayment(payload: {
  orderId: string;
  transactionUuid?: string;
  pidx?: string;
}) {
  return invokeFunction<{ order: JsonRecord }>("payments/verify", payload);
}

export async function reconcilePayments() {
  return invokeFunction<{
    reconciled: number;
    results: Array<{ orderId: string; result: string }>;
  }>("payments/reconcile");
}

/**
 * Short-lived signed URL for the 20% preview of a paid softcopy.
 * Any signed-in user gets this; the full file still requires a completed purchase.
 */
export async function getSoftcopyPreviewUrl(bookId: string) {
  return invokeFunction<{
    url: string;
    expiresIn: number;
    bookId: string;
    title: string;
    previewPages?: number;
    totalPages?: number;
  }>("softcopy-url", { bookId, mode: "preview" });
}

/** Short-lived signed URL for a private softcopy. Entitlement is checked server-side. */
export async function getSoftcopyDownloadUrl(bookId: string) {
  return invokeFunction<{
    url: string;
    expiresIn: number;
    bookId: string;
    title: string;
    fileName: string;
  }>("softcopy-url", { bookId });
}

// ─────────────────────────────────────────────
// Chat
// ─────────────────────────────────────────────

export async function getChats() {
  const chats = await rpcRead<JsonRecord[]>("mk_chat_list");
  return { chats: Array.isArray(chats) ? chats : [] };
}

export async function getChatMessages(
  chatId: string,
  options?: { limit?: number; before?: string },
) {
  return rpcRead<{
    messages: JsonRecord[];
    hasMore?: boolean;
    readMarked?: number;
  }>("mk_chat_messages", {
    p_chat_id: chatId,
    p_limit: options?.limit ?? 100,
    p_before: options?.before ?? null,
  });
}

export async function createChat(payload: {
  recipientId: string;
  bookId: string;
  message?: string;
}) {
  return rpc<{ chatId: string }>("mk_create_chat", {
    p_recipient_id: payload.recipientId,
    p_book_id: payload.bookId,
    p_message: payload.message || "",
  });
}

export async function sendChatMessage(
  chatId: string,
  payload: { content: string; type?: "text" | "image"; replyToMessageId?: string },
) {
  return rpc<{ id: string; chatId: string; message: JsonRecord }>(
    "mk_send_chat_message",
    {
      p_chat_id: chatId,
      p_content: payload.content,
      p_message_type: payload.type || "text",
      p_reply_to_message_id: payload.replyToMessageId || null,
    },
  );
}

export async function sendChatImage(
  chatId: string,
  payload: {
    uri: string;
    name?: string;
    type?: string;
    file?: unknown;
    originalSize?: number;
    compressedSize?: number;
  },
) {
  const userId = await requireUserId();
  const prepared = await prepareImage(payload.uri, payload.name || `chat-${objectId()}.jpg`, {
    maxWidth: 1080,
    compress: 0.65,
    originalSize: payload.originalSize,
  });

  const path = await uploadObject(
    "chat-media",
    `chats/${chatId}/${userId}/${objectId()}.jpg`,
    prepared.uri,
    "image/jpeg",
  );

  const result = await rpc<{ id: string; chatId: string; message: JsonRecord }>(
    "mk_send_chat_message",
    {
      p_chat_id: chatId,
      p_content: path,
      p_message_type: "image",
      p_reply_to_message_id: null,
      p_original_size: prepared.originalSize ?? payload.originalSize ?? null,
      p_compressed_size: prepared.compressedSize ?? payload.compressedSize ?? null,
    },
  );

  return {
    id: result.id,
    imageUrl: path,
    originalSize: prepared.originalSize ?? payload.originalSize,
    compressedSize: prepared.compressedSize ?? payload.compressedSize,
    message: result.message,
  };
}

export async function editChatMessage(chatId: string, messageId: string, content: string) {
  return rpc<{ message: JsonRecord }>("mk_edit_chat_message", {
    p_chat_id: chatId,
    p_message_id: messageId,
    p_content: content,
  });
}

export async function deleteChatMessage(chatId: string, messageId: string) {
  return rpc<{ message: JsonRecord }>("mk_delete_chat_message", {
    p_chat_id: chatId,
    p_message_id: messageId,
  });
}

export async function reactChatMessage(chatId: string, messageId: string, emoji: string) {
  return rpc<{ message: JsonRecord }>("mk_react_chat_message", {
    p_chat_id: chatId,
    p_message_id: messageId,
    p_emoji: emoji,
  });
}

export async function forwardChatMessage(
  chatId: string,
  messageId: string,
  targetChatId: string,
) {
  return rpc<{ chatId: string; message: JsonRecord }>("mk_forward_chat_message", {
    p_chat_id: chatId,
    p_message_id: messageId,
    p_target_chat_id: targetChatId,
  });
}

export async function touchPresence(online = true) {
  return rpc<{ lastSeenAt: string }>("mk_touch_presence", { p_online: online });
}

// ─────────────────────────────────────────────
// Notifications / push token
// ─────────────────────────────────────────────

export async function getNotifications() {
  return dedupeInFlight("notifications:list", () =>
    withTransientRetry(async () => {
      const [listResult, countResult] = await Promise.all([
        withTimeout(
          supabase
            .from("notifications")
            .select("id, title, message, type, icon, reference_id, is_read, created_at")
            .order("created_at", { ascending: false })
            .limit(30),
          "Load notifications",
        ),
        withTimeout(
          supabase
            .from("notifications")
            .select("id", { count: "exact", head: true })
            .eq("is_read", 0),
          "Count unread notifications",
        ),
      ]);

      if (listResult.error) {
        throw new Error(`Failed to load notifications: ${listResult.error.message}`);
      }
      if (countResult.error) {
        throw new Error(`Failed to count unread notifications: ${countResult.error.message}`);
      }

      return {
        notifications: listResult.data ?? [],
        unreadCount: countResult.count ?? 0,
      };
    }),
  );
}

export async function markNotificationRead(notificationId: string) {
  const userId = await currentUserId();
  if (!userId) return { message: "Not signed in; nothing to mark" };
  const { data, error } = await withTimeout(
    supabase
      .from("notifications")
      .update({ is_read: 1 })
      .eq("id", notificationId)
      .eq("user_id", userId)
      .select("id"),
    "Mark notification read",
  );

  if (error) throw new Error(`Failed to mark notification as read: ${error.message}`);
  if (!data || data.length === 0) throw new Error("Notification not found");
  return { message: "Notification marked as read" };
}

export async function markNotificationsReadAll() {
  const userId = await currentUserId();
  if (!userId) return { message: "Not signed in; nothing to mark" };
  const { error } = await withTimeout(
    supabase
      .from("notifications")
      .update({ is_read: 1 })
      .eq("user_id", userId)
      .eq("is_read", 0),
    "Mark all notifications read",
  );

  if (error) throw new Error(`Failed to mark all notifications as read: ${error.message}`);
  return { message: "All notifications marked as read" };
}

export async function registerPushToken(token: string, platform?: string) {
  void platform;
  const userId = await requireUserId();
  const { error } = await withTimeout(
    supabase
      .from("users")
      .update({ push_token: token, push_token_updated_at: new Date().toISOString() })
      .eq("id", userId),
    "Register push token",
  );

  if (error) throw new Error(`Failed to save push token: ${error.message}`);
  return { message: "Push token saved" };
}

/**
 * Drops the device token from the account that is signing out.
 *
 * The token lives on the account row, so leaving it there kept delivering the previous
 * user's messages and order alerts to the device after a different person signed in.
 * Best effort and never throws: it runs on the logout path, before the session is cleared.
 */
export async function clearPushToken(): Promise<{ message: string }> {
  try {
    const { data } = await supabase.auth.getSession();
    const userId = data.session?.user.id;
    if (!userId) return { message: "No session to clear" };
    await supabase
      .from("users")
      .update({ push_token: "", push_token_updated_at: new Date().toISOString() })
      .eq("id", userId);
    return { message: "Push token cleared" };
  } catch {
    return { message: "Push token not cleared" };
  }
}

// ─────────────────────────────────────────────
// Telemetry
// ─────────────────────────────────────────────

export type AnalyticsEventPayload = {
  sessionId: string;
  eventName: string;
  screenName?: string;
  buttonName?: string;
  funnelName?: string;
  funnelStep?: string;
  properties?: Record<string, unknown>;
  platform?: string;
  appVersion?: string;
  deviceOs?: string;
  networkState?: string;
};

export type AnalyticsErrorPayload = {
  sessionId: string;
  errorName?: string;
  errorMessage: string;
  errorStack?: string;
  screenName?: string;
  source?: string;
  severity?: string;
  context?: Record<string, unknown>;
  platform?: string;
  appVersion?: string;
};

export type PerformanceMetricPayload = {
  sessionId: string;
  metricName: string;
  durationMs: number;
  screenName?: string;
  category?: string;
  context?: Record<string, unknown>;
  platform?: string;
  appVersion?: string;
};

// Thrown when a telemetry insert fails. `retryable=false` marks a permanent server rejection
// (expired/invalid token → 401, or RLS/permission → 403 / Postgres 42501). The analytics queue
// drops those instead of re-queueing forever, which otherwise spams the same 401 on every flush.
export class TelemetryDeliveryError extends Error {
  readonly retryable: boolean;
  constructor(message: string, retryable: boolean) {
    super(message);
    this.name = "TelemetryDeliveryError";
    this.retryable = retryable;
  }
}

// Decide whether a rejected telemetry batch is worth retrying. Network/offline and 5xx stay
// retryable; auth and permission failures are permanent for the current session, so we drop them.
function telemetryRetryable(error: { message?: string; code?: string; status?: number } | null): boolean {
  if (!error) return true;
  if (error.status === 401 || error.status === 403) return false;
  const code = (error.code || "").toUpperCase();
  if (code === "42501" || code.startsWith("PGRST3")) return false;
  const text = (error.message || "").toLowerCase();
  if (
    text.includes("jwt expired") ||
    text.includes("jwt invalid") ||
    text.includes("invalid json web token") ||
    text.includes("no jwt found")
  ) {
    return false;
  }
  return true;
}

export async function postAnalyticsEventsBatch(payloads: AnalyticsEventPayload[]) {
  if (!payloads.length) return { accepted: true, count: 0 };
  const target = await telemetryTarget();
  if (!target) return { accepted: true, count: 0 };
  const { client, userId } = target;
  const rows = payloads.map((payload) => ({
    user_id: userId,
    session_id: payload.sessionId,
    event_name: payload.eventName,
    screen_name: payload.screenName || "",
    button_name: payload.buttonName || "",
    funnel_name: payload.funnelName || "",
    funnel_step: payload.funnelStep || "",
    properties_json: JSON.stringify(payload.properties || {}),
    platform: payload.platform || "",
    app_version: payload.appVersion || "",
    device_os: payload.deviceOs || "",
    network_state: payload.networkState || "",
  }));
  const { error } = await withTimeout(
    client.from("analytics_events").insert(rows),
    "Analytics events batch",
  );
  if (error) throw new TelemetryDeliveryError(`Analytics events rejected: ${error.message}`, telemetryRetryable(error));
  return { accepted: true, count: rows.length };
}

export async function postAnalyticsEvent(payload: AnalyticsEventPayload) {
  await postAnalyticsEventsBatch([payload]);
  return { accepted: true };
}

export async function postAnalyticsErrorsBatch(payloads: AnalyticsErrorPayload[]) {
  if (!payloads.length) return { accepted: true, count: 0 };
  const target = await telemetryTarget();
  if (!target) return { accepted: true, count: 0 };
  const { client, userId } = target;
  const rows = payloads.map((payload) => ({
    user_id: userId,
    session_id: payload.sessionId,
    error_name: payload.errorName || "Error",
    error_message: payload.errorMessage,
    error_stack: payload.errorStack || "",
    screen_name: payload.screenName || "",
    source: payload.source || "js",
    severity: payload.severity || "error",
    context_json: JSON.stringify(payload.context || {}),
    platform: payload.platform || "",
    app_version: payload.appVersion || "",
  }));
  const { error } = await withTimeout(
    client.from("app_errors").insert(rows),
    "Analytics errors batch",
  );
  if (error) throw new TelemetryDeliveryError(`Error report rejected: ${error.message}`, telemetryRetryable(error));
  return { accepted: true, count: rows.length };
}

export async function postAnalyticsError(payload: AnalyticsErrorPayload) {
  await postAnalyticsErrorsBatch([payload]);
  return { accepted: true };
}

export async function postPerformanceMetricsBatch(payloads: PerformanceMetricPayload[]) {
  if (!payloads.length) return { accepted: true, count: 0 };
  const target = await telemetryTarget();
  if (!target) return { accepted: true, count: 0 };
  const { client, userId } = target;
  const rows = payloads.map((payload) => ({
    user_id: userId,
    session_id: payload.sessionId,
    metric_name: payload.metricName,
    duration_ms: payload.durationMs,
    screen_name: payload.screenName || "",
    category: payload.category || "app",
    context_json: JSON.stringify(payload.context || {}),
    platform: payload.platform || "",
    app_version: payload.appVersion || "",
  }));
  const { error } = await withTimeout(
    client.from("app_performance_metrics").insert(rows),
    "Performance metrics batch",
  );
  if (error) throw new TelemetryDeliveryError(`Performance metric rejected: ${error.message}`, telemetryRetryable(error));
  return { accepted: true, count: rows.length };
}

export async function postPerformanceMetric(payload: PerformanceMetricPayload) {
  await postPerformanceMetricsBatch([payload]);
  return { accepted: true };
}
