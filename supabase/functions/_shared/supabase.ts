// Shared Deno helpers for MeroKitab Edge Functions.
// Only the service key reaches PostgREST here, and only after the caller has been
// resolved against /auth/v1/user, so a client token can never widen its own access.

const EXTERNAL_TIMEOUT_MS = 15_000;

export function requiredEnv(name: string): string {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`${name} is not configured`);
  return value;
}

export function optionalEnv(name: string): string {
  return (Deno.env.get(name) || "").trim();
}

export function supabaseUrl(): string {
  return requiredEnv("SUPABASE_URL").replace(/\/+$/, "");
}

export function serviceKey(): string {
  return requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
}

export function serviceHeaders(extra: Record<string, string> = {}): HeadersInit {
  const key = serviceKey();
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
    ...extra,
  };
}

const CONFIGURED_ALLOWED_ORIGIN = optionalEnv("ALLOWED_ORIGIN");
const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": CONFIGURED_ALLOWED_ORIGIN || "*",
  ...(CONFIGURED_ALLOWED_ORIGIN && CONFIGURED_ALLOWED_ORIGIN !== "*" ? { Vary: "Origin" } : {}),
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-khalti-signature, x-signature",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

export function jsonResponse(payload: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS, ...headers },
  });
}

export function htmlResponse(html: string, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", ...CORS_HEADERS, ...headers },
  });
}

export function errorResponse(message: string, status = 400): Response {
  return jsonResponse({ error: message }, status);
}

export function preflight(): Response {
  return new Response("ok", { status: 200, headers: CORS_HEADERS });
}

/**
 * Path segments after the function slug. Hosted deployments deliver the pathname without
 * the /functions/v1 prefix (local `supabase functions serve` keeps it), so the slug itself
 * is the anchor and both shapes resolve the same way.
 */
export function routePath(req: Request, slug: string): string[] {
  const segments = new URL(req.url).pathname.split("/").filter(Boolean);
  const index = segments.lastIndexOf(slug);
  return index >= 0 ? segments.slice(index + 1) : segments;
}

/**
 * Does this bearer token hold service-role rights? A project can have several valid service
 * keys, so the injected SUPABASE_SERVICE_ROLE_KEY is only a fast path. The decision is
 * delegated to PostgREST: mk_is_service_role() reads the role claim of the token it is called
 * with, and PostgREST derives that claim from the verified JWT, so anon and authenticated
 * tokens resolve to false. Function grants are not usable as an oracle on this project — its
 * default privileges hand EXECUTE to every role, which is what migration 012 had to close.
 */
export async function hasServiceAccess(token: string): Promise<boolean> {
  if (!token) return false;
  if (token === serviceKey()) return true;
  try {
    const res = await fetch(`${supabaseUrl()}/rest/v1/rpc/mk_is_service_role`, {
      method: "POST",
      headers: { apikey: token, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    if (!res.ok) return false;
    return (await res.json()) === true;
  } catch {
    return false;
  }
}

/** Resolve a caller's user id from their Supabase access token. */
export async function authenticateUser(req: Request): Promise<{ userId: string; token: string } | null> {
  const header = req.headers.get("authorization") || "";
  const token = header.replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;
  try {
    const res = await fetch(`${supabaseUrl()}/auth/v1/user`, {
      headers: { apikey: serviceKey(), Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const user = (await res.json()) as { id?: string };
    return user?.id ? { userId: user.id, token } : null;
  } catch {
    return null;
  }
}

export async function callRpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  return postRpc<T>(name, args, serviceKey());
}

/**
 * Runs a SECURITY DEFINER RPC with the caller's own JWT, so auth.uid() inside the
 * function is that user and the function's own permission check still applies.
 */
export async function callRpcAsUser<T>(name: string, args: Record<string, unknown>, userToken: string): Promise<T> {
  return postRpc<T>(name, args, userToken);
}

/** Carries the upstream HTTP status so a function can replay it instead of flattening everything to 400. */
export class UpstreamError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "UpstreamError";
    this.status = status;
  }
}

async function postRpc<T>(name: string, args: Record<string, unknown>, token: string): Promise<T> {
  const res = await fetch(`${supabaseUrl()}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: serviceKey(), Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  const payload = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const message = (payload && (payload.message || payload.error)) || `rpc ${name} failed`;
    throw new UpstreamError(message, res.status);
  }
  return payload as T;
}

/** Path segments are checked before an asset reference is sent to the media provider. */
export function safeObjectSegments(path: string): string[] | null {
  if (!path) return null;
  if (path.includes("\\") || /[\u0000-\u001F\u007F]/.test(path)) return null;
  const segments = path.split("/");
  if (!segments.length || segments.length > 24) return null;
  for (const segment of segments) {
    if (!segment || segment === "." || segment === ".." || segment.length > 200) return null;
  }
  return segments;
}

/** Single-row PostgREST select with the service key; filters are already RLS-equivalent. */
export async function selectRow<T>(table: string, query: string): Promise<T | null> {
  const res = await fetch(`${supabaseUrl()}/rest/v1/${table}?${query}`, {
    headers: serviceHeaders({ Accept: "application/json" }),
  });
  if (!res.ok) return null;
  const rows = (await res.json()) as T[];
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

export async function selectRows<T>(table: string, query: string): Promise<T[]> {
  const res = await fetch(`${supabaseUrl()}/rest/v1/${table}?${query}`, {
    headers: serviceHeaders({ Accept: "application/json" }),
  });
  if (!res.ok) return [];
  const rows = (await res.json()) as T[];
  return Array.isArray(rows) ? rows : [];
}

export async function patchRow<T>(table: string, query: string, body: Record<string, unknown>): Promise<T | null> {
  const res = await fetch(`${supabaseUrl()}/rest/v1/${table}?${query}`, {
    method: "PATCH",
    headers: serviceHeaders({ Prefer: "return=representation" }),
    body: JSON.stringify(body),
  });
  if (!res.ok) return null;
  const rows = (await res.json()) as T[];
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

export async function insertRow<T>(table: string, body: Record<string, unknown>): Promise<T | null> {
  const res = await fetch(`${supabaseUrl()}/rest/v1/${table}`, {
    method: "POST",
    headers: serviceHeaders({ Prefer: "return=representation" }),
    body: JSON.stringify(body),
  });
  if (!res.ok) return null;
  const rows = (await res.json()) as T[];
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

export async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(EXTERNAL_TIMEOUT_MS) });
  const text = await response.text();
  const json = text ? (JSON.parse(text) as T) : ({} as T);
  if (!response.ok) throw new Error(`Provider request failed (${response.status})`);
  return json;
}

export function parseJsonSafe(value: unknown): Record<string, unknown> {
  if (typeof value !== "string" || !value.trim()) return {};
  try {
    return JSON.parse(value) as Record<string, unknown>;
  } catch {
    return {};
  }
}
