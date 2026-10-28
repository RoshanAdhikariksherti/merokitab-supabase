import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getApiUrlCandidates, markApiBaseUrlHealthy, getApiUrl } from "@/lib/query-client";
import { optimizeImageForUpload, optimizePdfForUpload } from "@/lib/media-optimizer";

export const AUTH_TOKEN_KEY = "mk_token";
export const REFRESH_TOKEN_KEY = "mk_refresh_token";
let secureStoreWarningShown = false;

function logSecureStoreFallback(error: unknown) {
  if (secureStoreWarningShown) return;
  secureStoreWarningShown = true;
  const message = error instanceof Error ? error.message : String(error);
  const isExpectedInExpoGo =
    message.includes("ExpoSecureStore") ||
    message.includes("is not a function");
  if (Platform.OS === "web" || isExpectedInExpoGo) {
    console.info(
      "[AuthToken] SecureStore not available in this environment; using AsyncStorage instead.",
    );
    return;
  }
  console.warn(`[AuthToken] SecureStore error, falling back to AsyncStorage: ${message}`);
}

type RequestMethod = "GET" | "POST" | "PUT" | "DELETE";

async function getAuthToken() {
  try {
    return await SecureStore.getItemAsync(AUTH_TOKEN_KEY);
  } catch (error) {
    logSecureStoreFallback(error);
    try {
      return await AsyncStorage.getItem(AUTH_TOKEN_KEY);
    } catch (asyncError) {
      console.error("[AuthToken] AsyncStorage fallback failed", asyncError);
      return null;
    }
  }
}

export async function getStoredAuthToken() {
  return getAuthToken();
}

export async function setAuthToken(token: string) {
  try {
    await SecureStore.setItemAsync(AUTH_TOKEN_KEY, token);
  } catch (error) {
    logSecureStoreFallback(error);
    // Only fall back to AsyncStorage on web or Expo Go where SecureStore is unavailable.
    // On native devices, SecureStore should succeed; falling back would store tokens in plaintext
    // AsyncStorage (accessible to JS/XSS, backups) — avoid silently downgrading security.
    const message = error instanceof Error ? error.message : String(error);
    const isExpectedFallback = Platform.OS === "web" || message.includes("ExpoSecureStore") || message.includes("is not a function");
    if (isExpectedFallback) {
      await AsyncStorage.setItem(AUTH_TOKEN_KEY, token);
    } else {
      console.error("[AuthToken] SecureStore set failed — not falling back to insecure storage", error);
      throw error;
    }
  }
}

export async function clearAuthToken() {
  try {
    await SecureStore.deleteItemAsync(AUTH_TOKEN_KEY);
  } catch (error) {
    logSecureStoreFallback(error);
  }
  await AsyncStorage.removeItem(AUTH_TOKEN_KEY);
}

async function getRefreshToken() {
  try {
    return await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
  } catch (error) {
    logSecureStoreFallback(error);
    try {
      return await AsyncStorage.getItem(REFRESH_TOKEN_KEY);
    } catch (asyncError) {
      console.error("[RefreshToken] AsyncStorage fallback failed", asyncError);
      return null;
    }
  }
}

export async function setRefreshToken(token: string) {
  try {
    await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, token);
  } catch (error) {
    logSecureStoreFallback(error);
    const message = error instanceof Error ? error.message : String(error);
    const isExpectedFallback = Platform.OS === "web" || message.includes("ExpoSecureStore") || message.includes("is not a function");
    if (isExpectedFallback) {
      await AsyncStorage.setItem(REFRESH_TOKEN_KEY, token);
    } else {
      console.error("[RefreshToken] SecureStore set failed — not falling back to insecure storage", error);
      throw error;
    }
  }
}

export async function getStoredRefreshToken() {
  return getRefreshToken();
}

export async function clearStoredRefreshToken() {
  try {
    await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
  } catch (error) {
    logSecureStoreFallback(error);
  }
  await AsyncStorage.removeItem(REFRESH_TOKEN_KEY);
}

/** Request timeout per URL candidate — keep low for fast failure feedback. */
const PER_CANDIDATE_TIMEOUT_MS = 15_000;  // Increased from 8s to handle cold starts better
const RENDER_COLD_START_TIMEOUT_MS = (() => {
  const configured = Number(process.env.EXPO_PUBLIC_RENDER_COLD_START_TIMEOUT_MS);
  if (Number.isFinite(configured) && configured >= 30_000) return configured;
  // Render cold starts can exceed 30s on free/shared plans.
  return 90_000;  // Increased from 60s to 90s to handle longer cold starts
})();

function buildUrl(path: string, params?: Record<string, string | number | boolean | undefined>) {
  const baseUrl = getApiUrl().replace(/\/+$/, "");
  return buildUrlForBase(baseUrl, path, params);
}

function buildUrlForBase(
  baseUrl: string,
  path: string,
  params?: Record<string, string | number | boolean | undefined>,
) {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const effectivePath =
    baseUrl.toLowerCase().endsWith("/api") && normalizedPath.toLowerCase().startsWith("/api/")
      ? normalizedPath.slice(4)
      : normalizedPath;
  const url = new URL(`${baseUrl}${effectivePath}`);

  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") {
        url.searchParams.set(key, String(value));
      }
    });
  }

  return url.toString();
}

function isNetworkFailure(error: unknown) {
  if (!(error instanceof Error)) return false;
  if (error.name === "AbortError") return false;
  const message = error.message.toLowerCase();
  return (
    message.includes("network request failed") ||
    message.includes("failed to fetch") ||
    message.includes("networkerror") ||
    message.includes("load failed") ||
    message.includes("fetch failed")
  );
}

function isRenderHost(baseUrl: string) {
  try {
    return new URL(baseUrl).hostname.toLowerCase().endsWith("onrender.com");
  } catch {
    return false;
  }
}

function isAuthPath(path: string) {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return normalized.toLowerCase().startsWith("/api/auth/");
}

function withTimeout(signal: AbortSignal | undefined, timeoutMs: number) {
  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      controller.abort();
    } else {
      signal.addEventListener("abort", onAbort, { once: true });
    }
  }

  const cleanup = () => {
    clearTimeout(timeoutId);
    if (signal) signal.removeEventListener("abort", onAbort);
  };

  return {
    signal: controller.signal,
    cleanup,
    didTimeout: () => timedOut,
  };
}

async function parseError(response: Response) {
  try {
    const data = await response.json();
    if (data?.error === "Validation failed" && Array.isArray(data?.details) && data.details.length > 0) {
      const first = data.details[0];
      if (first?.path && first?.message) {
        return `${first.path}: ${first.message}`;
      }
      if (first?.message) {
        return String(first.message);
      }
    }
    return data?.error || data?.message || `Request failed (${response.status})`;
  } catch {
    try {
      const text = await response.text();
      return text || `Request failed (${response.status})`;
    } catch {
      return `Request failed (${response.status})`;
    }
  }
}

/**
 * Exchange the stored refresh token for a new token pair.
 * Single-flight: concurrent 401s wait on one refresh instead of stampeding.
 */
let refreshInFlight: Promise<boolean> | null = null;

export function tryRefreshAccessToken(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    const refreshToken = (await getRefreshToken())?.trim();
    if (!refreshToken) return false;

    try {
      const response = await fetch(buildUrl("/api/auth/refresh"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
        signal: AbortSignal.timeout(PER_CANDIDATE_TIMEOUT_MS),
      });
      if (!response.ok) return false;

      const data = (await response.json()) as {
        token?: string;
        refreshToken?: string;
      };
      if (!data.token) return false;

      await setAuthToken(data.token);
      if (data.refreshToken) {
        await setRefreshToken(data.refreshToken);
      }
      return true;
    } catch {
      return false;
    }
  })();

  refreshInFlight.finally(() => {
    if (refreshInFlight) refreshInFlight = null;
  }).catch(() => {});

  return refreshInFlight;
}

export async function apiRequest<T>({
  path,
  method = "GET",
  auth = false,
  params,
  body,
  headers,
  signal,
  allowAuthRefresh = true,
}: {
  path: string;
  method?: RequestMethod;
  auth?: boolean;
  params?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Internal guard so a retried request never triggers another refresh. */
  allowAuthRefresh?: boolean;
}): Promise<T> {
  const requestHeaders: Record<string, string> = { ...(headers || {}) };

  if (auth) {
    const token = (await getAuthToken())?.trim();
    if (token) requestHeaders.Authorization = `Bearer ${token}`;
  }

  let requestBody: BodyInit | undefined;
  if (body instanceof FormData) {
    requestBody = body;
  } else if (body !== undefined) {
    requestHeaders["Content-Type"] = "application/json";
    requestBody = JSON.stringify(body);
  }

  const baseCandidates = getApiUrlCandidates();
  let lastNetworkError: Error | null = null;
  const triedUrls: string[] = [];

  for (const baseUrl of baseCandidates) {
    const requestUrl = buildUrlForBase(baseUrl, path, params);
    // Extend retry logic to all Render API calls, not just auth paths
    const shouldRetryForColdStart = isRenderHost(baseUrl);
    const maxAttempts = shouldRetryForColdStart ? 3 : 1;  // Increase attempts for Render

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const timeoutMs =
        attempt === 1
          ? PER_CANDIDATE_TIMEOUT_MS
          : RENDER_COLD_START_TIMEOUT_MS;
      triedUrls.push(`${requestUrl} (attempt ${attempt}, timeout ${timeoutMs}ms)`);

      const timeout = withTimeout(signal, timeoutMs);
      let response: Response;

      try {
        response = await fetch(requestUrl, {
          method,
          headers: requestHeaders,
          body: requestBody,
          signal: timeout.signal,
        });
        markApiBaseUrlHealthy(baseUrl);
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "AbortError") {
          if (timeout.didTimeout()) {
            lastNetworkError = new Error(
              `Request to ${baseUrl} timed out after ${timeoutMs}ms`,
            );
            if (attempt < maxAttempts) {
              // Add delay between retries to allow Render to wake up
              if (isRenderHost(baseUrl)) {
                await new Promise(resolve => setTimeout(resolve, 5000 * attempt));  // Progressive delay
              }
              continue;
            }
            break;
          }

          if (signal?.aborted) {
            const abortError = new Error("Request canceled.");
            abortError.name = "AbortError";
            throw abortError;
          }
        }

        if (isNetworkFailure(err)) {
          lastNetworkError = err instanceof Error ? err : new Error(String(err));
          if (attempt < maxAttempts) {
            // Add delay between retries for network failures too
            if (isRenderHost(baseUrl)) {
              await new Promise(resolve => setTimeout(resolve, 3000 * attempt));
            }
            continue;
          }
          break;
        }
        throw err;
      } finally {
        timeout.cleanup();
      }

      if (!response.ok) {
        if (auth && response.status === 401 && allowAuthRefresh && !isAuthPath(path)) {
          // Access token likely expired; rotate it and retry once before giving up.
          const refreshed = await tryRefreshAccessToken();
          if (refreshed) {
            return apiRequest<T>({
              path,
              method,
              auth,
              params,
              body,
              headers,
              signal,
              allowAuthRefresh: false,
            });
          }
          // Refresh failed (revoked/expired): force clean session as before.
          await clearAuthToken();
          await clearStoredRefreshToken();
        }
        // Handle potential cold-start 5xx errors with retry
        if (isRenderHost(baseUrl) && response.status >= 500 && attempt < maxAttempts) {
          await new Promise(resolve => setTimeout(resolve, 4000 * attempt)); // Delay before retrying 5xx
          continue;
        }
        throw new Error(await parseError(response));
      }

      const contentType = response.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        return {} as T;
      }

      return response.json() as Promise<T>;
    }
  }

  // All candidates failed — build actionable error message
  const defaultUrl = buildUrl(path, params);
  const lastMsg = lastNetworkError?.message || "Network request failed";
  const isTimeout = lastMsg.includes("timed out");
  const hint = isTimeout
    ? "Server may be slow or waking from cold start. Please retry."
    : "Make sure the API server is reachable.";
  throw new Error(
    `Cannot reach server (${defaultUrl}). ${hint} Tried: ${triedUrls.join(", ")}. Error: ${lastMsg}`,
  );
}

export async function loginApi(email: string, password: string) {
  return apiRequest<{
    token?: string;
    refreshToken?: string;
    requiresTwoFactor?: boolean;
    message?: string;
    devTwoFactorCode?: string;
    user: Record<string, unknown>;
  }>({
    path: "/api/auth/login",
    method: "POST",
    body: { email, password },
  });
}

export async function socialLoginApi(
  provider: "google",
  payload: { idToken?: string; accessToken?: string; email?: string; name?: string },
) {
  return apiRequest<{
    token: string;
    refreshToken?: string;
    user: Record<string, unknown>;
    isNewUser?: boolean;
  }>({
    path: "/api/auth/social",
    method: "POST",
    body: { provider, ...payload },
  });
}

export async function logoutApi(refreshToken?: string) {
  return apiRequest<{ message: string }>({
    path: "/api/auth/logout",
    method: "POST",
    body: { refreshToken },
  });
}

export async function signupApi(name: string, email: string, password: string) {
  return apiRequest<{
    verificationRequired: boolean;
    user: Record<string, unknown>;
    message?: string;
    devEmailVerificationToken?: string;
    devEmailVerificationCode?: string;
  }>({
    path: "/api/auth/signup",
    method: "POST",
    body: { name, email, password },
  });
}

export async function forgotPasswordApi(email: string) {
  return apiRequest<{
    message: string;
    devPasswordResetToken?: string;
    devResetCode?: string;
  }>({
    path: "/api/auth/forgot-password",
    method: "POST",
    body: { email },
  });
}

export async function resetPasswordApi(token: string, newPassword: string) {
  return apiRequest<{
    message: string;
  }>({
    path: "/api/auth/reset-password",
    method: "POST",
    body: { token, newPassword },
  });
}

export async function verifyEmailApi(token: string) {
  return apiRequest<{ message: string }>({
    path: "/api/auth/verify-email",
    method: "POST",
    body: { token },
  });
}

export async function resendVerificationApi(email: string) {
  return apiRequest<{
    message: string;
    devEmailVerificationToken?: string;
  }>({
    path: "/api/auth/resend-verification",
    method: "POST",
    body: { email },
  });
}

export async function getMeApi() {
  return apiRequest<Record<string, unknown>>({
    path: "/api/auth/me",
    auth: true,
  });
}

export async function updateProfileApi(payload: Record<string, unknown>) {
  return apiRequest<Record<string, unknown>>({
    path: "/api/auth/profile",
    method: "PUT",
    auth: true,
    body: payload,
  });
}

export async function uploadAvatarApi(imageUri: string) {
  const preparedImage = await prepareCompressedImageUpload({
    uri: imageUri,
    name: `avatar-${Date.now()}.jpg`,
    maxWidth: 400,
    maxHeight: 400,
    compress: 0.6,
  });

  const fd = new FormData();
  fd.append("avatar", {
    uri: preparedImage.uri,
    name: preparedImage.name,
    type: "image/jpeg",
  } as unknown as Blob);

  return apiRequest<{
    avatar_url: string;
    originalSize: number;
    compressedSize: number;
    message: string;
  }>({
    path: "/api/auth/avatar",
    method: "POST",
    auth: true,
    body: fd,
  });
}

export async function enableTwoFactorApi(password: string) {
  return apiRequest<{ message: string }>({
    path: "/api/auth/2fa/enable",
    method: "POST",
    auth: true,
    body: { password },
  });
}

export async function disableTwoFactorApi(password: string) {
  return apiRequest<{ message: string }>({
    path: "/api/auth/2fa/disable",
    method: "POST",
    auth: true,
    body: { password },
  });
}

export async function getBooksApi(params?: Record<string, string | number | boolean | undefined>) {
  return apiRequest<{ books: Array<Record<string, unknown>> }>({
    path: "/api/books",
    params,
    auth: true,
  });
}

export async function createBookApi(payload: {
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
}, signal?: AbortSignal) {
  const fd = new FormData();
  fd.append("title", payload.title);
  fd.append("author", payload.author);
  fd.append("description", payload.description || "");
  fd.append("category", payload.category || "Fiction");
  fd.append("categories", JSON.stringify(payload.categories || [payload.category || "Fiction"]));
  fd.append("condition", payload.condition || "Good");
  fd.append("price", String(payload.price));
  fd.append("original_price", String(payload.original_price || payload.price));
  fd.append("negotiable", payload.negotiable ? "true" : "false");
  fd.append("is_softcopy", payload.is_softcopy ? "true" : "false");
  fd.append("pickup_location", payload.pickup_location || "");

  if (payload.imageUri) {
    const preparedImage = await prepareCompressedImageUpload({
      uri: payload.imageUri,
      name: `book-${Date.now()}.jpg`,
      maxWidth: 800,
      compress: 0.7,
    });
    fd.append("image", {
      uri: preparedImage.uri,
      name: preparedImage.name,
      type: "image/jpeg",
    } as unknown as Blob);
  }

  if (payload.pdfUri) {
    const preparedPdf = await prepareCompressedPdfUpload({
      uri: payload.pdfUri,
      name: `book-${Date.now()}.pdf`,
    });
    fd.append("pdf", {
      uri: preparedPdf.uri,
      name: preparedPdf.name,
      type: "application/pdf",
    } as unknown as Blob);
  }

  return apiRequest<Record<string, unknown>>({
    path: "/api/books",
    method: "POST",
    auth: true,
    body: fd,
    signal,
  });
}

export async function detectBookImageApi(imageUri: string, signal?: AbortSignal) {
  const preparedImage = await prepareCompressedImageUpload({
    uri: imageUri,
    name: `detect-${Date.now()}.jpg`,
    maxWidth: 800,
    compress: 0.7,
  });

  const fd = new FormData();
  fd.append("image", {
    uri: preparedImage.uri,
    name: preparedImage.name,
    type: "image/jpeg",
  } as unknown as Blob);

  return apiRequest<{
    isBook: boolean;
    confidence: number;
    reasons: string[];
    imageUrl?: string;
    originalSize?: number;
    compressedSize?: number;
    suggestedTitle?: string;
    message?: string;
  }>({
    path: "/api/books/detect",
    method: "POST",
    auth: true,
    body: fd,
    signal,
  });
}

type UpdateBookPayload = {
  title?: string;
  author?: string;
  price?: number;
  description?: string;
  condition?: string;
  status?: "active" | "sold";
  imageUri?: string;
  pdfUri?: string;
};

function isLocalAssetUri(uri: string) {
  return /^(file|content|ph|assets-library):/i.test(uri.trim());
}

function normalizePositiveSize(...values: Array<number | undefined>) {
  for (const value of values) {
    if (!Number.isFinite(value)) continue;
    const numeric = Number(value);
    if (numeric > 0) return Math.floor(numeric);
  }
  return undefined;
}

type PrepareImageUploadOptions = {
  uri: string;
  name: string;
  originalSize?: number;
  maxWidth?: number;
  maxHeight?: number;
  compress?: number;
};

async function prepareCompressedImageUpload(options: PrepareImageUploadOptions) {
  const uri = options.uri.trim();
  if (!uri) {
    throw new Error("Image URI is required.");
  }
  if (!isLocalAssetUri(uri)) {
    return {
      uri,
      name: options.name,
      originalSize: normalizePositiveSize(options.originalSize),
      compressedSize: undefined as number | undefined,
    };
  }

  const optimizedImage = await optimizeImageForUpload({
    uri,
    originalSize: options.originalSize,
    maxWidth: options.maxWidth,
    maxHeight: options.maxHeight,
    compress: options.compress,
    name: options.name,
  });

  return {
    uri: optimizedImage.uri,
    name: optimizedImage.name || options.name,
    originalSize: normalizePositiveSize(optimizedImage.originalSize, options.originalSize),
    compressedSize: normalizePositiveSize(optimizedImage.compressedSize),
  };
}

type PreparePdfUploadOptions = {
  uri: string;
  name: string;
};

async function prepareCompressedPdfUpload(options: PreparePdfUploadOptions) {
  const uri = options.uri.trim();
  if (!uri) {
    throw new Error("PDF URI is required.");
  }
  if (!isLocalAssetUri(uri)) {
    return { uri, name: options.name };
  }

  const optimizedPdf = await optimizePdfForUpload({
    uri,
    name: options.name,
    strict: true,
  });

  return {
    uri: optimizedPdf.uri,
    name: optimizedPdf.name || options.name,
  };
}

export async function updateBookApi(bookId: string, payload: UpdateBookPayload) {
  const imageUri = (payload.imageUri || "").trim();
  const pdfUri = (payload.pdfUri || "").trim();
  const hasUploadFile = Boolean(
    (imageUri && isLocalAssetUri(imageUri)) || (pdfUri && isLocalAssetUri(pdfUri)),
  );

  if (hasUploadFile) {
    const fd = new FormData();
    if (payload.title !== undefined) fd.append("title", payload.title);
    if (payload.author !== undefined) fd.append("author", payload.author);
    if (payload.price !== undefined) fd.append("price", String(payload.price));
    if (payload.description !== undefined) fd.append("description", payload.description);
    if (payload.condition !== undefined) fd.append("condition", payload.condition);
    if (payload.status !== undefined) fd.append("status", payload.status);

    if (imageUri && isLocalAssetUri(imageUri)) {
      const preparedImage = await prepareCompressedImageUpload({
        uri: imageUri,
        name: `book-update-${Date.now()}.jpg`,
        maxWidth: 800,
        compress: 0.7,
      });
      fd.append("image", {
        uri: preparedImage.uri,
        name: preparedImage.name,
        type: "image/jpeg",
      } as unknown as Blob);
    }

    if (pdfUri && isLocalAssetUri(pdfUri)) {
      const preparedPdf = await prepareCompressedPdfUpload({
        uri: pdfUri,
        name: `book-update-${Date.now()}.pdf`,
      });
      fd.append("pdf", {
        uri: preparedPdf.uri,
        name: preparedPdf.name,
        type: "application/pdf",
      } as unknown as Blob);
    }

    return apiRequest<Record<string, unknown>>({
      path: `/api/books/${bookId}`,
      method: "PUT",
      auth: true,
      body: fd,
    });
  }

  return apiRequest<Record<string, unknown>>({
    path: `/api/books/${bookId}`,
    method: "PUT",
    auth: true,
    body: payload,
  });
}

export async function getCartApi() {
  return apiRequest<{
    items: Array<{ book_id: string; quantity: number }>;
  }>({
    path: "/api/cart",
    auth: true,
  });
}

export async function addToCartApi(bookId: string) {
  return apiRequest<Record<string, unknown>>({
    path: "/api/cart",
    method: "POST",
    auth: true,
    body: { bookId },
  });
}

export async function removeFromCartApi(bookId: string) {
  return apiRequest<Record<string, unknown>>({
    path: `/api/cart/${bookId}`,
    method: "DELETE",
    auth: true,
  });
}

export async function clearCartApi() {
  return apiRequest<Record<string, unknown>>({
    path: "/api/cart",
    method: "DELETE",
    auth: true,
  });
}

export async function placeOrderApi(paymentMethod: "esewa" | "khalti") {
  return apiRequest<{
    orders: Array<{ id: string; orderNumber?: string; paymentReference?: string }>;
    total: number;
    paymentRequired?: boolean;
    message: string;
  }>({
    path: "/api/orders",
    method: "POST",
    auth: true,
    body: { paymentMethod },
  });
}

export async function cancelOrderApi(orderId: string) {
  return apiRequest<{ message: string }>({
    path: `/api/orders/${orderId}/cancel`,
    method: "POST",
    auth: true,
  });
}

export async function validateCouponApi(code: string) {
  return apiRequest<{
    id: string;
    code: string;
    discount_type: "percentage" | "fixed";
    discount_value: number;
  }>({
    path: "/api/coupons/validate",
    method: "POST",
    auth: true,
    body: { code },
  });
}

export async function initiateEsewaPaymentApi(
  orderId: string,
  successUrl: string,
  failureUrl: string,
) {
  return apiRequest<{
    orderId: string;
    orderNumber: string;
    paymentMethod: "esewa";
    totalAmount: number;
    checkoutUrl: string;
    paymentUrl: string;
    fields: Record<string, string>;
  }>({
    path: "/api/payments/esewa/initiate",
    method: "POST",
    auth: true,
    body: { orderId, successUrl, failureUrl },
  });
}

export async function initiateKhaltiPaymentApi(
  orderId: string,
  returnUrl: string,
  websiteUrl: string,
) {
  return apiRequest<{
    orderId: string;
    orderNumber: string;
    paymentMethod: "khalti";
    pidx: string;
    paymentUrl: string;
    expiresAt?: string;
  }>({
    path: "/api/payments/khalti/initiate",
    method: "POST",
    auth: true,
    body: { orderId, returnUrl, websiteUrl },
  });
}

export async function verifyPaymentApi(payload: {
  orderId: string;
  transactionUuid?: string;
  pidx?: string;
}) {
  return apiRequest<{
    order: Record<string, unknown>;
  }>({
    path: "/api/payments/verify",
    method: "POST",
    auth: true,
    body: payload,
  });
}

export async function getOrderPaymentEventsApi(orderId: string) {
  return apiRequest<{
    orderId: string;
    summary: { total: number; completed: number; failed: number; pending: number };
    events: Array<Record<string, unknown>>;
  }>({
    path: `/api/orders/${orderId}/payment-events`,
    auth: true,
  });
}

export async function getPaymentAuditApi(limit = 100) {
  return apiRequest<{
    summary: { total: number; completed: number; failed: number; pending: number };
    events: Array<Record<string, unknown>>;
  }>({
    path: "/api/payments/audit",
    auth: true,
    params: { limit },
  });
}

export async function reconcilePaymentsApi() {
  return apiRequest<{
    reconciled: number;
    results: Array<{ orderId: string; result: string }>;
  }>({
    path: "/api/payments/reconcile",
    method: "POST",
    auth: true,
    body: {},
  });
}

export async function getOrdersApi(type: "bought" | "sold" = "bought") {
  return apiRequest<{
    orders: Array<Record<string, unknown>>;
  }>({
    path: "/api/orders",
    params: { type, status: "all" },
    auth: true,
  });
}

export async function submitSellerReviewApi(payload: {
  userId: string;
  bookId?: string;
  rating: number;
  comment?: string;
}) {
  return apiRequest<{ message: string }>({
    path: "/api/reviews",
    method: "POST",
    auth: true,
    body: payload,
  });
}

export async function getSellerReviewsApi(userId: string) {
  return apiRequest<{
    reviews: Array<Record<string, unknown>>;
  }>({
    path: `/api/reviews/${userId}`,
    method: "GET",
  });
}

export async function updateSellerReviewApi(reviewId: string, payload: {
  rating: number;
  comment?: string;
}) {
  return apiRequest<{ message: string }>({
    path: `/api/reviews/${reviewId}`,
    method: "PUT",
    auth: true,
    body: payload,
  });
}

export async function deleteSellerReviewApi(reviewId: string) {
  return apiRequest<{ message: string }>({
    path: `/api/reviews/${reviewId}`,
    method: "DELETE",
    auth: true,
  });
}

export async function getChatsApi() {
  return apiRequest<{
    chats: Array<Record<string, unknown>>;
  }>({
    path: "/api/chats",
    auth: true,
  });
}

export async function getChatMessagesApi(
  chatId: string,
  options?: { limit?: number; before?: string },
) {
  return apiRequest<{
    messages: Array<Record<string, unknown>>;
    hasMore?: boolean;
  }>({
    path: `/api/chats/${chatId}/messages`,
    auth: true,
    params: {
      limit: options?.limit,
      before: options?.before,
    },
  });
}

export async function createChatApi(payload: {
  recipientId: string;
  bookId: string;
  message?: string;
}) {
  return apiRequest<{ chatId: string }>({
    path: "/api/chats",
    method: "POST",
    auth: true,
    body: payload,
  });
}

export async function sendChatMessageApi(
  chatId: string,
  payload: { content: string; type?: "text" | "image"; replyToMessageId?: string },
) {
  return apiRequest<Record<string, unknown>>({
    path: `/api/chats/${chatId}/messages`,
    method: "POST",
    auth: true,
    body: {
      content: payload.content,
      type: payload.type || "text",
      replyToMessageId: payload.replyToMessageId,
    },
  });
}

export async function sendChatImageApi(
  chatId: string,
  payload: { uri: string; name?: string; type?: string; file?: unknown; originalSize?: number; compressedSize?: number },
) {
  const cleanUri = (payload.uri || "").trim();
  const hasLocalUri = cleanUri.length > 0 && isLocalAssetUri(cleanUri);
  const preparedImage = hasLocalUri
    ? await prepareCompressedImageUpload({
      uri: cleanUri,
      name: payload.name || `chat-${Date.now()}.jpg`,
      originalSize: payload.originalSize,
      maxWidth: 1600,
      compress: 0.68,
    })
    : null;

  const fd = new FormData();
  if (preparedImage) {
    fd.append("image", {
      uri: preparedImage.uri,
      name: preparedImage.name || payload.name || `chat-${Date.now()}.jpg`,
      type: payload.type || "image/jpeg",
    } as any);
  } else if (payload.file) {
    fd.append("image", payload.file as any);
  } else {
    fd.append("image", {
      uri: cleanUri,
      name: payload.name || `chat-${Date.now()}.jpg`,
      type: payload.type || "image/jpeg",
    } as any);
  }

  const originalSize = normalizePositiveSize(payload.originalSize, preparedImage?.originalSize);
  const compressedSize = normalizePositiveSize(preparedImage?.compressedSize, payload.compressedSize);

  if (originalSize) {
    fd.append("originalSize", String(originalSize));
  }
  if (compressedSize) {
    fd.append("compressedSize", String(compressedSize));
  }

  return apiRequest<{
    id: string;
    imageUrl: string;
    originalSize?: number;
    compressedSize?: number;
    message: Record<string, unknown>;
  }>({
    path: `/api/chats/${chatId}/image`,
    method: "POST",
    auth: true,
    body: fd,
  });
}

export async function editChatMessageApi(chatId: string, messageId: string, content: string) {
  return apiRequest<Record<string, unknown>>({
    path: `/api/chats/${chatId}/messages/${messageId}`,
    method: "PUT",
    auth: true,
    body: { content },
  });
}

export async function deleteChatMessageApi(chatId: string, messageId: string) {
  return apiRequest<Record<string, unknown>>({
    path: `/api/chats/${chatId}/messages/${messageId}`,
    method: "DELETE",
    auth: true,
  });
}

export async function reactChatMessageApi(chatId: string, messageId: string, emoji: string) {
  return apiRequest<Record<string, unknown>>({
    path: `/api/chats/${chatId}/messages/${messageId}/reaction`,
    method: "POST",
    auth: true,
    body: { emoji },
  });
}

export async function forwardChatMessageApi(chatId: string, messageId: string, targetChatId: string) {
  return apiRequest<Record<string, unknown>>({
    path: `/api/chats/${chatId}/messages/${messageId}/forward`,
    method: "POST",
    auth: true,
    body: { targetChatId },
  });
}

export async function getNotificationsApi() {
  return apiRequest<{
    notifications: Array<Record<string, unknown>>;
    unreadCount: number;
  }>({
    path: "/api/notifications",
    auth: true,
  });
}

export async function markNotificationReadApi(notificationId: string) {
  return apiRequest<{ message: string }>({
    path: `/api/notifications/${notificationId}/read`,
    method: "PUT",
    auth: true,
    body: {},
  });
}

export async function markNotificationsReadAllApi() {
  return apiRequest<{ message: string }>({
    path: "/api/notifications/read-all",
    method: "PUT",
    auth: true,
    body: {},
  });
}

export async function registerPushTokenApi(token: string, platform?: string) {
  return apiRequest<{ message: string }>({
    path: "/api/notifications/push-token",
    method: "POST",
    auth: true,
    body: { token, platform },
  });
}

export async function sendSupportChatApi(message: string) {
  return apiRequest<{ success: boolean; answer: string; suggestions: string[] }>({
    path: "/api/support/chat",
    method: "POST",
    auth: false,
    body: { message },
  });
}

export async function updateLocationApi(payload: {
  latitude: number;
  longitude: number;
  locationName?: string;
}, signal?: AbortSignal) {
  return apiRequest<{ message: string }>({
    path: "/api/location",
    method: "PUT",
    auth: true,
    body: payload,
    signal,
  });
}

export async function submitReportApi(payload: {
  reportedUserId?: string;
  reportType: string;
  description?: string;
}) {
  return apiRequest<{ message: string }>({
    path: "/api/reports",
    method: "POST",
    auth: true,
    body: payload,
  });
}



export async function exportPrivacyDataApi() {
  return apiRequest<Record<string, unknown>>({
    path: "/api/privacy/export",
    auth: true,
  });
}

export async function deletePrivacyDataApi(password: string) {
  return apiRequest<{ message: string }>({
    path: "/api/privacy/delete",
    method: "POST",
    auth: true,
    body: { password },
  });
}

export async function getSecureItem(key: string): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    try {
      return await AsyncStorage.getItem(key);
    } catch {
      return null;
    }
  }
}

export async function setSecureItem(key: string, value: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(key, value);
  } catch {
    try {
      await AsyncStorage.setItem(key, value);
    } catch {
      // Ignore
    }
  }
}

export async function removeSecureItem(key: string): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(key);
  } catch {
    try {
      await AsyncStorage.removeItem(key);
    } catch {
      // Ignore
    }
  }
}

export async function getFavoritesApi() {
  return apiRequest<Array<Record<string, unknown>>>({
    path: '/api/favorites',
    method: 'GET',
    auth: true,
  });
}

export async function addFavoriteApi(bookId: string) {
  return apiRequest<{ message: string; id: string }>({
    path: '/api/favorites/' + bookId,
    method: 'POST',
    auth: true,
  });
}

export async function removeFavoriteApi(bookId: string) {
  return apiRequest<{ message: string }>({
    path: '/api/favorites/' + bookId,
    method: 'DELETE',
    auth: true,
  });
}

export async function getRecommendationsApi(limit?: number) {
  return apiRequest<{ books: Array<Record<string, unknown>> }>({
    path: "/api/books/recommendations",
    params: { limit },
    auth: true,
  });
}

export async function getSimilarBooksApi(bookId: string, limit?: number) {
  return apiRequest<{ books: Array<Record<string, unknown>> }>({
    path: `/api/books/${bookId}/similar`,
    params: { limit },
    auth: true,
  });
}

export async function postAnalyticsEventApi(payload: {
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
}) {
  return apiRequest<{ accepted: boolean }>({
    path: "/api/analytics/events",
    method: "POST",
    auth: true,
    body: payload,
  });
}

export async function postAnalyticsErrorApi(payload: {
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
}) {
  return apiRequest<{ accepted: boolean }>({
    path: "/api/analytics/errors",
    method: "POST",
    auth: true,
    body: payload,
  });
}

export async function postPerformanceMetricApi(payload: {
  sessionId: string;
  metricName: string;
  durationMs: number;
  screenName?: string;
  category?: string;
  context?: Record<string, unknown>;
  platform?: string;
  appVersion?: string;
}) {
  return apiRequest<{ accepted: boolean }>({
    path: "/api/analytics/performance",
    method: "POST",
    auth: true,
    body: payload,
  });
}
