import { createURL } from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { supabase } from "@/lib/supabase";

// Auth primitives over Supabase Auth. The screens and AppContext keep their own validation,
// funnel tracking and navigation; this module only replaces the HTTP calls in lib/mobile-api.ts.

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
  const { error } = await supabase.auth.signOut();
  return error ? { ok: false, reason: "unknown", message: error.message } : { ok: true };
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

export async function updateProfile(attributes: Record<string, unknown>): Promise<AuthResult> {
  const { error } = await supabase.from("users").update(attributes).eq("id", await getCurrentUserId());
  if (error) return { ok: false, reason: "unknown", message: error.message };
  return { ok: true };
}

/**
 * PKCE browser flow for Google. Returns the URL the caller must open; the code comes back on
 * the deep link and is finished by completeOAuth(). Replaces POST /api/auth/social and the
 * google-proxy workaround in server/routes/auth.ts:492.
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
