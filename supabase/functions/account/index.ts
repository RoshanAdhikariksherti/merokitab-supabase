// Account Edge Function — operations that must never be client-direct.
// Deleting an account needs the GoTrue admin API, and a password re-entry check
// is the only gate the legacy API had, so the password is verified by signing in
// server-side; the resulting session tokens are dropped, never returned or logged.
import {
  authenticateUser,
  callRpc,
  errorResponse,
  jsonResponse,
  preflight,
  routePath,
  serviceHeaders,
  serviceKey,
  supabaseUrl,
} from "../_shared/supabase.ts";

interface AuthUserRecord {
  email?: string;
  phone?: string;
  app_metadata?: { provider?: string; providers?: unknown };
  identities?: Array<{ provider?: string }>;
}

async function readAuthUser(userId: string): Promise<AuthUserRecord | null> {
  const res = await fetch(`${supabaseUrl()}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
    headers: serviceHeaders(),
  });
  if (!res.ok) return null;
  return (await res.json()) as AuthUserRecord;
}

function hasEmailPasswordProvider(account: AuthUserRecord | null): boolean {
  if (!account) return false;
  const providers = Array.isArray(account.app_metadata?.providers)
    ? account.app_metadata.providers.map((p) => String(p).toLowerCase())
    : [];
  if (providers.includes("email")) return true;
  if (typeof account.app_metadata?.provider === "string" && account.app_metadata.provider.toLowerCase() === "email") {
    return true;
  }
  if (Array.isArray(account.identities) && account.identities.some((id) => String(id?.provider || "").toLowerCase() === "email")) {
    return true;
  }
  return false;
}

async function verifyPassword(email: string, password: string) {
  const res = await fetch(`${supabaseUrl()}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: serviceKey(), "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  // The session this returns is intentionally discarded.
  await res.text().catch(() => "");
  return res.ok;
}

async function handleDelete(req: Request) {
  const auth = await authenticateUser(req);
  if (!auth) return errorResponse("Unauthorized", 401);

  const body = (await req.json().catch(() => ({}))) as { password?: string; confirmation?: string };
  const password = String(body.password || "");
  const confirmation = String(body.confirmation || "").trim().toUpperCase();

  // GoTrue rate-limits sign-in per IP; this endpoint would otherwise be a second, unlimited
  // password oracle for anyone holding a stolen access token.
  const allowed = await callRpc<boolean>("mk_rate_limit_allow", {
    p_bucket: `account-delete:${auth.userId}`,
    p_limit: 5,
    p_window_seconds: 900,
  }).catch(() => false);
  if (allowed !== true) {
    return errorResponse("Too many attempts. Please try again later.", 429);
  }

  const account = await readAuthUser(auth.userId);
  if (!account) return errorResponse("Account not found", 404);

  const email = (account.email || "").trim();
  const usesPassword = hasEmailPasswordProvider(account) && Boolean(email);

  if (usesPassword) {
    if (!password) return errorResponse("Password is required to delete your account");
    if (!(await verifyPassword(email, password))) {
      return errorResponse("Password is incorrect");
    }
  } else {
    // OAuth / social-login (e.g. Google) and passwordless accounts cannot verify a password.
    // Require an explicit typed confirmation ("DELETE") alongside the live verified Bearer token.
    const typedConfirm = confirmation || password.trim().toUpperCase();
    if (typedConfirm !== "DELETE") {
      return errorResponse("Type DELETE to confirm deleting your account.");
    }
  }

  const purge = await callRpc<Record<string, number>>("mk_purge_account", { p_user_id: auth.userId });

  const res = await fetch(`${supabaseUrl()}/auth/v1/admin/users/${encodeURIComponent(auth.userId)}`, {
    method: "DELETE",
    headers: serviceHeaders(),
  });
  if (!res.ok) return errorResponse("Unable to delete the account", 500);

  return jsonResponse({ message: "Your data has been removed.", purged: purge });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return preflight();

  const segment = routePath(req, "account");

  try {
    if (segment[0] === "delete") return await handleDelete(req);
    return errorResponse("Unknown account route", 404);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Account request failed";
    return jsonResponse({ error: message }, 400);
  }
});
