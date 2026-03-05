import Constants from "expo-constants";
import { Platform } from "react-native";

let healthyApiBaseUrl: string | null = null;

/**
 * Gets the base URL for the Express API server.
 * Priority:
 * 1) Previously healthy URL (cached from successful request)
 * 2) EXPO_PUBLIC_API_URL (explicit config — always preferred)
 * 3) Expo dev host (same LAN auto-detect)
 * 4) EXPO_PUBLIC_DOMAIN (fallback host or URL)
 * 5) Android emulator bridge (10.0.2.2)
 * 6) localhost fallback
 */
export function getApiUrl(): string {
  const [firstCandidate] = getApiUrlCandidates();
  return firstCandidate || "http://localhost:5000";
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
  const expoHostApiUrl = getExpoHostApiUrl();
  const configuredDomain = normalizeConfiguredUrl(process.env.EXPO_PUBLIC_DOMAIN);

  // 2) In dev: configured URL first, then expo host, then domain
  //    Configured URL is what the developer intentionally set — should be tried first
  push(configuredApiUrl);

  if (__DEV__ && expoHostApiUrl) {
    push(expoHostApiUrl);
  }

  if (configuredDomain) {
    push(configuredDomain);
  }

  if (!__DEV__ && expoHostApiUrl) {
    push(expoHostApiUrl);
  }

  // 3) Android emulator bridge
  if (Platform.OS === "android") {
    push("http://10.0.2.2:5000");
  }

  // 4) Final fallback
  push("http://localhost:5000");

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

  // Preserve explicit http:// scheme — critical for local dev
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
