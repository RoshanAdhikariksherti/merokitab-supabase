import Constants from "expo-constants";
import { Platform } from "react-native";

let healthyApiBaseUrl: string | null = null;
const DEFAULT_REMOTE_API_URL = "https://merokitab.onrender.com";

function shouldUseLocalFallbacks() {
  return process.env.EXPO_PUBLIC_ENABLE_LOCAL_API_FALLBACK === "true";
}

/**
 * Gets the base URL for the Express API server.
 * Priority:
 * 1) Previously healthy URL (cached from successful request)
 * 2) EXPO_PUBLIC_API_URL (explicit config)
 * 3) Default remote production API (Render)
 * 4) EXPO_PUBLIC_DOMAIN (fallback host or URL)
 * 5) Optional local fallbacks (when explicitly enabled)
 */
export function getApiUrl(): string {
  const [firstCandidate] = getApiUrlCandidates();
  return firstCandidate || DEFAULT_REMOTE_API_URL;
}

export function getApiUrlCandidates(): string[] {
  const seen = new Set<string>();
  const candidates: string[] = [];

  const push = (url: string | null | undefined) => {
    if (!url) return;
    const normalized = url.replace(/\/+$/, "");
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    candidates.push(normalized);
  };

  // 1) Previously healthy URL gets top priority
  if (healthyApiBaseUrl) {
    push(healthyApiBaseUrl);
  }

  const configuredApiUrl = normalizeConfiguredUrl(process.env.EXPO_PUBLIC_API_URL);
  const defaultRemoteApiUrl = normalizeConfiguredUrl(DEFAULT_REMOTE_API_URL);
  const configuredDomain = normalizeConfiguredUrl(process.env.EXPO_PUBLIC_DOMAIN);

  // Prefer explicit config first, then hosted API default.
  push(configuredApiUrl);
  push(defaultRemoteApiUrl);
  push(configuredDomain);

  // Local development fallbacks are opt-in to avoid accidental
  // auth/fetch failures when backend is hosted remotely.
  if (shouldUseLocalFallbacks()) {
    const expoHostApiUrl = getExpoHostApiUrl();
    if (expoHostApiUrl) {
      push(expoHostApiUrl);
    }

    if (Platform.OS === "android") {
      push("http://10.0.2.2:5000");
    }

    push("http://localhost:5000");
  }

  return candidates;
}

export function markApiBaseUrlHealthy(baseUrl: string) {
  const normalized = baseUrl.replace(/\/+$/, "");
  if (normalized) {
    healthyApiBaseUrl = normalized;
  }
}

/**
 * Normalize a configured URL value:
 * - Preserves existing scheme (http:// or https://)
 * - Only adds https:// if no scheme is present
 * - Strips trailing /api path to keep base URL clean
 */
function normalizeConfiguredUrl(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;

  // Preserve explicit http:// scheme - critical for local dev
  const hasScheme = /^https?:\/\//i.test(trimmed);
  const withScheme = hasScheme ? trimmed : `https://${trimmed}`;

  try {
    const parsed = new URL(withScheme);
    const normalizedPath = parsed.pathname.replace(/\/+$/, "");
    // Accept values like https://host/api but keep API base at host root
    const pathWithoutApi = normalizedPath === "/api" ? "" : normalizedPath;
    return `${parsed.origin}${pathWithoutApi}`;
  } catch {
    return withScheme.replace(/\/+$/, "");
  }
}

function getExpoHostApiUrl(): string | null {
  const hostUri = Constants.expoConfig?.hostUri;
  if (!hostUri) return null;

  const host = hostUri.split(":")[0]?.trim();
  if (!host) return null;
  return `http://${host}:5000`;
}
