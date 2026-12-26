import type * as ExpoLocation from "expo-location";
import { resolvePrivateMediaUrl, resolvePublicMediaUrl } from "@/lib/media";
import type {
  AppNotification,
  Book,
  BookCategory,
  BookCondition,
  CartItem,
  ChatMessage,
  ChatThread,
  Order,
  UserProfile,
} from "./types";

export const BOOK_CONDITIONS: BookCondition[] = ["Like New", "Good", "Fair", "Used"];

export const BOOK_CATEGORIES: BookCategory[] = [
  "Fiction",
  "Science",
  "Education",
  "Technology",
  "Literature",
  "Children",
  "History",
  "Self-Help",
  "Biography",
  "Comics",
  "Religion",
  "Philosophy",
  "Psychology",
  "Business",
  "Finance",
  "Health",
  "Travel",
  "Art",
  "Language",
  "Cooking",
  "Sports",
  "Music",
  "Law",
  "Softcopy",
];

export function asString(value: unknown, fallback = "") {
  return typeof value === "string" ? value : fallback;
}

export function asNumber(value: unknown, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function normalizeCondition(value: unknown): BookCondition {
  const raw = asString(value, "Good");
  if (BOOK_CONDITIONS.includes(raw as BookCondition)) return raw as BookCondition;
  if (/new/i.test(raw)) return "Like New";
  if (/fair/i.test(raw)) return "Fair";
  if (/used/i.test(raw)) return "Used";
  return "Good";
}

export function normalizeCategory(value: unknown): BookCategory {
  const raw = asString(value, "Fiction");
  if (BOOK_CATEGORIES.includes(raw as BookCategory)) return raw as BookCategory;
  if (/academic|entrance|school/i.test(raw)) return "Education";
  if (/technology|tech/i.test(raw)) return "Technology";
  if (/history/i.test(raw)) return "History";
  if (/science/i.test(raw)) return "Science";
  if (/children|kids/i.test(raw)) return "Children";
  if (/self|habit|mindset/i.test(raw)) return "Self-Help";
  if (/soft|digital|pdf/i.test(raw)) return "Softcopy";
  return "Fiction";
}

export function parseBookCategories(rawCategories: unknown, fallbackCategory: unknown): BookCategory[] {
  const parsed = new Set<BookCategory>();

  const addCategory = (value: unknown) => {
    if (typeof value !== "string" || !value.trim()) return;
    parsed.add(normalizeCategory(value));
  };

  if (Array.isArray(rawCategories)) {
    rawCategories.forEach(addCategory);
  } else if (typeof rawCategories === "string" && rawCategories.trim()) {
    const text = rawCategories.trim();
    try {
      const maybeJson = JSON.parse(text);
      if (Array.isArray(maybeJson)) maybeJson.forEach(addCategory);
      else text.split(",").forEach(addCategory);
    } catch {
      text.split(",").forEach(addCategory);
    }
  }

  addCategory(fallbackCategory);
  if (parsed.size === 0) parsed.add("Fiction");
  return Array.from(parsed);
}

export function areStringArraysEqual(a: string[] = [], b: string[] = []) {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function areBooksEqual(a: Book, b: Book) {
  return (
    a.id === b.id &&
    a.title === b.title &&
    a.author === b.author &&
    a.price === b.price &&
    a.originalPrice === b.originalPrice &&
    a.condition === b.condition &&
    a.category === b.category &&
    areStringArraysEqual(a.categories || [], b.categories || []) &&
    a.description === b.description &&
    a.sellerName === b.sellerName &&
    a.sellerPhone === b.sellerPhone &&
    a.sellerLocation === b.sellerLocation &&
    (a.sellerAvatar || "") === (b.sellerAvatar || "") &&
    (a.pickupLocation || "") === (b.pickupLocation || "") &&
    (a.imageUri || "") === (b.imageUri || "") &&
    (a.pdfUri || "") === (b.pdfUri || "") &&
    a.createdAt === b.createdAt &&
    a.isSold === b.isSold &&
    Boolean(a.negotiable) === Boolean(b.negotiable) &&
    Boolean(a.isSoftcopy) === Boolean(b.isSoftcopy) &&
    (a.distance ?? null) === (b.distance ?? null)
  );
}

export function areCartItemsEqual(a: CartItem, b: CartItem) {
  return a.bookId === b.bookId && a.quantity === b.quantity;
}

export function areOrdersEqual(a: Order, b: Order) {
  if (
    a.id !== b.id ||
    a.totalAmount !== b.totalAmount ||
    a.paymentMethod !== b.paymentMethod ||
    a.status !== b.status ||
    a.createdAt !== b.createdAt ||
    a.items.length !== b.items.length
  ) {
    return false;
  }
  for (let i = 0; i < a.items.length; i += 1) {
    const ai = a.items[i];
    const bi = b.items[i];
    if (
      ai.quantity !== bi.quantity ||
      ai.book.id !== bi.book.id ||
      ai.book.title !== bi.book.title ||
      ai.book.price !== bi.book.price ||
      ai.book.imageUri !== bi.book.imageUri
    ) {
      return false;
    }
  }
  return true;
}

export function areChatMessagesEqual(a: ChatMessage, b: ChatMessage) {
  if (
    a.id !== b.id ||
    a.senderId !== b.senderId ||
    a.text !== b.text ||
    a.timestamp !== b.timestamp ||
    (a.type || "text") !== (b.type || "text") ||
    (a.imageUrl || "") !== (b.imageUrl || "") ||
    Boolean(a.isRead) !== Boolean(b.isRead) ||
    Boolean(a.isDeleted) !== Boolean(b.isDeleted) ||
    (a.editedAt || "") !== (b.editedAt || "") ||
    (a.deletedAt || "") !== (b.deletedAt || "") ||
    (a.replyToMessageId || "") !== (b.replyToMessageId || "") ||
    (a.replyPreview || "") !== (b.replyPreview || "")
  ) {
    return false;
  }
  const aReactions = a.reactions || [];
  const bReactions = b.reactions || [];
  if (aReactions.length !== bReactions.length) return false;
  for (let i = 0; i < aReactions.length; i += 1) {
    if (aReactions[i].emoji !== bReactions[i].emoji || aReactions[i].count !== bReactions[i].count) {
      return false;
    }
  }
  return true;
}

export function areChatMessageArraysEqual(a: ChatMessage[], b: ChatMessage[]) {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (!areChatMessagesEqual(a[i], b[i])) return false;
  }
  return true;
}

export function mergeOlderChatMessages(existing: ChatMessage[], olderPage: ChatMessage[]) {
  if (olderPage.length === 0) return existing;
  const byId = new Map<string, ChatMessage>();
  for (const message of existing) byId.set(message.id, message);
  for (const message of olderPage) {
    if (!byId.has(message.id)) byId.set(message.id, message);
  }
  return Array.from(byId.values()).sort(
    (left, right) => new Date(left.timestamp).getTime() - new Date(right.timestamp).getTime(),
  );
}

export function areChatThreadsMetaEqual(a: ChatThread, b: ChatThread) {
  return (
    a.id === b.id &&
    a.bookId === b.bookId &&
    a.bookTitle === b.bookTitle &&
    a.otherUserId === b.otherUserId &&
    a.otherUserName === b.otherUserName &&
    (a.otherUserAvatar || "") === (b.otherUserAvatar || "") &&
    Boolean(a.otherUserOnline) === Boolean(b.otherUserOnline) &&
    (a.otherUserLastSeen || "") === (b.otherUserLastSeen || "") &&
    (a.lastMessage || "") === (b.lastMessage || "") &&
    (a.lastMessageTime || "") === (b.lastMessageTime || "") &&
    a.unreadCount === b.unreadCount
  );
}

export function areNotificationsEqual(a: AppNotification, b: AppNotification) {
  return (
    a.id === b.id &&
    a.title === b.title &&
    a.body === b.body &&
    a.type === b.type &&
    a.read === b.read &&
    a.createdAt === b.createdAt &&
    (a.referenceId || "") === (b.referenceId || "") &&
    (a.icon || "") === (b.icon || "")
  );
}

export function isAuthError(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error || "");
  return /invalid token|not authenticated|jwt|401|user not found|403|forbidden/i.test(text);
}

export function isTransientNetworkError(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error || "");
  return /failed to fetch api endpoint|network request failed|failed to fetch|timed out|timeout|load failed|cannot reach server/i.test(text);
}

export function composePreciseLocation(place: ExpoLocation.LocationGeocodedAddress | null | undefined): string {
  if (!place) return "";

  const rawParts = [
    place.name,
    place.street,
    place.streetNumber,
    place.city,
    place.district,
    place.subregion,
    place.region,
  ]
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean)
    .filter((part) => !/^nepal$/i.test(part));

  const unique: string[] = [];
  for (const part of rawParts) {
    const exists = unique.some((added) => added.toLowerCase() === part.toLowerCase());
    if (!exists) unique.push(part);
  }

  return unique.slice(0, 3).join(", ");
}

export async function mapServerChatMessage(raw: Record<string, unknown>, myUserId?: string): Promise<ChatMessage> {
  const senderId = asString(raw.sender_id);
  const messageTypeRaw = asString(raw.message_type, "text").toLowerCase();
  const contentRaw = asString(raw.content);

  const content = contentRaw.startsWith("[IMG]") ? contentRaw.replace(/^\[IMG\]\s*/i, "").trim() : contentRaw;
  const isImage = messageTypeRaw === "image" || contentRaw.startsWith("[IMG]");
  const imageSource = asString(raw.image_url) || content;
  const imageUrl = isImage ? await resolvePrivateMediaUrl(imageSource) : "";
  const isDeleted =
    asString(raw.is_deleted) === "1" ||
    asString(raw.is_deleted).toLowerCase() === "true" ||
    asNumber(raw.is_deleted) === 1;
  const rawReactions = raw.reaction_by_user as Record<string, unknown> | undefined;
  const reactionByUser: Record<string, string> = {};
  if (rawReactions && typeof rawReactions === "object") {
    for (const [uid, emoji] of Object.entries(rawReactions)) {
      if (!uid || typeof emoji !== "string" || !emoji.trim()) continue;
      reactionByUser[uid] = emoji.trim();
    }
  }
  const reactions = Array.isArray(raw.reactions)
    ? (raw.reactions as Record<string, unknown>[])
      .map((row) => ({ emoji: asString(row.emoji), count: asNumber(row.count) }))
      .filter((row) => row.emoji && row.count > 0)
    : [];
  const originalSize = asNumber(raw.original_size, asNumber(raw.originalSize));
  const compressedSize = asNumber(raw.compressed_size, asNumber(raw.compressedSize));
  return {
    id: asString(raw.id, `msg-${Date.now()}`),
    senderId: myUserId && senderId === myUserId ? "me" : "seller",
    text: isDeleted ? "Message deleted" : isImage ? "Photo" : content,
    timestamp: asString(raw.created_at, new Date().toISOString()),
    type: isImage ? "image" : "text",
    imageUrl: isImage ? imageUrl : undefined,
    originalSize: originalSize > 0 ? originalSize : undefined,
    compressedSize: compressedSize > 0 ? compressedSize : undefined,
    isRead:
      asString(raw.is_read) === "1" ||
      asString(raw.is_read).toLowerCase() === "true" ||
      asNumber(raw.is_read) === 1,
    isDeleted,
    editedAt: asString(raw.edited_at),
    deletedAt: asString(raw.deleted_at),
    replyToMessageId: asString(raw.reply_to_message_id),
    replyPreview: asString(raw.reply_preview),
    reactionByUser,
    reactions,
  };
}

export function mapServerBook(raw: Record<string, unknown>, isLoggedIn = true): Book {
  const categories = parseBookCategories(raw.categories, raw.category);
  const category = categories[0] || normalizeCategory(raw.category);
  const isSoftcopy =
    asString(raw.is_softcopy) === "1" ||
    asString(raw.is_softcopy).toLowerCase() === "true" ||
    asNumber(raw.is_softcopy) === 1 ||
    category === "Softcopy" ||
    categories.includes("Softcopy");
  const sellerName = asString(raw.seller_name, "Seller");
  const rawAuthor = asString(raw.author, "").trim();
  const normalizedAuthor =
    rawAuthor && !/^unknown(\s+author)?$/i.test(rawAuthor)
      ? rawAuthor
      : "";
  const rawDistance =
    raw.distance === undefined || raw.distance === null
      ? undefined
      : asNumber(raw.distance);
  const normalizedDistance =
    rawDistance !== undefined &&
      Number.isFinite(rawDistance) &&
      rawDistance >= 0 &&
      rawDistance <= 200
      ? rawDistance
      : undefined;
  return {
    id: asString(raw.id),
    title: asString(raw.title, "Untitled"),
    author: normalizedAuthor,
    price: asNumber(raw.price),
    originalPrice: asNumber(raw.original_price, asNumber(raw.price)),
    condition: normalizeCondition(raw.condition),
    category,
    categories,
    description: asString(raw.description),
    sellerName,
    sellerPhone: asString(raw.seller_user_id) || asString(raw.seller_id) || asString(raw.sellerPhone),
    sellerLocation:
      asString(raw.seller_location) || asString(raw.location_name) ||
      (isLoggedIn ? "Location not set" : "Sign in to view pickup location"),
    sellerAvatar: resolvePublicMediaUrl(raw.seller_avatar),
    pickupLocation: asString(raw.pickup_location),
    imageUri: resolvePublicMediaUrl(raw.image_url),
    pdfUri: asString(raw.pdf_url),
    createdAt: asString(raw.created_at, new Date().toISOString()),
    isSold: asString(raw.status) === "sold",
    negotiable: Boolean(raw.negotiable),
    distance: normalizedDistance,
    isSoftcopy,
  };
}

export function mapServerProfile(raw: Record<string, unknown>): UserProfile {
  const rawInterests = Array.isArray(raw.interests)
    ? raw.interests.map((item) => asString(item)).filter(Boolean)
    : [];
  return {
    id: asString(raw.id),
    userId: asString(raw.user_id),
    name: asString(raw.name, "User"),
    phone: asString(raw.phone),
    location: asString(raw.location_name) || asString(raw.address),
    email: asString(raw.email),
    imageUri: resolvePublicMediaUrl(raw.avatar_url),
    avatarUpdatedAt: asString(raw.avatar_updated_at),
    bio: asString(raw.bio),
    gender: asString(raw.gender),
    university: asString(raw.university),
    customUniversity: asString(raw.custom_university),
    school: asString(raw.school),
    interests: rawInterests,
    hobbies: asString(raw.hobbies),
    phoneVerified: Boolean(asString(raw.phone_verified_at)),
    latitude: asNumber(raw.latitude, 27.7172),
    longitude: asNumber(raw.longitude, 85.324),
  };
}

export function normalizeNotificationType(raw: unknown): AppNotification["type"] {
  const value = asString(raw).toLowerCase();
  if (value === "order") return "order";
  if (value === "chat") return "chat";
  if (value === "promo" || value === "offer") return "promo";
  return "system";
}

export function mapServerNotification(raw: Record<string, unknown>): AppNotification {
  return {
    id: asString(raw.id),
    title: asString(raw.title, "Notification"),
    body: asString(raw.message) || asString(raw.body),
    type: normalizeNotificationType(raw.type),
    read: asString(raw.is_read) === "1" || asString(raw.is_read).toLowerCase() === "true",
    createdAt: asString(raw.created_at, new Date().toISOString()),
    referenceId: asString(raw.reference_id),
    icon: asString(raw.icon),
  };
}
