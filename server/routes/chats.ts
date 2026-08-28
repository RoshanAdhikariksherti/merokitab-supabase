/**
 * @module routes/chats
 * Chat routes: CRUD, messages, reactions, forwarding, image upload.
 *
 * @route GET    /api/chats
 * @route GET    /api/chats/:id/messages
 * @route POST   /api/chats
 * @route POST   /api/chats/:id/image
 * @route POST   /api/chats/:id/messages
 * @route PUT    /api/chats/:id/messages/:messageId
 * @route DELETE /api/chats/:id/messages/:messageId
 * @route POST   /api/chats/:id/messages/:messageId/reaction
 * @route POST   /api/chats/:id/messages/:messageId/forward
 */
import type { Express } from "express";
import { v4 as uuidv4 } from "uuid";
import { db } from "../database";
import { authMiddleware } from "./middleware";
import { encryptField, decryptField, isEncryptedValue } from "../utils/encryption";
import {
  parseBody,
  toNumber,
  detectImageFormat,
  compressAndSaveImage,
  mapChatMessageForResponse,
  parseReactionJson,
  serializeReactionJson,
  sendFirebasePush,
  imageUpload,
  validateFilesBuffer,
  ALLOWED_IMAGE_MIME_TYPES,
} from "./helpers";
import {
  createChatSchema,
  sendChatMessageSchema,
  editChatMessageSchema,
  reactChatMessageSchema,
  forwardChatMessageSchema,
} from "./schemas";
import t from "../i18n";

/**
 * Broadcast helpers — injected from the websocket module at registration time.
 */
type BroadcastToUserFn = (userId: string, data: any) => void;
type GetUserOnlineFn = (userId: string) => Promise<boolean>;

export function registerChatRoutes(
  app: Express,
  broadcastToUser: BroadcastToUserFn,
  isUserOnline: GetUserOnlineFn,
) {
  /** @route GET /api/chats — List current user's chats with online status */
  app.get("/api/chats", authMiddleware, async (req, res) => {
    const chats = await db.prepare(`
      SELECT c.*,
        CASE WHEN c.participant1_id = ? THEN u2.name ELSE u1.name END as other_name,
        CASE WHEN c.participant1_id = ? THEN u2.avatar_url ELSE u1.avatar_url END as other_avatar,
        CASE WHEN c.participant1_id = ? THEN u2.id ELSE u1.id END as other_id,
        CASE WHEN c.participant1_id = ? THEN u2.last_seen_at ELSE u1.last_seen_at END as other_last_seen,
        b.title as book_title, b.price as book_price, b.image_url as book_image,
        (SELECT COUNT(*) FROM messages m WHERE m.chat_id = c.id AND m.sender_id != ? AND m.is_read = 0) as unread_count
      FROM chats c
        JOIN users u1 ON c.participant1_id = u1.id
        JOIN users u2 ON c.participant2_id = u2.id
        LEFT JOIN books b ON c.book_id = b.id
      WHERE c.participant1_id = ? OR c.participant2_id = ?
      ORDER BY c.last_message_at DESC
    `).all(req.userId, req.userId, req.userId, req.userId, req.userId, req.userId, req.userId);
    const hydratedChats = await Promise.all(chats.map(async (chat: any) => ({
      ...chat,
      last_message: decryptField(chat.last_message || ""),
      other_online: (await isUserOnline(chat.other_id)) ? 1 : 0,
      other_last_seen: chat.other_last_seen || null,
    })));
    res.json({ chats: hydratedChats });
  });

  /** @route GET /api/chats/:id/messages — Get paginated messages for a chat */
  app.get("/api/chats/:id/messages", authMiddleware, async (req, res) => {
    const chat = await db.prepare("SELECT id, participant1_id, participant2_id FROM chats WHERE id = ? AND (participant1_id = ? OR participant2_id = ?)").get(req.params.id, req.userId, req.userId);
    if (!chat) return res.status(404).json({ error: t("chat.not_found") });
    const limitNumber = Math.max(20, Math.min(300, Math.floor(toNumber(req.query.limit, 100))));
    const beforeRaw = String(req.query.before || "").trim();
    const beforeMillis = beforeRaw ? Date.parse(beforeRaw) : Number.NaN;
    const hasBeforeCursor = Number.isFinite(beforeMillis);
    const beforeCursor = hasBeforeCursor ? new Date(beforeMillis).toISOString() : "";
    const queryParams = hasBeforeCursor ? [chat.id, beforeCursor, limitNumber + 1] : [chat.id, limitNumber + 1];
    const messagesRaw = await db.prepare(`
      SELECT m.*, u.name as sender_name, u.avatar_url as sender_avatar
      FROM messages m JOIN users u ON m.sender_id = u.id
      WHERE m.chat_id = ? ${hasBeforeCursor ? "AND m.created_at < ?" : ""}
      ORDER BY m.created_at DESC LIMIT ?
    `).all(...queryParams);
    const hasMore = messagesRaw.length > limitNumber;
    const visibleRows = hasMore ? messagesRaw.slice(0, limitNumber) : messagesRaw;
    const messages = visibleRows.reverse().map((row: any) => mapChatMessageForResponse(row));
    const readResult = await db.prepare("UPDATE messages SET is_read = 1 WHERE chat_id = ? AND sender_id != ? AND is_read = 0").run(chat.id, req.userId);
    await db.prepare("UPDATE users SET last_seen_at = NOW(), updated_at = NOW() WHERE id = ?").run(req.userId);
    if (readResult?.changes > 0) {
      const otherId = chat.participant1_id === req.userId ? chat.participant2_id : chat.participant1_id;
      broadcastToUser(otherId, { type: "messages_read", chatId: chat.id, readerId: req.userId, readAt: new Date().toISOString() });
    }
    res.json({ messages, hasMore });
  });

  /** @route POST /api/chats — Create or get an existing chat for a book */
  app.post("/api/chats", authMiddleware, async (req, res) => {
    const input = parseBody(createChatSchema, req.body, res);
    if (!input) return;
    const { recipientId, bookId, message } = input;
    const recipient = await db.prepare("SELECT id FROM users WHERE id = ? OR user_id = ?").get(recipientId, recipientId);
    if (!recipient) return res.status(404).json({ error: t("chat.recipient_not_found") });
    const resolvedRecipientId = recipient.id;
    if (resolvedRecipientId === req.userId) return res.status(400).json({ error: t("chat.self_chat") });
    const book = await db.prepare("SELECT id, seller_id FROM books WHERE id = ?").get(bookId);
    if (!book) return res.status(404).json({ error: t("books.not_found") });
    if (req.userId !== book.seller_id && resolvedRecipientId !== book.seller_id) {
      return res.status(400).json({ error: t("chat.must_include_seller") });
    }
    const initialMessage = typeof message === "string" ? message.trim() : "";
    let chat = await db.prepare(`
      SELECT * FROM chats WHERE book_id = ? AND
        ((participant1_id = ? AND participant2_id = ?) OR (participant1_id = ? AND participant2_id = ?))
    `).get(bookId, req.userId, resolvedRecipientId, resolvedRecipientId, req.userId);
    if (!chat) {
      const chatId = uuidv4();
      const encryptedLastMessage = initialMessage ? encryptField(initialMessage) : "";
      await db.prepare("INSERT INTO chats (id, participant1_id, participant2_id, book_id, last_message) VALUES (?, ?, ?, ?, ?)").run(chatId, req.userId, resolvedRecipientId, bookId, encryptedLastMessage);
      chat = await db.prepare("SELECT * FROM chats WHERE id = ?").get(chatId);
    }
    if (initialMessage) {
      const encryptedContent = encryptField(initialMessage);
      await db.prepare("INSERT INTO messages (id, chat_id, sender_id, content) VALUES (?, ?, ?, ?)").run(uuidv4(), chat.id, req.userId, encryptedContent);
      const encryptedLastMessage = encryptField(initialMessage);
      await db.prepare("UPDATE chats SET last_message = ?, last_message_at = NOW() WHERE id = ?").run(encryptedLastMessage, chat.id);
    }
    res.json({ chatId: chat.id });
  });

  /** @route POST /api/chats/:id/image — Send an image message in a chat */
  app.post("/api/chats/:id/image", authMiddleware, imageUpload.single("image"), validateFilesBuffer(ALLOWED_IMAGE_MIME_TYPES), async (req, res) => {
    const chat = await db.prepare("SELECT * FROM chats WHERE id = ? AND (participant1_id = ? OR participant2_id = ?)").get(req.params.id, req.userId, req.userId);
    if (!chat) return res.status(404).json({ error: t("chat.not_found") });
    if (!req.file?.buffer) return res.status(400).json({ error: t("chat.image_required") });
    const formatInfo = detectImageFormat(req.file.buffer);
    if (!formatInfo) return res.status(400).json({ error: t("chat.image_invalid") });
    const filename = `chat-${req.params.id}-${Date.now()}-${uuidv4()}.${formatInfo.ext}`;
    const saved = await compressAndSaveImage(req.file.buffer, "chats", filename);
    const clientOriginalSize = Math.max(0, Math.floor(toNumber(req.body?.originalSize, 0)));
    const originalSize = clientOriginalSize > 0 ? Math.max(clientOriginalSize, saved.originalSize) : saved.originalSize;
    const compressedSize = saved.compressedSize;
    const msgId = uuidv4();
    await db.prepare("INSERT INTO messages (id, chat_id, sender_id, content, message_type, original_size, compressed_size, reply_to_message_id, reply_preview) VALUES (?, ?, ?, ?, 'image', ?, ?, '', '')").run(msgId, req.params.id, req.userId, saved.path, originalSize, compressedSize);
    await db.prepare("UPDATE chats SET last_message = ?, last_message_at = NOW() WHERE id = ?").run(encryptField("[IMG] Photo"), req.params.id);
    const otherId = chat.participant1_id === req.userId ? chat.participant2_id : chat.participant1_id;
    const sender = await db.prepare("SELECT name FROM users WHERE id = ?").get(req.userId);
    await db.prepare("INSERT INTO notifications (id, user_id, icon, title, message, type, reference_id) VALUES (?, ?, 'MSG', 'New Message', ?, 'chat', ?)").run(uuidv4(), otherId, `${sender.name}: Photo`, req.params.id);
    const messagePayload = mapChatMessageForResponse({
      id: msgId, content: saved.path, image_url: saved.path, original_size: originalSize,
      compressed_size: compressedSize, message_type: "image", sender_id: req.userId,
      sender_name: sender.name, is_read: 0, is_deleted: 0, reaction_json: "{}",
      reply_to_message_id: "", reply_preview: "", edited_at: "", deleted_at: "",
      created_at: new Date().toISOString(),
    });
    broadcastToUser(otherId, { type: "new_message", chatId: req.params.id, message: messagePayload });
    const recipientData = await db.prepare("SELECT push_token, notifications_enabled FROM users WHERE id = ?").get(otherId);
    if (recipientData && recipientData.notifications_enabled === 1 && recipientData.push_token) {
      await sendFirebasePush({ tokens: [recipientData.push_token], title: `New message from ${sender.name}`, body: "Photo", data: { type: "chat", chatId: req.params.id } }).catch(() => {});
    }
    res.status(201).json({ id: msgId, imageUrl: saved.path, originalSize, compressedSize, message: messagePayload });
  });

  /** @route POST /api/chats/:id/messages — Send a text/image message in a chat */
  app.post("/api/chats/:id/messages", authMiddleware, async (req, res) => {
    const input = parseBody(sendChatMessageSchema, req.body, res);
    if (!input) return;
    const normalizedContent = input.content;
    const type = input.type === "image" ? "image" : "text";
    const chat = await db.prepare("SELECT * FROM chats WHERE id = ? AND (participant1_id = ? OR participant2_id = ?)").get(req.params.id, req.userId, req.userId);
    if (!chat) return res.status(404).json({ error: t("chat.not_found") });
    let replyToMessageId = "";
    let replyPreview = "";
    if (input.replyToMessageId) {
      const repliedMessage = await db.prepare("SELECT id, content, message_type, is_deleted FROM messages WHERE id = ? AND chat_id = ?").get(input.replyToMessageId, req.params.id);
      if (repliedMessage) {
        replyToMessageId = repliedMessage.id;
        if (toNumber(repliedMessage.is_deleted) === 1) {
          replyPreview = "Message deleted";
        } else if (String(repliedMessage.message_type || "text") === "image") {
          replyPreview = "Photo";
        } else {
          replyPreview = decryptField(String(repliedMessage.content || "")).slice(0, 80);
        }
      }
    }
    const msgId = uuidv4();
    const encryptedContent = encryptField(normalizedContent);
    await db.prepare("INSERT INTO messages (id, chat_id, sender_id, content, message_type, reply_to_message_id, reply_preview) VALUES (?, ?, ?, ?, ?, ?, ?)").run(msgId, req.params.id, req.userId, encryptedContent, type, replyToMessageId, replyPreview);
    const chatPreview = type === "image" ? "[IMG] Photo" : normalizedContent;
    await db.prepare("UPDATE chats SET last_message = ?, last_message_at = NOW() WHERE id = ?").run(encryptField(chatPreview), req.params.id);
    const otherId = chat.participant1_id === req.userId ? chat.participant2_id : chat.participant1_id;
    const sender = await db.prepare("SELECT name FROM users WHERE id = ?").get(req.userId);
    const notificationBody = type === "image" ? `${sender.name}: Photo` : `${sender.name}: ${normalizedContent.substring(0, 50)}`;
    await db.prepare("INSERT INTO notifications (id, user_id, icon, title, message, type, reference_id) VALUES (?, ?, 'MSG', 'New Message', ?, 'chat', ?)").run(uuidv4(), otherId, notificationBody, req.params.id);
    const messagePayload = mapChatMessageForResponse({
      id: msgId, content: normalizedContent, image_url: type === "image" ? normalizedContent : "",
      message_type: type, sender_id: req.userId, sender_name: sender.name,
      is_read: 0, is_deleted: 0, reaction_json: "{}", reply_to_message_id: replyToMessageId,
      reply_preview: replyPreview, edited_at: "", deleted_at: "", created_at: new Date().toISOString(),
    });
    broadcastToUser(otherId, { type: "new_message", chatId: req.params.id, message: messagePayload });
    const recipientData = await db.prepare("SELECT push_token, notifications_enabled FROM users WHERE id = ?").get(otherId);
    if (recipientData && recipientData.notifications_enabled === 1 && recipientData.push_token) {
      await sendFirebasePush({ tokens: [recipientData.push_token], title: `New message from ${sender.name}`, body: type === "image" ? "Photo" : normalizedContent, data: { type: "chat", chatId: req.params.id } }).catch(() => {});
    }
    res.json({ id: msgId, message: messagePayload });
  });

  /** @route PUT /api/chats/:id/messages/:messageId — Edit a chat message */
  app.put("/api/chats/:id/messages/:messageId", authMiddleware, async (req, res) => {
    const input = parseBody(editChatMessageSchema, req.body, res);
    if (!input) return;
    const chat = await db.prepare("SELECT * FROM chats WHERE id = ? AND (participant1_id = ? OR participant2_id = ?)").get(req.params.id, req.userId, req.userId);
    if (!chat) return res.status(404).json({ error: t("chat.not_found") });
    const message = await db.prepare("SELECT * FROM messages WHERE id = ? AND chat_id = ?").get(req.params.messageId, req.params.id);
    if (!message) return res.status(404).json({ error: t("chat.message_not_found") });
    if (message.sender_id !== req.userId) return res.status(403).json({ error: t("chat.edit_own_only") });
    if (toNumber(message.is_deleted) === 1) return res.status(400).json({ error: t("chat.deleted_no_edit") });
    const encryptedContent = encryptField(input.content);
    await db.prepare("UPDATE messages SET content = ?, edited_at = NOW() WHERE id = ? AND chat_id = ?").run(encryptedContent, req.params.messageId, req.params.id);
    const latest = await db.prepare("SELECT id FROM messages WHERE chat_id = ? ORDER BY created_at DESC LIMIT 1").get(req.params.id);
    if (latest?.id === req.params.messageId) {
      await db.prepare("UPDATE chats SET last_message = ?, last_message_at = NOW() WHERE id = ?").run(encryptField(input.content), req.params.id);
    }
    const updatedMessage = await db.prepare("SELECT m.*, u.name as sender_name, u.avatar_url as sender_avatar FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.id = ? AND m.chat_id = ?").get(req.params.messageId, req.params.id);
    const mappedMessage = mapChatMessageForResponse(updatedMessage);
    const otherId = chat.participant1_id === req.userId ? chat.participant2_id : chat.participant1_id;
    broadcastToUser(otherId, { type: "message_updated", chatId: req.params.id, messageId: req.params.messageId, message: mappedMessage });
    res.json({ message: mappedMessage });
  });

  /** @route DELETE /api/chats/:id/messages/:messageId — Soft-delete a chat message */
  app.delete("/api/chats/:id/messages/:messageId", authMiddleware, async (req, res) => {
    const chat = await db.prepare("SELECT * FROM chats WHERE id = ? AND (participant1_id = ? OR participant2_id = ?)").get(req.params.id, req.userId, req.userId);
    if (!chat) return res.status(404).json({ error: t("chat.not_found") });
    const message = await db.prepare("SELECT * FROM messages WHERE id = ? AND chat_id = ?").get(req.params.messageId, req.params.id);
    if (!message) return res.status(404).json({ error: t("chat.message_not_found") });
    if (message.sender_id !== req.userId) return res.status(403).json({ error: t("chat.delete_own_only") });
    if (toNumber(message.is_deleted) !== 1) {
      await db.prepare("UPDATE messages SET is_deleted = 1, deleted_at = NOW(), content = '', message_type = 'text', reaction_json = '{}' WHERE id = ? AND chat_id = ?").run(req.params.messageId, req.params.id);
    }
    const latest = await db.prepare("SELECT id FROM messages WHERE chat_id = ? ORDER BY created_at DESC LIMIT 1").get(req.params.id);
    if (latest?.id === req.params.messageId) {
      await db.prepare("UPDATE chats SET last_message = ?, last_message_at = NOW() WHERE id = ?").run(encryptField("Message deleted"), req.params.id);
    }
    const updatedMessage = await db.prepare("SELECT m.*, u.name as sender_name, u.avatar_url as sender_avatar FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.id = ? AND m.chat_id = ?").get(req.params.messageId, req.params.id);
    const mappedMessage = mapChatMessageForResponse(updatedMessage);
    const otherId = chat.participant1_id === req.userId ? chat.participant2_id : chat.participant1_id;
    broadcastToUser(otherId, { type: "message_deleted", chatId: req.params.id, messageId: req.params.messageId, message: mappedMessage });
    res.json({ message: mappedMessage });
  });

  /** @route POST /api/chats/:id/messages/:messageId/reaction — Toggle an emoji reaction on a message */
  app.post("/api/chats/:id/messages/:messageId/reaction", authMiddleware, async (req, res) => {
    const input = parseBody(reactChatMessageSchema, req.body, res);
    if (!input) return;
    const chat = await db.prepare("SELECT * FROM chats WHERE id = ? AND (participant1_id = ? OR participant2_id = ?)").get(req.params.id, req.userId, req.userId);
    if (!chat) return res.status(404).json({ error: t("chat.not_found") });
    const message = await db.prepare("SELECT * FROM messages WHERE id = ? AND chat_id = ?").get(req.params.messageId, req.params.id);
    if (!message) return res.status(404).json({ error: t("chat.message_not_found") });
    const reactionByUser = parseReactionJson(message.reaction_json);
    const emoji = (input.emoji || "").trim();
    const userId = req.userId!;
    if (!emoji || reactionByUser[userId] === emoji) {
      delete reactionByUser[userId];
    } else {
      reactionByUser[userId] = emoji;
    }
    await db.prepare("UPDATE messages SET reaction_json = ? WHERE id = ? AND chat_id = ?").run(serializeReactionJson(reactionByUser), req.params.messageId, req.params.id);
    const updatedMessage = await db.prepare("SELECT m.*, u.name as sender_name, u.avatar_url as sender_avatar FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.id = ? AND m.chat_id = ?").get(req.params.messageId, req.params.id);
    const mappedMessage = mapChatMessageForResponse(updatedMessage);
    const otherId = chat.participant1_id === req.userId ? chat.participant2_id : chat.participant1_id;
    broadcastToUser(otherId, { type: "message_reaction", chatId: req.params.id, messageId: req.params.messageId, message: mappedMessage });
    res.json({ message: mappedMessage });
  });

  /** @route POST /api/chats/:id/messages/:messageId/forward — Forward a message to another chat */
  app.post("/api/chats/:id/messages/:messageId/forward", authMiddleware, async (req, res) => {
    const input = parseBody(forwardChatMessageSchema, req.body, res);
    if (!input) return;
    const sourceChat = await db.prepare("SELECT * FROM chats WHERE id = ? AND (participant1_id = ? OR participant2_id = ?)").get(req.params.id, req.userId, req.userId);
    if (!sourceChat) return res.status(404).json({ error: t("chat.source_not_found") });
    const targetChat = await db.prepare("SELECT * FROM chats WHERE id = ? AND (participant1_id = ? OR participant2_id = ?)").get(input.targetChatId, req.userId, req.userId);
    if (!targetChat) return res.status(404).json({ error: t("chat.target_not_found") });
    const message = await db.prepare("SELECT * FROM messages WHERE id = ? AND chat_id = ?").get(req.params.messageId, req.params.id);
    if (!message) return res.status(404).json({ error: t("chat.message_not_found") });
    if (toNumber(message.is_deleted) === 1) return res.status(400).json({ error: t("chat.deleted_no_forward") });
    const forwardedType = String(message.message_type || "text") === "image" ? "image" : "text";
    const forwardedContent = decryptField(String(message.content || "")).trim();
    if (!forwardedContent) return res.status(400).json({ error: t("chat.empty_forward") });
    const msgId = uuidv4();
    const encryptedForwardedContent = encryptField(forwardedContent);
    await db.prepare("INSERT INTO messages (id, chat_id, sender_id, content, message_type, reply_to_message_id, reply_preview) VALUES (?, ?, ?, ?, ?, '', 'Forwarded')").run(msgId, targetChat.id, req.userId, encryptedForwardedContent, forwardedType);
    const previewText = forwardedType === "image" ? "[IMG] Photo" : forwardedContent;
    await db.prepare("UPDATE chats SET last_message = ?, last_message_at = NOW() WHERE id = ?").run(encryptField(previewText), targetChat.id);
    const sender = await db.prepare("SELECT name FROM users WHERE id = ?").get(req.userId);
    const forwardedMessage = mapChatMessageForResponse({
      id: msgId, content: forwardedContent, image_url: forwardedType === "image" ? forwardedContent : "",
      message_type: forwardedType, sender_id: req.userId, sender_name: sender?.name || "User",
      is_read: 0, is_deleted: 0, reaction_json: "{}", reply_to_message_id: "",
      reply_preview: "Forwarded", edited_at: "", deleted_at: "", created_at: new Date().toISOString(),
    });
    const otherId = targetChat.participant1_id === req.userId ? targetChat.participant2_id : targetChat.participant1_id;
    broadcastToUser(otherId, { type: "new_message", chatId: targetChat.id, message: forwardedMessage });
    res.status(201).json({ chatId: targetChat.id, message: forwardedMessage });
  });
}
