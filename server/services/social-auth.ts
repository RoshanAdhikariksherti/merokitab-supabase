import crypto from "node:crypto";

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

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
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

async function verifyGoogle(input: SocialAuthInput): Promise<VerifiedSocialProfile> {
  if (!input.idToken) {
    if (canUseDevSocialFallback()) return buildDevProfile(input);
    throw new Error("Google idToken is required");
  }

  const tokenInfo = await fetchJson<GoogleTokenInfo>(
    `${GOOGLE_TOKENINFO_URL}?id_token=${encodeURIComponent(input.idToken)}`,
  );

  const email = normalizeEmail(tokenInfo.email);
  if (!email) throw new Error("Google account email is missing");
  if (tokenInfo.email_verified !== "true") throw new Error("Google email is not verified");

  const audiences = parseGoogleAudiences();
  if (audiences.length > 0 && tokenInfo.aud && !audiences.includes(tokenInfo.aud)) {
    throw new Error("Google token audience mismatch");
  }

  const providerUserId = tokenInfo.sub?.trim();
  if (!providerUserId) throw new Error("Google user id is missing");

  return {
    provider: "google",
    providerUserId,
    email,
    name: normalizeName(tokenInfo.name, input.name?.trim() || "Google User"),
    avatarUrl: typeof tokenInfo.picture === "string" ? tokenInfo.picture : undefined,
    verified: true,
  };
}

export async function verifySocialIdentity(input: SocialAuthInput): Promise<VerifiedSocialProfile> {
  if (input.provider !== "google") {
    throw new Error("Unsupported social provider");
  }
  return verifyGoogle(input);
}
