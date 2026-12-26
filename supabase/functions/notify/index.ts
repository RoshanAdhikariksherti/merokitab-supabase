// Notify Edge Function — drains push_jobs and sends FCM HTTP v1 messages.
//
// The queue rows only carry ids. Every title/body/token is re-read here through
// mk_push_payload, so a client that managed to insert a job could not dictate the
// notification text or pick a recipient.
import crypto from "node:crypto";
import {
  callRpc,
  errorResponse,
  fetchJson,
  hasServiceAccess,
  jsonResponse,
  optionalEnv,
  patchRow,
  preflight,
  selectRows,
} from "../_shared/supabase.ts";

type JobRow = { id: string; kind: string; payload: Record<string, unknown>; attempts: number };
type PushTokenEntry = string | { token?: string; userId?: string } | null | undefined;
type PushRecipient = { token: string; userId: string };
type PushPayload = { title?: string; body?: string; data?: Record<string, string>; tokens?: PushTokenEntry[]; recipients?: number; skip?: boolean };

const TOKEN_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const MAX_JOBS_PER_RUN = 25;
const MAX_TOKENS_PER_JOB = 500;

let cachedToken: { value: string; expiresAt: number } | null = null;

function base64url(input: string) {
  return Buffer.from(input, "utf8").toString("base64url");
}

function readServiceAccount() {
  const direct = optionalEnv("FIREBASE_SERVICE_ACCOUNT_JSON");
  if (direct) return JSON.parse(direct) as { project_id?: string; client_email?: string; private_key?: string };
  const encoded = optionalEnv("FIREBASE_SERVICE_ACCOUNT_BASE64");
  if (!encoded) return null;
  const json = Buffer.from(encoded, "base64").toString("utf8");
  return JSON.parse(json) as { project_id?: string; client_email?: string; private_key?: string };
}

async function getAccessToken() {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
  const account = readServiceAccount();
  if (!account?.client_email || !account?.private_key) throw new Error("Firebase service account is not configured");

  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64url(JSON.stringify({
    iss: account.client_email,
    scope: TOKEN_SCOPE,
    aud: "https://oauth2.googleapis.com/token",
    exp: now + 3600,
    iat: now,
  }));
  const signingInput = `${header}.${claims}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(signingInput);
  const signature = signer.sign(account.private_key).toString("base64url");

  const token = await fetchJson<{ access_token?: string; expires_in?: number }>(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${signingInput}.${signature}`,
    }).toString(),
  });
  if (!token.access_token) throw new Error("Google did not return an access token");
  cachedToken = {
    value: token.access_token,
    expiresAt: Date.now() + Math.max(60, Number(token.expires_in || 3600) - 120) * 1000,
  };

  return cachedToken.value;
}

async function sendFcm(tokens: PushRecipient[], title: string, body: string, data: Record<string, string>): Promise<{ sent: number; skipped: boolean; reason?: string; unregistered: PushRecipient[] }> {
  const account = readServiceAccount();
  const projectId = account?.project_id || optionalEnv("FCM_PROJECT_ID");
  if (!projectId) return { sent: 0, skipped: true, reason: "push disabled: Firebase service account is not configured", unregistered: [] };

  const accessToken = await getAccessToken();
  const endpoint = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`;
  const results = await Promise.all(
    tokens.map(async (recipient) => {
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            message: {
              token: recipient.token,
              notification: { title, body },
              data,
              android: { priority: "high" },
            },
          }),
          signal: AbortSignal.timeout(10_000),
        });
        if (response.ok) return { sent: true, unregistered: null };
        const error = await response.json().catch(() => ({})) as {
          error?: { status?: string; details?: Array<{ type?: string; errorCode?: string }> };
        };
        const fcmError = error.error?.details?.find((detail) =>
          detail.type === "type.googleapis.com/google.firebase.fcm.v1.FcmError"
        );
        // A generic HTTP 404 can also mean a project/endpoint configuration issue.
        // Remove a stored device token only when FCM identifies that token as unregistered.
        const isUnregistered = fcmError?.errorCode === "UNREGISTERED";
        return { sent: false, unregistered: isUnregistered ? recipient : null };
      } catch {
        return { sent: false, unregistered: null };
      }
    }),
  );
  return {
    sent: results.filter((result) => result.sent).length,
    skipped: false,
    unregistered: results.flatMap((result) => result.unregistered ? [result.unregistered] : []),
  };
}

function timingSafeEqualString(a: string, b: string): boolean {
  if (!a || !b) return false;
  const aBuf = Buffer.from(a, "utf8");
  const bBuf = Buffer.from(b, "utf8");
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

async function authorized(req: Request) {
  const header = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  const cronSecret = optionalEnv("NOTIFY_CRON_SECRET");
  if (cronSecret && timingSafeEqualString(req.headers.get("x-notify-secret") || "", cronSecret)) return true;
  return hasServiceAccess(header);
}

function jobIdFor(kind: string, payload: Record<string, unknown>) {
  if (kind === "chat_message") return String(payload?.messageId || "");
  if (kind === "nearby_books") return String(payload?.bookId || "");
  if (kind === "order_placed") return String(payload?.orderId || "");
  return String(payload?.orderId || payload?.id || "");
}

/**
 * mk_push_payload returns recipients as `{token, userId}` objects so an invalid token can be
 * traced back to its owner; FCM only needs the token string.
 */
function tokenList(entries: PushTokenEntry[] | undefined): PushRecipient[] {
  const unique = new Map<string, PushRecipient>();
  for (const entry of entries || []) {
    const token = typeof entry === "string" ? entry : String(entry?.token || "");
    const normalized = token.trim();
    if (normalized && !unique.has(normalized)) {
      unique.set(normalized, {
        token: normalized,
        userId: typeof entry === "object" && entry ? String(entry.userId || "") : "",
      });
    }
  }
  return [...unique.values()].slice(0, MAX_TOKENS_PER_JOB);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return preflight();
  if (!(await authorized(req))) return errorResponse("Unauthorized", 401);

  try {
    const jobs = await selectRows<JobRow>(
      "push_jobs",
      `status=eq.pending&order=created_at.asc&limit=${MAX_JOBS_PER_RUN}&select=id,kind,payload,attempts`,
    );
    if (!jobs.length) return jsonResponse({ drained: 0, sent: 0 });

    let sent = 0;
    let skipped = 0;
    let failed = 0;

    for (const job of jobs) {
      try {
        const targetId = jobIdFor(job.kind, job.payload || {});
        if (!targetId) {
          // A job queued without its id can never hydrate, so retire it with the reason
          // instead of retrying it three times against a uuid cast.
          failed += 1;
          await patchRow("push_jobs", `id=eq.${job.id}`, {
            status: "failed",
            last_error: "job payload has no target id",
            processed_at: new Date().toISOString(),
            attempts: job.attempts + 1,
          });
          continue;
        }
        const hydrate = await callRpc<PushPayload>("mk_push_payload", {
          p_kind: job.kind,
          p_id: targetId,
        });

        const tokens = tokenList(hydrate?.tokens);
        if (hydrate?.skip || !tokens.length || !hydrate?.title) {
          skipped += 1;
          await patchRow("push_jobs", `id=eq.${job.id}`, { status: "done", processed_at: new Date().toISOString(), attempts: job.attempts + 1 });
          continue;
        }

        const result = await sendFcm(tokens, hydrate.title, hydrate.body || "", hydrate.data || {});
        for (const recipient of result.unregistered) {
          if (!recipient.userId) continue;
          const query = new URLSearchParams({
            id: `eq.${recipient.userId}`,
            push_token: `eq.${recipient.token}`,
          });
          // Clear only the exact token that failed. If the user registered a new device
          // token while FCM was responding, this conditional update leaves it intact.
          await patchRow("users", query.toString(), {
            push_token: "",
            push_token_updated_at: new Date().toISOString(),
          });
        }
        // Anything that reaches the delivery step and sends nothing is a failure, including a
        // missing Firebase config: push is silently disabled, and a cron run must say so.
        if (result.sent > 0) sent += result.sent;
        else failed += 1;
        await patchRow("push_jobs", `id=eq.${job.id}`, {
          status: result.sent > 0 ? "done" : "failed",
          last_error: result.sent > 0 ? "" : (result.reason || "no delivery"),
          processed_at: new Date().toISOString(),
          attempts: job.attempts + 1,
        });
      } catch (error) {
        failed += 1;
        await patchRow("push_jobs", `id=eq.${job.id}`, {
          status: job.attempts + 1 >= 3 ? "failed" : "pending",
          last_error: (error instanceof Error ? error.message : "notify error").slice(0, 400),
          attempts: job.attempts + 1,
        });
      }
    }

    return jsonResponse({ drained: jobs.length, sent, skipped, failed });
  } catch (error) {
    const message = error instanceof Error ? error.message : "notify failed";
    return jsonResponse({ error: message }, 500);
  }
});


