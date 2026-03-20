/**
 * @module routes/websocket
 * Socket.IO setup: authentication, connection handling, presence,
 * real-time chat message handler, rate limiting.
 *
 * Fixes the broken `socket.disconnect()` reference (was referencing outer scope
 * instead of the connected socket).
 */
import { createServer } from "http";
import { Server as SocketIOServer } from "socket.io";
import jwt from "jsonwebtoken";
import { v4 as uuidv4 } from "uuid";
import type { Express } from "express";
import { db } from "../database";
import { JWT_SECRET, IS_PRODUCTION } from "./middleware";
import { toNumber, mapChatMessageForResponse, sendFirebasePush } from "./helpers";
import t from "../i18n";
import logger from "../utils/logger";
import { redisClient } from "../redis";

const WS_CHAT_RATE_LIMIT_PER_10S = Math.max(1, Number(process.env.WS_CHAT_RATE_LIMIT_PER_10S || 15));

/**
 * Set up the HTTP server, Socket.IO, and WebSocket event handlers.
 * Returns the HTTP server, broadcast helpers, and user online checker.
 */
export function setupWebSocket(app: Express) {
  const httpServer = createServer(app);
  const io = new SocketIOServer(httpServer, {
    path: "/socket.io",
    cors: { origin: true, credentials: true },
    transports: ["websocket", "polling"],
  });

  const ioUserSockets = new Map<string, Set<string>>();
  const ioSocketToUser = new Map<string, string>();
  const wsMessageRate = new Map<string, { count: number; startedAt: number }>();

  // Socket.IO JWT auth middleware
  io.use((socket, next) => {
    const token = String(socket.handshake.auth?.token || socket.handshake.query?.token || "").trim();
    if (!token) {
      next(new Error("Authentication required"));
      return;
    }
    try {
      const decoded = jwt.verify(token, JWT_SECRET) as any;
      socket.data.userId = decoded.userId;
      next();
    } catch {
      next(new Error("Invalid token"));
    }
  });

  io.on("connection", (socket) => {
    const userId = String(socket.data.userId || "");
    if (!userId) {
      socket.disconnect(true);
      return;
    }
    const sockets = ioUserSockets.get(userId) || new Set<string>();
    sockets.add(socket.id);
    ioUserSockets.set(userId, sockets);
    ioSocketToUser.set(socket.id, userId);

    // Join a user-specific room for scalable broadcasting
    socket.join(userId);

    if (sockets.size === 1) {
      void redisClient.sadd("online_users", userId);
      void emitUserPresence(userId, true);
    }

    socket.on("disconnect", () => {
      const mappedUserId = ioSocketToUser.get(socket.id);
      if (mappedUserId) {
        const userSockets = ioUserSockets.get(mappedUserId);
        if (userSockets) {
          userSockets.delete(socket.id);
          if (!userSockets.size) {
            ioUserSockets.delete(mappedUserId);
            wsMessageRate.delete(mappedUserId);
            void redisClient.srem("online_users", mappedUserId);
            void db.prepare("UPDATE users SET last_seen_at = NOW(), updated_at = NOW() WHERE id = ?").run(mappedUserId);
            void emitUserPresence(mappedUserId, false);
          }
        }
        ioSocketToUser.delete(socket.id);
      }
    });

    socket.on("chat_message", (msg) => {
      // Pass the actual socket reference to fix the rate-limit disconnect bug
      handleWsMessage(userId, msg, socket);
    });
  });

  /** Send an event to a specific user via Socket.IO rooms */
  function broadcastToUser(userId: string, data: any) {
    io.to(userId).emit("realtime_event", data);
  }

  /** Send an event to all connected clients */
  function broadcastToAll(data: any) {
    io.emit("realtime_event", data);
  }

  /** Check if a user has any active sockets globally using Redis */
  async function isUserOnline(userId: string): Promise<boolean> {
    const isOnline = await redisClient.sismember("online_users", userId);
    return isOnline === 1;
  }

  /** Emit online/offline presence to all chat partners */
  async function emitUserPresence(userId: string, isOnline: boolean) {
    const chats = await db.prepare("SELECT participant1_id, participant2_id FROM chats WHERE participant1_id = ? OR participant2_id = ?").all(userId, userId);
    const notified = new Set<string>();
    for (const chat of chats) {
      const otherId = chat.participant1_id === userId ? chat.participant2_id : chat.participant1_id;
      if (!otherId || notified.has(otherId)) continue;
      notified.add(otherId);
      broadcastToUser(otherId, {
        type: "presence",
        userId,
        isOnline: Boolean(isOnline),
        lastSeenAt: new Date().toISOString(),
      });
    }
  }

  /**
   * Handle incoming WebSocket chat messages (typing indicators and chat messages).
   * The `connectedSocket` parameter is the actual socket from io.on("connection") —
   * this fixes the previous bug where `socket.disconnect()` referenced the wrong scope.
   */
  async function handleWsMessage(userId: string, msg: any, connectedSocket: any) {
    const messageType = typeof msg?.type === "string" ? msg.type : "chat_message";

    if (messageType === "typing") {
      const chatId = typeof msg?.chatId === "string" ? msg.chatId : "";
      if (!chatId) return;
      const chat = await db.prepare("SELECT * FROM chats WHERE id = ? AND (participant1_id = ? OR participant2_id = ?)").get(chatId, userId, userId);
      if (!chat) return;
      const otherId = chat.participant1_id === userId ? chat.participant2_id : chat.participant1_id;
      const sender = await db.prepare("SELECT name FROM users WHERE id = ?").get(userId);
      broadcastToUser(otherId, {
        type: "typing",
        chatId,
        userId,
        sender_name: sender?.name || "User",
        isTyping: Boolean(msg?.isTyping),
        created_at: new Date().toISOString(),
      });
      return;
    }

    if (messageType === "chat_message") {
      // Rate limiting — use the actual connected socket for disconnect
      const now = Date.now();
      const rate = wsMessageRate.get(userId);
      if (!rate || now - rate.startedAt > 1e4) {
        wsMessageRate.set(userId, { count: 1, startedAt: now });
      } else {
        rate.count += 1;
        if (rate.count > WS_CHAT_RATE_LIMIT_PER_10S) {
          broadcastToUser(userId, {
            type: "error",
            code: "WS_RATE_LIMITED",
            message: t("chat.rate_limited"),
          });
          // FIX: Use connectedSocket instead of out-of-scope `socket`
          connectedSocket.disconnect(true);
          return;
        }
      }

      const { chatId, content } = msg;
      const normalizedType = msg?.messageType === "image" ? "image" : "text";
      const normalizedContent = typeof content === "string" ? content.trim() : "";
      if (!chatId || !normalizedContent || normalizedContent.length > 2e3) return;

      const chat = await db.prepare("SELECT * FROM chats WHERE id = ? AND (participant1_id = ? OR participant2_id = ?)").get(chatId, userId, userId);
      if (!chat) return;

      const msgId = uuidv4();
      await db.prepare("INSERT INTO messages (id, chat_id, sender_id, content, message_type, reply_to_message_id, reply_preview) VALUES (?, ?, ?, ?, ?, '', '')").run(msgId, chatId, userId, normalizedContent, normalizedType);
      const preview = normalizedType === "image" ? "[IMG] Photo" : normalizedContent;
      await db.prepare("UPDATE chats SET last_message = ?, last_message_at = NOW() WHERE id = ?").run(preview, chatId);

      const otherId = chat.participant1_id === userId ? chat.participant2_id : chat.participant1_id;
      const sender = await db.prepare("SELECT name FROM users WHERE id = ?").get(userId);
      broadcastToUser(otherId, {
        type: "new_message",
        chatId,
        message: mapChatMessageForResponse({
          id: msgId,
          content: normalizedContent,
          image_url: normalizedType === "image" ? normalizedContent : "",
          message_type: normalizedType,
          sender_id: userId,
          sender_name: sender.name,
          is_read: 0,
          is_deleted: 0,
          reaction_json: "{}",
          reply_to_message_id: "",
          reply_preview: "",
          edited_at: "",
          deleted_at: "",
          created_at: new Date().toISOString(),
        }),
      });

      // Push notification to offline recipient
      if (!(await isUserOnline(otherId))) {
        const recipientData = await db.prepare("SELECT push_token, notifications_enabled FROM users WHERE id = ?").get(otherId) as any;
        if (recipientData?.notifications_enabled === 1 && recipientData?.push_token) {
          const pushBody = normalizedType === "image" ? "Photo" : normalizedContent.slice(0, 100);
          sendFirebasePush({
            tokens: [recipientData.push_token],
            title: `New message from ${sender?.name || "User"}`,
            body: pushBody,
            data: { type: "chat", chatId },
          }).catch(() => {});
        }
      }
    }
  }

  return { httpServer, io, broadcastToUser, broadcastToAll, isUserOnline };
}
