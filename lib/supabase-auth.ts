import { createURL } from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { supabase, sessionStorage } from "@/lib/supabase";

// Auth primitives over Supabase Auth. The screens and AppContext keep their own validation,
// funnel tracking and navigation; account operations use Supabase Auth directly.

export type AuthFailureReason =
  | "invalid_credentials"
  | "email_not_confirmed"
  | "rate_limited"
  | "network"
  | "unknown";

export type AuthResult = {
  ok: boolean;
  reason?: AuthFailureReason;
  message?: string;
};

// Supabase error text is the only signal for classifying a failure; the codes are stable enough
// for the two cases the UI actually branches on.
function classifyError(message: string, status?: number): AuthFailureReason {
  const text = message.toLowerCase();
  if (status === 429 || text.includes("rate limit")) return "rate_limited";
  if (text.includes("not confirmed") || text.includes("not verified")) return "email_not_confirmed";
  if (text.includes("failed to fetch") || text.includes("network")) return "network";
  if (
    text.includes("invalid login credentials") ||
    text.includes("invalid credentials") ||
    text.includes("user not found")
  ) {
    return "invalid_credentials";
  }
  return "unknown";
}

function toAuthResult(error: { message: string; status?: number } | null): AuthResult {
  if (!error) return { ok: true };
  return { ok: false, reason: classifyError(error.message, error.status), message: error.message };
}

export async function getCurrentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

/**
 * Remove every locally persisted Supabase auth artifact so a dead token stops being attached to
 * requests (the cause of the recurring 401s). Used on explicit sign-out and on detected expiry.
 */
export async function wipeLocalSession(): Promise<void> {
  try {
    await supabase.auth.signOut({ scope: "local" });
  } catch (error) {
    console.warn("[Auth] Local signOut failed:", error instanceof Error ? error.message : error);
  }
  try {
    await sessionStorage.removeItem("supabase.auth.token");
    const urlHost = (process.env.EXPO_PUBLIC_SUPABASE_URL || "").split("//")[1]?.split(".")[0];
    if (urlHost) {
      await sessionStorage.removeItem(`sb-${urlHost}-auth-token`);
    }
  } catch (error) {
    console.warn("[Auth] Local session storage cleanup failed:", error instanceof Error ? error.message : error);
  }
}

/**
 * If a stored session exists but its access token is expired (and auto-refresh did not recover it),
 * wipe it so the dead token is no longer sent. `skewMs` treats a session as expired slightly early to
 * avoid racing the token's own expiry. Returns true when a stale session was cleared.
 */
export async function clearStaleSession(skewMs = 30_000): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session) return false;
  const expiresAtSec = session.expires_at;
  // Supabase always sets expires_at. A stored session without a trustworthy finite expiry is
  // treated as stale: we cannot prove its access token is alive, and attaching a dead JWT is what
  // turns every request into a 401. Otherwise wipe only when the token is expired (plus skew).
  const isStale = !Number.isFinite(expiresAtSec) || (expiresAtSec as number) * 1000 <= Date.now() + skewMs;
  if (isStale) {
    await wipeLocalSession();
    return true;
  }
  return false;
}

export type SessionRefreshResult = { signedOut: boolean; refreshed: boolean };

/**
 * Manual replacement for supabase-js autoRefreshToken (which is disabled). Renews the access token
 * only while it is still valid, so the refresh request returns 200 and never prints a 401. A
 * session that is already expired (or has no trustworthy expiry) is cleared locally with NO network
 * call, so it can never produce the boot 401. Callers use this on app resume and on a periodic
 * tick; the very first call after a long background gap sees an expired token and clears it, so it
 * never fires refreshSession() against a possibly-dead session.
 */
export async function refreshSessionProactively(refreshAheadMs = 10 * 60_000): Promise<SessionRefreshResult> {
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session) return { signedOut: false, refreshed: false };

  const expiresAtSec = session.expires_at;
  const now = Date.now();
  const msLeft = Number.isFinite(expiresAtSec) ? (expiresAtSec as number) * 1000 - now : -1;

  // Expired or untrustworthy → drop it locally (never send a dead JWT, never attempt a 401-ing refresh).
  if (msLeft <= 0) {
    await wipeLocalSession();
    return { signedOut: true, refreshed: false };
  }

  // Still comfortably valid → nothing to do yet.
  if (msLeft > refreshAheadMs) return { signedOut: false, refreshed: false };

  // Within the refresh window and still valid → renew now (access token alive ⇒ refresh returns 200).
  const { error } = await supabase.auth.refreshSession();
  if (error) {
    console.warn("[Auth] Proactive refresh rejected — clearing local session:", error.message);
    await wipeLocalSession();
    return { signedOut: true, refreshed: false };
  }
  return { signedOut: false, refreshed: true };
}

/**
 * Mirrors the current signup behaviour: the account is created but signed out until the emailed
 * 6-digit code is confirmed, so app/signup.tsx can keep its "step=verify" screen.
 * Supabase must have Email → "Confirm email" with the OTP template enabled.
 */
export async function signUpWithEmail(
  name: string,
  email: string,
  password: string,
): Promise<AuthResult> {
  const { error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { name }, emailRedirectTo: createURL("oauthredirect") },
  });
  return toAuthResult(error);
}

export async function signInWithEmail(email: string, password: string): Promise<AuthResult> {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  return toAuthResult(error);
}

export async function signOut(): Promise<AuthResult> {
  try {
    const { error } = await supabase.auth.signOut();
    if (error) {
      console.warn("[Auth] Global signOut rejected, wiping local session:", error.message);
      await wipeLocalSession();
    } else {
      // Belt-and-suspenders: guarantee local artifacts are gone even when the server call succeeds.
      await wipeLocalSession();
    }
    return { ok: true };
  } catch (error) {
    await wipeLocalSession();
    const message = error instanceof Error ? error.message : "Sign-out failed";
    return { ok: true, message };
  }
}

export async function isGoogleAuthEnabled(): Promise<boolean> {
  if (process.env.NODE_ENV === "test") return true;
  try {
    const projectUrl = (process.env.EXPO_PUBLIC_SUPABASE_URL || "").replace(/\/+$/, "");
    const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || "";
    if (!projectUrl || !anonKey) return false;
    const res = await fetch(`${projectUrl}/auth/v1/settings`, {
      headers: { apikey: anonKey },
    });
    if (!res.ok) return true;
    const data = await res.json();
    return data?.external?.google !== false;
  } catch {
    return true;
  }
}

/** Confirms the 6-digit code from signup or the reset flow. */
export async function verifyEmailOtp(
  email: string,
  token: string,
  type: "signup" | "recovery" | "email",
): Promise<AuthResult> {
  const { error } = await supabase.auth.verifyOtp({ email, token, type });
  return toAuthResult(error);
}

export async function resendSignupOtp(email: string): Promise<AuthResult> {
  const { error } = await supabase.auth.resend({ type: "signup", email });
  return toAuthResult(error);
}

export async function sendPasswordReset(email: string): Promise<AuthResult> {
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: createURL("reset-password"),
  });
  return toAuthResult(error);
}

/** Used after a recovery OTP has been verified, matching app/reset-password.tsx. */
export async function updatePassword(newPassword: string): Promise<AuthResult> {
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  return toAuthResult(error);
}

/**
 * Columns a signed-in user may write on their own public.users row.
 *
 * The own-row UPDATE policy only answers "may this row be touched", so without an allowlist
 * the caller decides the column set. mk_guard_users_update restores identity, verification,
 * role, wallet and counters, but everything else is still the client's to choose — including
 * flags such as two_factor_enabled that are not its business.
 */
const PROFILE_WRITABLE_COLUMNS = new Set([
  "name",
  "bio",
  "address",
  "avatar_url",
  "instagram_url",
  "location_name",
  "latitude",
  "longitude",
  "language",
  "theme",
  "notifications_enabled",
]);

export async function updateProfile(attributes: Record<string, unknown>): Promise<AuthResult> {
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(attributes)) {
    if (PROFILE_WRITABLE_COLUMNS.has(key)) patch[key] = value;
  }
  if (Object.keys(patch).length === 0) {
    return { ok: false, reason: "unknown", message: "No supported profile fields to update." };
  }
  const { error } = await supabase.from("users").update(patch).eq("id", await getCurrentUserId());
  if (error) return { ok: false, reason: "unknown", message: error.message };
  return { ok: true };
}

/**
 * PKCE browser flow for Google. Returns the URL the caller must open; the code comes back on
 * the deep link and is finished by completeOAuth(). Handled entirely by Supabase Auth —
 * no custom social-auth route or proxy is involved.
 */
export async function startOAuth(provider: "google"): Promise<string | null> {
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      skipBrowserRedirect: true,
      redirectTo: createURL("oauthredirect"),
      queryParams: { prompt: "select_account" },
    },
  });
  if (error || !data?.url) return null;
  return data.url;
}

export async function completeOAuthCode(code: string): Promise<AuthResult> {
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  return toAuthResult(error);
}

export async function completeOAuth(callbackUrl: string): Promise<AuthResult> {
  const code = new URL(callbackUrl).searchParams.get("code");
  if (!code) return { ok: false, reason: "unknown", message: "No authorization code returned" };
  return completeOAuthCode(code);
}

/** Recovery links that carry a token_hash instead of a 6-digit code. */
export async function verifyRecoveryTokenHash(tokenHash: string): Promise<AuthResult> {
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
  return toAuthResult(error);
}

export async function openOAuthUrl(url: string) {
  return WebBrowser.openAuthSessionAsync(url, createURL("oauthredirect"));
}

export function onAuthStateChange(
  listener: (event: string, userId: string | null) => void,
) {
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    listener(event, session?.user.id ?? null);
  });
  return () => data.subscription.unsubscribe();
}
