// Paid and preview PDF links are issued only after the caller's entitlement RPC succeeds.
import {
  authenticateUser,
  callRpcAsUser,
  errorResponse,
  jsonResponse,
  preflight,
  safeObjectSegments,
  UpstreamError,
} from "../_shared/supabase.ts";
import { createPrivateDownloadUrl } from "../_shared/cloudinary.ts";

const BUCKET = "softcopies";
const MAX_EXPIRES_IN = 900;

/**
 * Is this a path inside the seller's own folder?
 *
 * books.pdf_url is seller-controlled stored data, so a plain `startsWith` is not enough:
 * `softcopies/<sellerId>/../<otherId>/<book>/x.pdf` satisfies the prefix test and is then
 * collapsed by URL normalisation into another seller's object. The segments are checked
 * instead, which rejects `.`, `..`, empty segments and backslashes outright.
 */
function isSellerObjectPath(path: string, sellerId: string): boolean {
  const segments = safeObjectSegments(path);
  if (!segments || !sellerId) return false;
  return segments.length >= 3 && segments[0] === BUCKET && segments[1] === sellerId;
}

interface Grant {
  path?: string;
  bookId?: string;
  title?: string;
  sellerId?: string;
  expiresIn?: number;
  isFree?: boolean;
  isPreview?: boolean;
}

async function handleGrant(req: Request) {
  const auth = await authenticateUser(req);
  if (!auth) return errorResponse("Unauthorized", 401);

  const url = new URL(req.url);
  let bookId = url.searchParams.get("bookId") || "";
  let mode = url.searchParams.get("mode") || "";
  if (req.method === "POST") {
    const body = (await req.json().catch(() => ({}))) as { bookId?: string; mode?: string };
    bookId = bookId || String(body.bookId || "");
    mode = mode || String(body.mode || "");
  }
  if (!bookId) return errorResponse("bookId is required");

  // "preview" never returns the full file: it signs the 20% sample for a paid listing (and the
  // whole file for a free one, which has nothing to upsell).
  const isPreview = mode === "preview";
  const rpcName = isPreview ? "mk_softcopy_preview" : "mk_softcopy_grant";

  let grant: Grant;
  try {
    grant = await callRpcAsUser<Grant>(rpcName, { p_book_id: bookId }, auth.token);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to authorise this download";
    return jsonResponse({ error: message }, error instanceof UpstreamError ? error.status : 400);
  }

  const path = String(grant.path || "");
  if (!path) return errorResponse("This listing has no downloadable copy", 404);

  // Files live under softcopies/<sellerId>/…, so a row that points outside the seller's
  // own namespace never becomes a download link.
  if (!isSellerObjectPath(path, String(grant.sellerId || ""))) {
    return errorResponse("The stored file for this listing is unavailable. Ask the seller to re-upload it.", 409);
  }

  const expiresIn = Math.min(Number(grant.expiresIn) || 600, MAX_EXPIRES_IN);
  const safeName = (grant.title || "book").replace(/[^a-zA-Z0-9._ -]/g, "_").slice(0, 80);
  const downloadUrl = await createPrivateDownloadUrl(
    BUCKET,
    path,
    expiresIn,
    true,
    isPreview ? `${safeName} (preview).pdf` : `${safeName}.pdf`,
  );

  return jsonResponse({
    url: downloadUrl,
    expiresIn,
    bookId: grant.bookId,
    title: grant.title,
    fileName: isPreview ? `${safeName} (preview).pdf` : `${safeName}.pdf`,
    isPreview: Boolean(grant.isPreview) || isPreview,
    isFree: Boolean(grant.isFree),
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return preflight();

  try {
    return await handleGrant(req);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Download request failed";
    return jsonResponse({ error: message }, 500);
  }
});
