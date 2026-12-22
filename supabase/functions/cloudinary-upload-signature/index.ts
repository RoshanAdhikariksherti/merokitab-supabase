import {
  authenticateUser,
  callRpcAsUser,
  callRpc,
  errorResponse,
  jsonResponse,
  preflight,
} from "../_shared/supabase.ts";
import { createCloudinaryUploadSignature, expectedMediaPath, isCloudinaryConfigured, type CloudinaryUploadKind } from "../_shared/cloudinary.ts";

const kinds = new Set<CloudinaryUploadKind>(["book-cover", "avatar", "softcopy", "chat-media"]);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return preflight();
  if (req.method !== "POST") return errorResponse("Method not allowed", 405);

  const auth = await authenticateUser(req);
  if (!auth) return errorResponse("Unauthorized", 401);

  try {
    const body = (await req.json()) as { kind?: string; path?: string; contentType?: string };
    const kind = String(body.kind || "") as CloudinaryUploadKind;
    const path = String(body.path || "");
    const contentType = String(body.contentType || "").toLowerCase();
    if (!kinds.has(kind)) return errorResponse("Unsupported upload type");
    const target = expectedMediaPath(kind, path, auth.userId);
    if (!target) return errorResponse("Upload path is invalid", 403);

    const extension = path.split("/").pop()?.split(".").pop()?.toLowerCase() || "";
    const expectedContentType: Record<string, string> = {
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      png: "image/png",
      webp: "image/webp",
      gif: "image/gif",
      pdf: "application/pdf",
    };
    const validContentType = expectedContentType[extension] === contentType &&
      (target.resourceType === "raw" ? extension === "pdf" : extension !== "pdf");
    if (!validContentType) return errorResponse("File type is not allowed");

    const uploadAllowed = await callRpc<boolean>("mk_rate_limit_allow", {
      p_bucket: `cloudinary-upload:${auth.userId}`,
      p_limit: 60,
      p_window_seconds: 3600,
    }).catch(() => false);
    if (uploadAllowed !== true) return errorResponse("Too many uploads. Please try again later.", 429);

    if (kind === "chat-media") {
      const segments = path.split("/");
      const isParticipant = await callRpcAsUser<boolean>(
        "mk_is_chat_participant",
        { p_chat_id: segments[1] },
        auth.token,
      );
      if (isParticipant !== true) return errorResponse("You are not a participant in this chat", 403);
    }

    // Media storage is Cloudinary-only. When Cloudinary secrets are missing (e.g. lost in a
    // project restore) we fail loudly instead of falling back to Supabase Storage, so the client
    // surfaces a clear message rather than silently writing to a retired bucket.
    if (!isCloudinaryConfigured()) {
      return errorResponse(
        "Cloudinary is not configured on the server. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET and redeploy this function.",
        503,
      );
    }

    return jsonResponse(await createCloudinaryUploadSignature(kind, path, auth.userId));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to prepare upload";
    return errorResponse(message, 500);
  }
});
