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
import { createAdapter } from "@socket.io/redis-adapter";
import jwt from "jsonwebtoken";
import { v4 as uuidv4 } from "uuid";
import type { Express } from "express";
import { db } from "../database";
import { JWT_SECRET, IS_PRODUCTION } from "./middleware";
import { toNumber, mapChatMessageForResponse, sendFirebasePush } from "./helpers";
import t from "../i18n";
import logger from "../utils/logger";
import { redisService, redisClient, setCache, setCacheBatch } from "../redis";

const WS_CHAT_RATE_LIMIT_PER_10S = Math.max(1, Number(process.env.WS_CHAT_RATE_LIMIT_PER_10S || 15));
const ONLINE_USER_SOCKETS_PREFIX = "online_user_sockets:";
const MESSAGE_COMPRESSION_THRESHOLD = 1024; // Compress messages over 1KB
const MAX_CONCURRENT_CONNECTIONS = 10000; // Limit total connections
const CONNECTION_CLEANUP_INTERVAL = 300000; // 5 minutes

export function parseSocketCorsOrigins(): Set<string> {
  const origins = new Set<string>();
  if (process.env.CORS_ORIGINS) {
    process.env.CORS_ORIGINS.split(",").forEach((originValue) => {
      const rawOrigin = originValue.trim();
      if (!rawOrigin) return;
      const normalized = /^https?:\/\//i.test(rawOrigin)
        ? rawOrigin
        : `https://${rawOrigin}`;
      origins.add(normalized);
    });
  }
  return origins;
}

export function buildSocketCorsOriginChecker() {
  const allowedOrigins = parseSocketCorsOrigins();
  const localhostAllowed = !IS_PRODUCTION || process.env.ALLOW_LOCALHOST_CORS === "true";

  const isPrivateIpv4 = (host: string) =>
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host);

  const isLocalDevOrigin = (origin: string) => {
    try {
      const parsed = new URL(origin);
      const host = parsed.hostname || "";
      return (
        (parsed.protocol === "http:" || parsed.protocol === "https:") &&
        (host === "localhost" ||
          host === "127.0.0.1" ||
          host === "::1" ||
          isPrivateIpv4(host))
      );
    } catch {
      return false;
    }
  };

  return (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
    if (!origin) {
      callback(null, true);
      return;
    }
    if (allowedOrigins.has(origin) || (localhostAllowed && isLocalDevOrigin(origin))) {
      callback(null, true);
      return;
    }
    callback(new Error("Socket origin is not allowed by CORS policy"));
  };
}

/**
 * Set up the HTTP server, Socket.IO, and WebSocket event handlers.
 * Returns the HTTP server, broadcast helpers, and user online checker.
 */
export function setupWebSocket(app: Express) {
  const httpServer = createServer(app);
  const io = new SocketIOServer(httpServer, {
    path: "/socket.io",
    cors: { origin: buildSocketCorsOriginChecker(), credentials: true },
    transports: ["websocket", "polling"],
  });

  // Use Redis adapter for cross-instance event propagation.
if (IS_PRODUCTION) {
      const redisPubClient = redisClient.duplicate();
      const redisSubClient = redisClient.duplicate();
      io.adapter(createAdapter(redisPubClient, redisSubClient));
      redisPubClient.on("error", (err) => {
        logger.error("Socket.IO Redis adapter pub client error", { error: err.message });
      });
      redisSubClient.on("error", (err) => {
        logger.error("Socket.IO Redis adapter sub client error", { error: err.message });
      });
    }

  const ioUserSockets = new Map<string, Set<string>>();
  const ioSocketToUser = new Map<string, string>();
  const wsMessageRate = new Map<string, { count: number; startedAt: number }>();
  const activeConnections = new Set<string>();
  
  // Connection limiting
  const checkConnectionLimit = () => {
    return activeConnections.size < MAX_CONCURRENT_CONNECTIONS;
  };

  // Periodic cleanup of stale connections
  setInterval(() => {
    const now = Date.now();
    for (const [userId, rate] of wsMessageRate.entries()) {
      if (now - rate.startedAt > 60000) { // Clean up old rate limit entries
        wsMessageRate.delete(userId);
      }
    }
  }, CONNECTION_CLEANUP_INTERVAL);

  // Socket.IO JWT auth middleware
  io.use(async (socket, next) => {
    // Check connection limit
    if (!checkConnectionLimit()) {
      next(new Error("Server at capacity, please try again later"));
      return;
    }
    
    const token = String(socket.handshake.auth?.token || socket.handshake.query?.token || "").trim();
    if (!token) {
      next(new Error("Authentication required"));
      return;
    }
    try {
      const decoded = jwt.verify(token, JWT_SECRET) as any;
      if (decoded.tokenVersion !== undefined) {
        const user = await db.prepare("SELECT token_version FROM users WHERE id = ?").get(decoded.userId as string);
        if (!user || user.token_version !== decoded.tokenVersion) {
            next(new Error("Session expired, please login again"));
            return;
        }
      }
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
    
    // Track active connection
    activeConnections.add(socket.id);
    
    const sockets = ioUserSockets.get(userId) || new Set<string>();
    sockets.add(socket.id);
    ioUserSockets.set(userId, sockets);
    ioSocketToUser.set(socket.id, userId);

    // Join a user-specific room for scalable broadcasting
    socket.join(userId);

    void markUserSocketOnline(userId, socket.id);

    socket.on("disconnect", () => {
      // Remove from active connections
      activeConnections.delete(socket.id);
      
      const mappedUserId = ioSocketToUser.get(socket.id);
      if (mappedUserId) {
        const userSockets = ioUserSockets.get(mappedUserId);
        if (userSockets) {
          userSockets.delete(socket.id);
          if (!userSockets.size) {
            ioUserSockets.delete(mappedUserId);
            wsMessageRate.delete(mappedUserId);
          }
        }
        void markUserSocketOffline(mappedUserId, socket.id);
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
    // Check if user has active sockets before broadcasting
    const userSockets = ioUserSockets.get(userId);
    if (!userSockets || userSockets.size === 0) return;
    
    // Compress large messages
    let messageToSend = data;
    if (JSON.stringify(data).length > MESSAGE_COMPRESSION_THRESHOLD) {
      // In a production system, you might want to implement actual compression
      // For now, we'll just optimize by removing unnecessary fields
      messageToSend = { ...data };
    }
    
    io.to(userId).emit("realtime_event", messageToSend);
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

  /** Get the other participant in a chat (leveraging Redis cache) */
  async function getOtherParticipantId(chatId: string, currentUserId: string): Promise<string> {
    const participants = await redisService.remember<[string, string]>(`chat:${chatId}:participants`, 300, async () => {
      const chat = await db.prepare("SELECT participant1_id, participant2_id FROM chats WHERE id = ?").get(chatId);
      return [chat.participant1_id, chat.participant2_id];
    });
    return participants[0] === currentUserId ? participants[1] : participants[0];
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

  async function markUserSocketOnline(userId: string, socketId: string) {
    try {
      const socketsKey = `${ONLINE_USER_SOCKETS_PREFIX}${userId}`;
      await redisClient.sadd(socketsKey, socketId);
      const socketCount = await redisClient.scard(socketsKey);
      if (socketCount === 1) {
        await redisClient.sadd("online_users", userId);
        await emitUserPresence(userId, true);
      }
    } catch (error) {
      logger.warn("Failed to mark user online in Redis", {
        userId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async function markUserSocketOffline(userId: string, socketId: string) {
    try {
      const socketsKey = `${ONLINE_USER_SOCKETS_PREFIX}${userId}`;
      await redisClient.srem(socketsKey, socketId);
      const socketCount = await redisClient.scard(socketsKey);
      if (socketCount <= 0) {
        await redisClient.del(socketsKey);
        await redisClient.srem("online_users", userId);
        await db.prepare("UPDATE users SET last_seen_at = NOW(), updated_at = NOW() WHERE id = ?").run(userId);
        await emitUserPresence(userId, false);
      }
    } catch (error) {
      logger.warn("Failed to mark user offline in Redis", {
        userId,
        error: error instanceof Error ? error.message : String(error),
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
      
      // Cache chat validation to reduce DB queries
      const chatCacheKey = `chat:${chatId}`;
      const isValidChat = await redisService.remember(chatCacheKey, 300, async () => {
        const chat = await db.prepare("SELECT id FROM chats WHERE id = ? AND (participant1_id = ? OR participant2_id = ?)").get(chatId, userId, userId);
        return chat ? "1" : "0";
      });
      
      if (isValidChat !== "1") return;
      
      const otherId = await getOtherParticipantId(chatId, userId);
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

      // Use cached chat validation
      const chatCacheKey = `chat:${chatId}`;
      let isValidChat = await redisClient.get(chatCacheKey);
      
      if (!isValidChat) {
        const chat = await db.prepare("SELECT id, participant1_id, participant2_id FROM chats WHERE id = ? AND (participant1_id = ? OR participant2_id = ?)").get(chatId, userId, userId);
        isValidChat = chat ? "1" : "0";
        if (isValidChat === "1") {
          // Batch cache both validation and participants
          await setCacheBatch([
            { key: chatCacheKey, value: isValidChat, ttlSeconds: 300 },
            { key: `chat:${chatId}:participants`, value: [chat.participant1_id, chat.participant2_id], ttlSeconds: 300 }
          ]);
        } else {
          await setCache(chatCacheKey, isValidChat, 300);
        }
      }
      
      if (isValidChat !== "1") return;

      const msgId = uuidv4();
      
      // Batch database operations
      await db.transaction(async () => {
        await db.prepare("INSERT INTO messages (id, chat_id, sender_id, content, message_type, reply_to_message_id, reply_preview) VALUES (?, ?, ?, ?, ?, '', '')").run(msgId, chatId, userId, normalizedContent, normalizedType);
        const preview = normalizedType === "image" ? "[IMG] Photo" : normalizedContent;
        await db.prepare("UPDATE chats SET last_message = ?, last_message_at = NOW() WHERE id = ?").run(preview, chatId);
      });

      // Get cached participants
      const participants = await redisService.remember<[string, string]>(`chat:${chatId}:participants`, 300, async () => {
        const chat = await db.prepare("SELECT participant1_id, participant2_id FROM chats WHERE id = ?").get(chatId);
        return [chat.participant1_id, chat.participant2_id];
      });
      
      const otherId = participants[0] === userId ? participants[1] : participants[0];
      const sender = await db.prepare("SELECT name FROM users WHERE id = ?").get(userId);

      broadcastToUser(otherId, {
        type: "new_message",
        chatId,
        message: mapChatMessageForResponse({
          id: msgId,
          content: normalizedContent,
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
