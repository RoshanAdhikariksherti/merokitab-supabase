#!/usr/bin/env node
/*
 * migrate-storage-to-cloudinary.js
 * ------------------------------------------------------------------
 * One-time (but safe to re-run) backfill that moves any file still
 * physically stored in Supabase Storage (or an old legacy-hosted URL) into
 * Cloudinary, then rewrites the database column to the Cloudinary
 * relative path the app resolves at read time (see lib/media.ts).
 *
 * It runs SERVER-SIDE ONLY with the service-role key. It is NEVER
 * imported by the app.
 *
 * Safety guarantees (required by the project brief):
 *   - DRY-RUN by default. Nothing is uploaded or written unless you pass --apply.
 *   - Idempotent: rows already pointing at Cloudinary (or already present in
 *     Cloudinary by public_id) are skipped, so re-running is harmless.
 *   - Retries transient network failures with backoff.
 *   - NEVER deletes anything from Supabase Storage or Cloudinary.
 *     Removing the now-empty buckets is a separate, documented manual step.
 *   - Emits a failure report (console + optional JSON file) at the end.
 *
 * Usage:
 *   node scripts/migrate-storage-to-cloudinary.js                 # dry run, all tables
 *   node scripts/migrate-storage-to-cloudinary.js --apply         # actually migrate
 *   node scripts/migrate-storage-to-cloudinary.js --table=books   # limit to one table
 *   node scripts/migrate-storage-to-cloudinary.js --limit=50      # cap rows per column
 *   node scripts/migrate-storage-to-cloudinary.js --report=out.json
 *
 * Required environment (server-side, never in the app bundle):
 *   SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY
 *   CLOUDINARY_CLOUD_NAME
 *   CLOUDINARY_API_KEY
 *   CLOUDINARY_API_SECRET
 */

const crypto = require("node:crypto");

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME || "";
const API_KEY = process.env.CLOUDINARY_API_KEY || "";
const API_SECRET = process.env.CLOUDINARY_API_SECRET || "";

// Must stay in sync with folderGroupFor() in lib/cloudinary.ts and
// supabase/functions/_shared/cloudinary.ts so the public_id we create here is
// exactly the one the app resolves on read.
function folderGroupFor(bucket) {
  return bucket === "book-covers" || bucket === "avatars" ? "merokitab_media" : "merokitab_upload";
}

// Each scan target maps a DB column to the bucket/kind the app expects.
// `image` columns strip the extension from the public_id (Cloudinary image
// convention); `raw` columns keep the full path.
const SCAN_TARGETS = [
  { table: "books", column: "image_url", bucket: "book-covers", resourceType: "image", filter: null },
  { table: "books", column: "pdf_url", bucket: "softcopies", resourceType: "raw", filter: null },
  { table: "users", column: "avatar_url", bucket: "avatars", resourceType: "image", filter: null },
  // Chat images store their path in `content` when the row is an image message.
  { table: "messages", column: "content", bucket: "chat-media", resourceType: "image", filter: "message_type=eq.image" },
];

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

const argv = process.argv.slice(2);
const flags = {
  apply: argv.includes("--apply"),
  table: (argv.find((a) => a.startsWith("--table=")) || "").split("=")[1] || null,
  limit: Number((argv.find((a) => a.startsWith("--limit=")) || "").split("=")[1] || 0) || 0,
  report: (argv.find((a) => a.startsWith("--report=")) || "").split("=")[1] || null,
};

function requireEnv() {
  const missing = [];
  if (!SUPABASE_URL) missing.push("SUPABASE_URL");
  if (!SERVICE_KEY) missing.push("SUPABASE_SERVICE_ROLE_KEY");
  if (flags.apply) {
    if (!CLOUD_NAME) missing.push("CLOUDINARY_CLOUD_NAME");
    if (!API_KEY) missing.push("CLOUDINARY_API_KEY");
    if (!API_SECRET) missing.push("CLOUDINARY_API_SECRET");
  }
  if (missing.length) {
    console.error(`Missing required environment variables: ${missing.join(", ")}`);
    process.exit(1);
  }
}

// ---------------------------------------------------------------------------
// HTTP helpers (retry + backoff)
// ---------------------------------------------------------------------------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withRetry(fn, attempts = 3) {
  let lastErr;
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (i < attempts - 1) await sleep(400 * 2 ** i);
    }
  }
  throw lastErr;
}

function supaHeaders(extra = {}) {
  return { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json", ...extra };
}

// ---------------------------------------------------------------------------
// Supabase Storage download
// ---------------------------------------------------------------------------

function parseSupabaseUrl(value) {
  try {
    const url = new URL(value);
    if (!url.hostname.toLowerCase().includes("supabase")) return null;
    const match = url.pathname.match(/^\/storage\/v1\/object\/(?:public|authenticated|sign)\/([^/]+)\/(.+)$/);
    if (!match) return null;
    const bucket = decodeURIComponent(match[1]);
    const path = match[2].split("/").map(decodeURIComponent).join("/");
    return { bucket, path };
  } catch {
    return null;
  }
}

async function downloadFromSupabase(bucket, path, isPublicBucket) {
  const mode = isPublicBucket ? "public" : "object";
  // Public buckets: /storage/v1/object/public/<bucket>/<path>
  // Private buckets: /storage/v1/object/<bucket>/<path> with the service key.
  const suffix = isPublicBucket ? `object/public/${enc(bucket)}/${encPath(path)}` : `object/${enc(bucket)}/${encPath(path)}`;
  const res = await fetch(`${SUPABASE_URL}/storage/v1/${suffix}`, {
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
  });
  if (!res.ok) throw new Error(`Supabase download failed (${res.status}) for ${bucket}/${path}`);
  return Buffer.from(await res.arrayBuffer());
}

async function downloadGeneric(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status}) for ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

const enc = (s) => encodeURIComponent(s);
const encPath = (p) => p.split("/").map(encodeURIComponent).join("/");

// ---------------------------------------------------------------------------
// Cloudinary (server-side signed upload + existence check)
// ---------------------------------------------------------------------------

function signParams(params) {
  const source = Object.entries(params)
    .filter(([, v]) => v !== "")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  return crypto.createHash("sha1").update(`${source}${API_SECRET}`).digest("hex");
}

function publicIdFor(bucket, resourceType, path) {
  const resourcePath = resourceType === "image" ? path.replace(/\.[^/.]+$/, "") : path;
  return `${folderGroupFor(bucket)}/${resourcePath}`;
}

async function cloudinaryExists(publicId, resourceType) {
  const auth = Buffer.from(`${API_KEY}:${API_SECRET}`).toString("base64");
  const url = `${CLOUD_ADMIN_BASE}/resource/${resourceType}/${encPath(publicId)}`;
  const res = await fetch(url, { headers: { Authorization: `Basic ${auth}` } });
  if (res.status === 404) return false;
  if (!res.ok) throw new Error(`Cloudinary lookup failed (${res.status}) for ${publicId}`);
  return true;
}

const CLOUD_BASE = () => `https://api.cloudinary.com/v1_1/${CLOUD_NAME}`;
const CLOUD_ADMIN_BASE = () => `https://api.cloudinary.com/v1_1/${CLOUD_NAME}`;

async function uploadToCloudinary(buffer, publicId, resourceType, filename) {
  const deliveryType = resourceType === "raw" ? "authenticated" : "upload";
  const timestamp = Math.floor(Date.now() / 1000);
  const params = { overwrite: "false", public_id: publicId, timestamp: String(timestamp), type: deliveryType };
  const signature = signParams(params);

  const form = new FormData();
  form.append("file", new Blob([buffer]), filename);
  form.append("api_key", API_KEY);
  form.append("timestamp", String(timestamp));
  form.append("signature", signature);
  form.append("public_id", publicId);
  form.append("type", deliveryType);
  form.append("overwrite", "false");

  const res = await fetch(`${CLOUD_BASE()}/${resourceType}/upload`, { method: "POST", body: form });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.public_id) {
    throw new Error(`Cloudinary upload failed (${res.status}): ${json?.error?.message || "unknown"}`);
  }
  return json.secure_url;
}

// ---------------------------------------------------------------------------
// Classification
// ---------------------------------------------------------------------------

function isCloudinaryUrl(value) {
  return /https?:\/\/res\.cloudinary\.com\//i.test(value) || /https?:\/\/api\.cloudinary\.com\//i.test(value);
}

function isFullUrl(value) {
  return /^https?:\/\//i.test(value) || value.startsWith("//");
}

// The app stores a relative path (books/…, avatars/…, softcopies/…, chats/…).
// Those are already Cloudinary-addressed, so we treat them as migrated.
function looksLikeAppPath(value) {
  return /^(books|avatars|softcopies|chats)\//.test(value.replace(/^\/+/, ""));
}

// ---------------------------------------------------------------------------
// Row iteration via PostgREST
// ---------------------------------------------------------------------------

async function fetchRows(target) {
  const rows = [];
  const pageSize = 200;
  let from = 0;
  const baseFilter = target.filter ? `${target.filter}&` : "";
  for (;;) {
    const url =
      `${SUPABASE_URL}/rest/v1/${target.table}?select=id,${target.column}&` +
      `${baseFilter}${target.column}=not.is.null&${target.column}=neq.&` +
      `order=id.asc&limit=${pageSize}&offset=${from}`;
    const res = await fetch(url, { headers: supaHeaders({ Accept: "application/json", Range: `${from}-${from + pageSize - 1}` }) });
    if (!res.ok) throw new Error(`Read failed for ${target.table}.${target.column} (${res.status})`);
    const batch = await res.json();
    if (!Array.isArray(batch) || !batch.length) break;
    rows.push(...batch);
    if (batch.length < pageSize) break;
    from += pageSize;
    if (flags.limit && rows.length >= flags.limit) return rows.slice(0, flags.limit);
  }
  return flags.limit ? rows.slice(0, flags.limit) : rows;
}

async function updateRow(target, id, newValue) {
  const url = `${SUPABASE_URL}/rest/v1/${target.table}?id=eq.${enc(id)}`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: supaHeaders({ Prefer: "return=representation" }),
    body: JSON.stringify({ [target.column]: newValue }),
  });
  if (!res.ok) throw new Error(`Update failed for ${target.table}#${id} (${res.status})`);
}

// ---------------------------------------------------------------------------
// Per-row migration
// ---------------------------------------------------------------------------

function relativePathFor(target, rawValue) {
  // From a Supabase URL we already have {bucket, path}; the app's stored path is
  // exactly that bucket-relative path (e.g. books/<uid>/<file>.jpg).
  const parsed = parseSupabaseUrl(rawValue);
  if (parsed) return parsed.path;
  // Legacy hosted URL: fall back to the last meaningful path segment namespaced by bucket.
  try {
    const u = new URL(rawValue);
    return `${target.bucket}${u.pathname}`;
  } catch {
    return null;
  }
}

async function migrateOne(target, row, stats) {
  const raw = String(row[target.column] || "").trim();
  if (!raw) {
    stats.skipped += 1;
    return;
  }

  // Already migrated / already Cloudinary-addressed.
  if (isCloudinaryUrl(raw) || looksLikeAppPath(raw)) {
    stats.alreadyMigrated += 1;
    return;
  }

  const supa = parseSupabaseUrl(raw);
  if (!supa && !isFullUrl(raw)) {
    stats.notSource += 1;
    return;
  }

  const bucket = supa ? supa.bucket : target.bucket;
  const path = supa ? supa.path : relativePathFor(target, raw);
  if (!path) {
    stats.failures.push({ table: target.table, id: row.id, column: target.column, value: raw, error: "Could not derive a storage path" });
    return;
  }

  const publicId = publicIdFor(bucket, target.resourceType, path);
  const filename = path.split("/").pop() || "file";
  const isPublicBucket = bucket === "book-covers" || bucket === "avatars";

  try {
    // Idempotency: if Cloudinary already holds this asset, just rewrite the column.
    const exists = await withRetry(() => cloudinaryExists(publicId, target.resourceType));
    if (exists) {
      stats.existedInCloudinary += 1;
      if (!flags.apply) {
        stats.plannedRewrite += 1;
        console.log(`[dry-run] would rewrite ${target.table}#${row.id}.${target.column} -> ${path} (already in Cloudinary)`);
        return;
      }
      await withRetry(() => updateRow(target, row.id, path));
      stats.migrated += 1;
      return;
    }

    // Download the bytes from wherever they currently live.
    const buffer = await withRetry(() =>
      supa ? downloadFromSupabase(bucket, path, isPublicBucket) : downloadGeneric(raw),
    );

    if (!flags.apply) {
      stats.plannedUpload += 1;
      console.log(`[dry-run] would upload ${target.table}#${row.id}.${target.column} (${buffer.length}B) -> ${publicId}`);
      return;
    }

    await withRetry(() => uploadToCloudinary(buffer, publicId, target.resourceType, filename));
    await withRetry(() => updateRow(target, row.id, path));
    stats.migrated += 1;
    console.log(`[applied] migrated ${target.table}#${row.id}.${target.column} -> ${publicId}`);
  } catch (err) {
    stats.failures.push({ table: target.table, id: row.id, column: target.column, value: raw, error: err.message });
    console.error(`[fail] ${target.table}#${row.id}.${target.column}: ${err.message}`);
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

(async () => {
  requireEnv();
  const mode = flags.apply ? "APPLY (writing)" : "DRY-RUN (no writes)";
  console.log(`MeroKitab Supabase Storage -> Cloudinary backfill`);
  console.log(`Mode: ${mode}`);
  console.log(`Cloudinary cloud: ${CLOUD_NAME || "(unset)"}`);
  console.log("");

  const targets = flags.table ? SCAN_TARGETS.filter((t) => t.table === flags.table) : SCAN_TARGETS;
  if (!targets.length) {
    console.error(`No scan target for table "${flags.table}". Known: ${SCAN_TARGETS.map((t) => t.table).join(", ")}`);
    process.exit(1);
  }

  const stats = {
    alreadyMigrated: 0,
    notSource: 0,
    existedInCloudinary: 0,
    plannedUpload: 0,
    plannedRewrite: 0,
    migrated: 0,
    failures: [],
  };

  for (const target of targets) {
    console.log(`Scanning ${target.table}.${target.column} (bucket: ${target.bucket})`);
    let rows;
    try {
      rows = await fetchRows(target);
    } catch (err) {
      console.error(`  could not read ${target.table}.${target.column}: ${err.message}`);
      stats.failures.push({ table: target.table, column: target.column, error: err.message });
      continue;
    }
    console.log(`  ${rows.length} candidate rows`);
    for (const row of rows) {
      await migrateOne(target, row, stats);
    }
  }

  console.log("\n================ SUMMARY ================");
  console.log(`Already Cloudinary-addressed : ${stats.alreadyMigrated}`);
  console.log(`Already present in Cloudinary : ${stats.existedInCloudinary}`);
  if (!flags.apply) {
    console.log(`Planned uploads               : ${stats.plannedUpload}`);
    console.log(`Planned rewrites              : ${stats.plannedRewrite}`);
  }
  console.log(`Migrated this run             : ${stats.migrated}`);
  console.log(`Not a storage URL (skipped)   : ${stats.notSource}`);
  console.log(`Failures                      : ${stats.failures.length}`);
  if (stats.failures.length) {
    console.log("\nFailure report:");
    for (const f of stats.failures) {
      console.log(`  ${f.table}#${f.id || "?"}.${f.column}: ${f.error}`);
    }
  }
  if (flags.report) {
    require("node:fs").writeFileSync(flags.report, JSON.stringify({ mode, failures: stats.failures }, null, 2));
    console.log(`\nFailure report written to ${flags.report}`);
  }
  if (!flags.apply) {
    console.log("\nThis was a DRY RUN. Re-run with --apply to upload and rewrite rows.");
    console.log("Never delete Supabase Storage objects here; empty-bucket cleanup is a manual step (see AUDIT.md).");
  }
  process.exit(stats.failures.length ? 2 : 0);
})().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
