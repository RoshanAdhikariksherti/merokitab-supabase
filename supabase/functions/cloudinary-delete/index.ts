import {
  authenticateUser,
  callRpc,
  errorResponse,
  jsonResponse,
  preflight,
} from "../_shared/supabase.ts";
import {
  cloudinaryAssetRef,
  destroyCloudinaryAsset,
  isCloudinaryConfigured,
  type CloudinaryUploadKind,
} from "../_shared/cloudinary.ts";

const kinds = new Set<CloudinaryUploadKind>(["book-cover", "avatar", "softcopy", "chat-media"]);

// Secure backend deletion. Cloudinary's API secret never reaches the app, so removals go
// through here. cloudinaryAssetRef reuses the same ownership rules as the upload signature:
// a caller can only delete an asset whose path is namespaced under their own user id
// (books/<uid>/…, avatars/<uid>/…, softcopies/<uid>/…, chats/<chatId>/<uid>/…).
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return preflight();
  if (req.method !== "POST") return errorResponse("Method not allowed", 405);

  const auth = await authenticateUser(req);
  if (!auth) return errorResponse("Unauthorized", 401);

  try {
    const body = (await req.json()) as { kind?: string; path?: string };
    const kind = String(body.kind || "") as CloudinaryUploadKind;
    const path = String(body.path || "");
    if (!kinds.has(kind)) return errorResponse("Unsupported media type");

    const ref = cloudinaryAssetRef(kind, path, auth.userId);
    if (!ref) return errorResponse("Media reference is invalid or not owned by this user", 403);

    const allowed = await callRpc<boolean>("mk_rate_limit_allow", {
      p_bucket: `cloudinary-delete:${auth.userId}`,
      p_limit: 120,
      p_window_seconds: 3600,
    }).catch(() => false);
    if (allowed !== true) return errorResponse("Too many delete requests. Please try again later.", 429);

    if (!isCloudinaryConfigured()) {
      return errorResponse(
        "Cloudinary is not configured on the server. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET and redeploy this function.",
        503,
      );
    }

    await destroyCloudinaryAsset(ref.publicId, ref.resourceType);
    return jsonResponse({ deleted: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to delete media";
    return errorResponse(message, 500);
  }
});
