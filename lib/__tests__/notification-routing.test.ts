import { resolveNotificationRoute } from "@/lib/notification-routing";

describe("resolveNotificationRoute", () => {
  it("routes a chat notification to its thread", () => {
    expect(resolveNotificationRoute({ type: "chat", chatId: "chat-1" })).toEqual({
      kind: "chat",
      chatId: "chat-1",
    });
  });

  it("accepts snake_case ids from older payloads", () => {
    expect(resolveNotificationRoute({ type: "chat", chat_id: "chat-2" })).toEqual({
      kind: "chat",
      chatId: "chat-2",
    });
  });

  it("falls back to the message list when a chat id is missing", () => {
    expect(resolveNotificationRoute({ type: "chat" })).toEqual({ kind: "chatList" });
  });

  it("routes order notifications to the transaction history", () => {
    expect(resolveNotificationRoute({ type: "order" })).toEqual({ kind: "orders" });
    expect(resolveNotificationRoute({ type: "payment_status", orderId: "order-9" })).toEqual({
      kind: "orders",
    });
  });

  it("ignores promo/system notifications and empty payloads", () => {
    expect(resolveNotificationRoute({ type: "promo" })).toBeNull();
    expect(resolveNotificationRoute({ type: "system" })).toBeNull();
    expect(resolveNotificationRoute({})).toBeNull();
    expect(resolveNotificationRoute(undefined)).toBeNull();
    expect(resolveNotificationRoute(null)).toBeNull();
  });

  it("ignores non-string ids instead of navigating to 'undefined'", () => {
    expect(resolveNotificationRoute({ type: "chat", chatId: 42 })).toEqual({ kind: "chatList" });
  });
});
