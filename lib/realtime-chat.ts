/**
 * Supabase Realtime chat transport.
 *
 * Durable state lives in PostgreSQL. New/updated messages arrive through Postgres
 * Changes subscriptions (RLS limits each subscriber to conversations they belong to),
 * while typing and online presence — which are ephemeral by nature — use a Broadcast +
 * Presence channel. No Socket.IO, no Redis, no separate server.
 */
import { supabase } from "@/lib/supabase";
import { touchPresence } from "@/lib/supabase-data";

export type RealtimePayload = {
  type?: string;
  [key: string]: unknown;
};

type EventHandler = (payload: RealtimePayload) => void | Promise<void>;

export type ChatRealtimeController = {
  disconnect: () => void;
  /** Pause/resume the non-essential background work (presence heartbeat + track)
   *  when the app leaves / returns to the foreground. The channel itself stays
   *  subscribed so server-pushed events (new messages, orders) are not missed. */
  setActive: (active: boolean) => void;
  sendTyping: (chatId: string, isTyping: boolean, senderName?: string) => void;
};

type Row = Record<string, unknown>;

function asString(value: unknown, fallback: string = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function subscribeToChatRealtime(options: {
  userId: string;
  onEvent: EventHandler;
  onStatus?: (status: string) => void;
}): ChatRealtimeController {
  const { userId, onEvent, onStatus } = options;
  // Diagnostic: realtime connects lazily; this line proves whether the subscription path runs.
  console.log("[Realtime] subscribing to chat multiplex for", userId);
  const nonce = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const emit = (payload: RealtimePayload) => {
    try {
      // Diagnostic: proves whether server events reach the client handler chain.
      console.log("[Realtime] event:", asString(payload.type), asString(payload.chatId));
      const result = onEvent(payload);
      if (result && typeof (result as Promise<void>).catch === "function") {
        (result as Promise<void>).catch((error) => {
          console.warn("[Realtime] handler failed", error);
        });
      }
    } catch (error) {
      console.warn("[Realtime] handler failed", error);
    }
  };

  // ── Fully multiplexed Realtime channel (Postgres Changes + Broadcast + Presence) ──
  // Combining DB replication and ephemeral bus onto a SINGLE Phoenix channel avoids duplicate
  // WebSocket join handshakes and halves heartbeat/framing overhead on high-latency 2G links.
  const realtimeChannel = supabase.channel(`mk:chat-mux:${userId}:${nonce}`, {
    config: {
      broadcast: { self: false },
      presence: { key: userId },
    },
  });

  const onlinePeers = new Set<string>();

  realtimeChannel
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "messages" },
      (payload) => {
        const row = payload.new as Row;
        const chatId = asString(row?.chat_id);
        if (!chatId) return;
        emit({ type: "new_message", chatId, message: row });
      },
    )
    .on(
      "postgres_changes",
      { event: "UPDATE", schema: "public", table: "messages" },
      (payload) => {
        const row = payload.new as Row;
        const previous = payload.old as Row;
        const chatId = asString(row?.chat_id);
        const messageId = asString(row?.id);
        if (!chatId || !messageId) return;

        const wasRead = asNumber(previous?.is_read) === 1;
        const isRead = asNumber(row?.is_read) === 1;
        if (!wasRead && isRead && asString(row?.sender_id) === userId) {
          // The other participant opened the conversation. `readerId` is only used by
          // the client to distinguish "peer read my message" from "I read theirs".
          emit({ type: "messages_read", chatId, readerId: "peer", messageId });
          return;
        }

        if (asNumber(previous?.is_deleted) !== asNumber(row?.is_deleted)) {
          emit({ type: "message_deleted", chatId, messageId, message: row });
          return;
        }

        if (asString(previous?.reaction_json) !== asString(row?.reaction_json)) {
          emit({ type: "message_reaction", chatId, messageId, message: row });
          return;
        }

        emit({ type: "message_updated", chatId, messageId, message: row });
      },
    )
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "chats" },
      () => {
        emit({ type: "new_chat" });
      },
    )
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "books" },
      (payload) => {
        const row = payload.new as Row;
        if (!row?.id) return;
        emit({ type: "new_book", book: row });
      },
    )
    .on(
      "postgres_changes",
      { event: "UPDATE", schema: "public", table: "orders" },
      (payload) => {
        const row = payload.new as Row;
        if (!row?.id) return;
        emit({ type: "payment_status", order: row });
      },
    )
    .on("broadcast", { event: "typing" }, ({ payload }) => {
      const senderId = asString(payload?.userId);
      if (!senderId || senderId === userId) return;
      emit({
        type: "typing",
        chatId: asString(payload?.chatId),
        userId: senderId,
        sender_name: asString(payload?.senderName, "User"),
        isTyping: Boolean(payload?.isTyping),
      });
    })
    .on("presence", { event: "sync" }, () => {
      const state = realtimeChannel.presenceState() as Record<string, Array<Record<string, unknown>>>;
      const current = new Set<string>();
      for (const entries of Object.values(state)) {
        for (const entry of entries) {
          const peerId = asString(entry?.userId) || asString(entry?.user_id);
          if (peerId && peerId !== userId) current.add(peerId);
        }
      }

      for (const peerId of current) {
        if (!onlinePeers.has(peerId)) {
          onlinePeers.add(peerId);
          emit({
            type: "presence",
            userId: peerId,
            isOnline: true,
            lastSeenAt: new Date().toISOString(),
          });
        }
      }
      for (const peerId of Array.from(onlinePeers)) {
        if (!current.has(peerId)) {
          onlinePeers.delete(peerId);
          emit({
            type: "presence",
            userId: peerId,
            isOnline: false,
            lastSeenAt: new Date().toISOString(),
          });
        }
      }
    })
    .subscribe((status, err) => {
      console.log("[Realtime] channel status:", status, err ? String(err).slice(0, 200) : "");
      onStatus?.(status);
      if (status === "SUBSCRIBED") {
        void realtimeChannel.track({ userId, onlineAt: new Date().toISOString() });
        void touchPresence(true).catch(() => {});
      }
    });

  let presenceInFlight = false;
  const pingPresence = () => {
    if (presenceInFlight) return;
    presenceInFlight = true;
    void touchPresence(true)
      .catch(() => {})
      .finally(() => {
        presenceInFlight = false;
      });
  };

  let heartbeat: ReturnType<typeof setInterval> | null = setInterval(pingPresence, 90_000);
  const startHeartbeat = () => {
    if (heartbeat) return;
    heartbeat = setInterval(pingPresence, 90_000);
  };
  const stopHeartbeat = () => {
    if (!heartbeat) return;
    clearInterval(heartbeat);
    heartbeat = null;
  };

  // Whether the app is in the foreground. When it drops to the background we stop the
  // periodic presence DB write and untrack, so we do not keep "touching" the server 24/7;
  // peers then see this user go offline through the normal presence-leave path.
  let active = true;

  const TYPING_THROTTLE_MS = 2_000;
  const lastTypingSentAt = new Map<string, number>();

  let stopped = false;
  return {
    setActive(next: boolean) {
      if (stopped || next === active) return;
      active = next;
      if (next) {
        void realtimeChannel.track({ userId, onlineAt: new Date().toISOString() });
        void touchPresence(true).catch(() => {});
        startHeartbeat();
      } else {
        stopHeartbeat();
        void realtimeChannel.untrack().catch(() => {});
        void touchPresence(false).catch(() => {});
      }
    },
    sendTyping(chatId: string, isTyping: boolean, senderName?: string) {
      if (stopped || !chatId) return;
      const now = Date.now();
      if (isTyping) {
        const lastSent = lastTypingSentAt.get(chatId) ?? 0;
        if (now - lastSent < TYPING_THROTTLE_MS) return;
        lastTypingSentAt.set(chatId, now);
      } else {
        if (!lastTypingSentAt.has(chatId)) return;
        lastTypingSentAt.delete(chatId);
      }
      void realtimeChannel
        .send({
          type: "broadcast",
          event: "typing",
          payload: { chatId, userId, senderName: senderName || "User", isTyping },
        })
        .catch(() => {});
    },
    disconnect() {
      if (stopped) return;
      stopped = true;
      stopHeartbeat();
      lastTypingSentAt.clear();
      void realtimeChannel.untrack().catch(() => {});
      void supabase.removeChannel(realtimeChannel).catch(() => {});
      onlinePeers.clear();
    },
  };
}
