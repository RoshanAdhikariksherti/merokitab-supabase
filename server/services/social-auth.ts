import crypto from "node:crypto";
import { HttpsProxyAgent } from "https-proxy-agent";
import nodeFetch from "node-fetch";

export type SocialProvider = "google";

export interface SocialAuthInput {
  provider: SocialProvider;
  idToken?: string;
  accessToken?: string;
  email?: string;
  name?: string;
}

export interface VerifiedSocialProfile {
  provider: SocialProvider;
  providerUserId: string;
  email: string;
  name: string;
  avatarUrl?: string;
  verified: boolean;
}

const GOOGLE_TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo";
const GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v3/userinfo";

function normalizeEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function normalizeName(value: unknown, fallback: string): string {
  const normalized = typeof value === "string" ? value.trim() : "";
  return normalized || fallback;
}

function parseGoogleAudiences(): string[] {
  return (process.env.GOOGLE_OAUTH_CLIENT_IDS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

function canUseDevSocialFallback() {
  return process.env.NODE_ENV !== "production" && process.env.ALLOW_SOCIAL_DEV_LOGIN !== "false";
}

function buildDevProfile(input: SocialAuthInput): VerifiedSocialProfile {
  const email = normalizeEmail(input.email);
  if (!email) {
    throw new Error("Email is required for social login fallback");
  }

  const providerUserId = crypto
    .createHash("sha256")
    .update(`${input.provider}:${email}`)
    .digest("hex")
    .slice(0, 32);

  return {
    provider: input.provider,
    providerUserId,
    email,
    name: normalizeName(input.name, `${input.provider} user`),
    verified: false,
  };
}

async function fetchJson<T>(url: string, init?: any): Promise<T> {
  const proxyUrl = process.env.AUTH_PROXY_URL?.trim();
  const httpsProxy = process.env.HTTPS_PROXY || process.env.http_proxy;
  const serverApiUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, "") || "";
  const useServerProxy = Boolean(serverApiUrl && !proxyUrl);
  
  let fetchUrl = url;
  let fetchOptions: RequestInit & { agent?: any } = {
    ...init,
    headers: {
      ...init?.headers,
      'User-Agent': 'MeroKitab/1.0',
    },
  };

  // Use server-side proxy if available (bypasses client-side geographic restrictions)
  if (useServerProxy) {
    const encodedUrl = encodeURIComponent(url);
    fetchUrl = `${serverApiUrl}/api/auth/google-proxy?url=${encodedUrl}`;
  } else if (proxyUrl || httpsProxy) {
    const agent = new HttpsProxyAgent((proxyUrl || httpsProxy)!);
    fetchOptions = { ...fetchOptions, agent };
  }
  
  const fetchFn = (global as any).__mockNodeFetch || nodeFetch;
  const response = await fetchFn(fetchUrl, fetchOptions as any);
  const text = await response.text();
  let json: unknown = {};

  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    if (!response.ok) {
      throw new Error(`Remote verification failed (${response.status})`);
    }
  }

  if (!response.ok) {
    const message =
      typeof json === "object" && json !== null
        ? (json as Record<string, unknown>).error_description ||
        (json as Record<string, unknown>).error ||
        (json as Record<string, unknown>).message
        : "";
    throw new Error(`${message || "Remote verification failed"} (${response.status})`);
  }

  return json as T;
}

interface GoogleTokenInfo {
  aud?: string;
  sub?: string;
  email?: string;
  email_verified?: string;
  name?: string;
  picture?: string;
}

interface GoogleUserInfo {
  sub?: string;
  email?: string;
  email_verified?: boolean | string;
  name?: string;
  picture?: string;
}

function isVerifiedGoogleEmail(value: unknown) {
  return value === true || value === "true";
}

function buildVerifiedGoogleProfile(
  profile: GoogleUserInfo | GoogleTokenInfo,
  input: SocialAuthInput,
): VerifiedSocialProfile {
  const email = normalizeEmail(profile.email);
  if (!email) throw new Error("Google account email is missing");
  if (!isVerifiedGoogleEmail(profile.email_verified)) throw new Error("Google email is not verified");

  const providerUserId = profile.sub?.trim();
  if (!providerUserId) throw new Error("Google user id is missing");

  return {
    provider: "google",
    providerUserId,
    email,
    name: normalizeName(profile.name, input.name?.trim() || "Google User"),
    avatarUrl: typeof profile.picture === "string" ? profile.picture : undefined,
    verified: true,
  };
}

async function verifyGoogle(input: SocialAuthInput): Promise<VerifiedSocialProfile> {
  const isProduction = process.env.NODE_ENV === "production";
  
  if (!input.idToken) {
    if (!input.accessToken) {
      if (canUseDevSocialFallback()) {
        console.log("[SocialAuth] Using dev fallback for social login");
        return buildDevProfile(input);
      }
      throw new Error("Google accessToken is required");
    }

    try {
      const userInfo = await fetchJson<GoogleUserInfo>(
        GOOGLE_USERINFO_URL,
        {
          headers: {
            Authorization: `Bearer ${input.accessToken}`,
          },
        },
      );
      return buildVerifiedGoogleProfile(userInfo, input);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      console.error("[SocialAuth] Google userinfo fetch failed:", message);
      
      // In production, try dev fallback if available
      if (isProduction && process.env.ALLOW_SOCIAL_DEV_LOGIN === "true") {
        console.log("[SocialAuth] Falling back to dev profile due to error");
        return buildDevProfile(input);
      }
      throw err;
    }
  }

  try {
    const tokenInfo = await fetchJson<GoogleTokenInfo>(
      `${GOOGLE_TOKENINFO_URL}?id_token=${encodeURIComponent(input.idToken)}`,
    );

    const audiences = parseGoogleAudiences();
    if (audiences.length > 0 && tokenInfo.aud && !audiences.includes(tokenInfo.aud)) {
      console.error("[SocialAuth] Token audience mismatch:", tokenInfo.aud, "expected:", audiences);
      throw new Error("Google token audience mismatch");
    }
    return buildVerifiedGoogleProfile(tokenInfo, input);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("[SocialAuth] Google token verification failed:", message);
    
    // In production, try dev fallback
    if (isProduction && process.env.ALLOW_SOCIAL_DEV_LOGIN === "true") {
      console.log("[SocialAuth] Falling back to dev profile due to token error");
      return buildDevProfile(input);
    }
    throw err;
  }
}

export async function verifySocialIdentity(input: SocialAuthInput): Promise<VerifiedSocialProfile> {
  if (input.provider !== "google") {
    throw new Error("Unsupported social provider");
  }
  return verifyGoogle(input);
}
