/**
 * Turns a notification data payload into a navigation target.
 *
 * Server pushes (mk_push_payload) use camelCase keys: { type: "chat", chatId } / { type: "order", orderId }.
 * Locally scheduled notifications use the same shape. Anything unrecognised results in no navigation
 * so a malformed payload can never strand the user on a blank route.
 */
export type NotificationRoute =
  | { kind: "chat"; chatId: string }
  | { kind: "chatList" }
  | { kind: "orders" };

function toText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function resolveNotificationRoute(
  data: Record<string, unknown> | undefined | null,
): NotificationRoute | null {
  if (!data) return null;

  const type = toText(data.type).toLowerCase();
  const chatId = toText(data.chatId) || toText(data.chat_id);
  const orderId = toText(data.orderId) || toText(data.order_id);

  if (chatId) return { kind: "chat", chatId };
  if (type === "chat") return { kind: "chatList" };
  if (type === "order" || orderId) return { kind: "orders" };
  return null;
}
