import {
  authenticateUser,
  callRpcAsUser,
  errorResponse,
  jsonResponse,
  preflight,
  safeObjectSegments,
} from "../_shared/supabase.ts";
import { createPrivateDownloadUrl } from "../_shared/cloudinary.ts";

function chatIdFromPath(path: string) {
  const segments = safeObjectSegments(path);
  if (!segments || segments.length !== 4 || segments[0] !== "chats") return null;
  if (!/^[0-9a-f-]{36}$/i.test(segments[1])) return null;
  if (!/^[0-9a-f-]{36}$/i.test(segments[2])) return null;
  if (!/\.(jpe?g|png|webp|gif)$/i.test(segments[3])) return null;
  return segments[1];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return preflight();
  if (req.method !== "POST") return errorResponse("Method not allowed", 405);

  const auth = await authenticateUser(req);
  if (!auth) return errorResponse("Unauthorized", 401);

  try {
    const body = (await req.json()) as { paths?: unknown };
    const paths = Array.isArray(body.paths) ? body.paths.slice(0, 50).map(String) : [];
    if (!paths.length) return errorResponse("At least one media path is required");

    const chatIds = Array.from(new Set(paths.map(chatIdFromPath)));
    if (chatIds.some((chatId) => !chatId)) return errorResponse("Invalid chat media path", 403);
    for (const chatId of chatIds as string[]) {
      const allowed = await callRpcAsUser<boolean>(
        "mk_is_chat_participant",
        { p_chat_id: chatId },
        auth.token,
      );
      if (allowed !== true) return errorResponse("You are not allowed to view this chat media", 403);
    }

    const urls = await Promise.all(paths.map((path) => createPrivateDownloadUrl("chat-media", path, 3600)));
    return jsonResponse({ urls });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to prepare media links";
    return errorResponse(message, 500);
  }
});
