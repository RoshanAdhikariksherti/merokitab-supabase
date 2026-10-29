import React, { createContext, useContext, useState, useEffect, useMemo, useRef, useCallback, ReactNode } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState, Platform } from "react-native";
import * as ExpoLocation from "expo-location";
import { router } from "expo-router";

export * from "./types";

import Constants from "expo-constants";
import { themes, type ThemeName, type ThemeColors } from "@/constants/colors";
import { requestPreciseLocation } from "@/lib/location-permission";
import {
  addToCartApi,
  clearCartApi,
  createBookApi,
  createChatApi,
  deleteChatMessageApi,
  editChatMessageApi,
  forwardChatMessageApi,
  getBooksApi,
  getCartApi,
  getChatMessagesApi,
  getChatsApi,
  getStoredAuthToken,
  getNotificationsApi,
  getOrdersApi,
  markNotificationReadApi,
  markNotificationsReadAllApi,
  placeOrderApi,
  registerPushTokenApi,
  reactChatMessageApi,
  removeFromCartApi,
  sendChatImageApi,
  sendChatMessageApi,
  updateLocationApi,
  updateProfileApi,
  updateBookApi,
  uploadAvatarApi,
  getFavoritesApi,
  addFavoriteApi,
  removeFavoriteApi,
} from "@/lib/mobile-api";
import { supabase } from "@/lib/supabase";
import {
  completeOAuth,
  completeOAuthCode,
  getCurrentUserId,
  onAuthStateChange,
  openOAuthUrl,
  resendSignupOtp,
  signInWithEmail,
  signOut as supabaseSignOut,
  signUpWithEmail,
  startOAuth,
  verifyEmailOtp,
} from "@/lib/supabase-auth";
import { getApiUrl } from "@/lib/query-client";
import { createRealtimeSocket, type RealtimePayload } from "@/lib/realtime-socket";
import { encryptData, decryptData, isEncrypted } from "@/lib/encryption";
import {
  trackApiFailure,
  trackAppError,
  trackButtonClick,
  trackEvent,
  trackFunnelStep,
  trackMeasuredAsync,
} from "@/lib/analytics";
import type { Socket } from "socket.io-client";

type ExpoNotificationsModule = typeof import("expo-notifications");

const notificationsModule: ExpoNotificationsModule | null =
  Platform.OS === "web" || Constants.executionEnvironment === "storeClient"
    ? null
    : (require("expo-notifications") as ExpoNotificationsModule);

if (notificationsModule) {
  notificationsModule.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}


export type BookCondition = "Like New" | "Good" | "Fair" | "Used";
export type BookCategory = "Fiction" | "Science" | "Education" | "Technology" | "Literature" | "Children" | "History" | "Self-Help" | "Softcopy";

export interface Book {
  id: string;
  title: string;
  author: string;
  price: number;
  originalPrice: number;
  condition: BookCondition;
  category: BookCategory;
  categories?: BookCategory[];
  description: string;
  sellerName: string;
  sellerPhone: string;
  sellerLocation: string;
  sellerAvatar?: string;
  pickupLocation?: string;
  imageUri?: string;
  pdfUri?: string;
  createdAt: string;
  isSold: boolean;
  negotiable?: boolean;
  distance?: number;
  isSoftcopy?: boolean;
}

export interface CartItem {
  bookId: string;
  quantity: number;
}

export interface Order {
  id: string;
  items: { book: Book; quantity: number }[];
  totalAmount: number;
  paymentMethod: "esewa" | "khalti";
  status: "pending" | "confirmed" | "delivered";
  createdAt: string;
}

export interface UserProfile {
  id?: string;
  userId?: string;
  name: string;
  phone: string;
  location: string;
  email: string;
  imageUri?: string;
  bio?: string;
  phoneVerified?: boolean;
  latitude?: number;
  longitude?: number;
}

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  type: "order" | "chat" | "promo" | "system";
  read: boolean;
  createdAt: string;
  referenceId?: string;
  icon?: string;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  text: string;
  timestamp: string;
  type?: "text" | "image";
  imageUrl?: string;
  originalSize?: number;
  compressedSize?: number;
  isRead?: boolean;
  isDeleted?: boolean;
  editedAt?: string;
  deletedAt?: string;
  replyToMessageId?: string;
  replyPreview?: string;
  reactionByUser?: Record<string, string>;
  reactions?: Array<{ emoji: string; count: number }>;
}

export interface ChatThread {
  id: string;
  bookId: string;
  bookTitle: string;
  otherUserId: string;
  otherUserName: string;
  otherUserAvatar?: string;
  otherUserOnline?: boolean;
  otherUserLastSeen?: string;
  messages: ChatMessage[];
  lastMessage?: string;
  lastMessageTime?: string;
  unreadCount: number;
}



interface SessionStateValue {
  profile: UserProfile;
  theme: ThemeName;
  colors: ThemeColors;
  isLoggedIn: boolean;
  isLoading: boolean;
  isGoogleAuthInProgress: boolean;
  hasSeenOnboarding: boolean;
  setTheme: (t: ThemeName) => Promise<void>;
  setHasSeenOnboarding: (v: boolean) => Promise<void>;
  login: (email: string, password: string) => Promise<boolean>;
  signup: (name: string, email: string, password: string) => Promise<boolean>;
  googleLogin: () => Promise<boolean>;
  completeGoogleOAuthCallback: (payload: {
    code?: string;
    idToken?: string;
    accessToken?: string;
    error?: string;
    errorDescription?: string;
  }) => Promise<boolean>;
  logout: () => Promise<void>;
  updateProfile: (p: UserProfile) => Promise<{ avatarUploaded: boolean; avatarError?: string }>;
  verifyPhoneSendCode: (phone: string) => Promise<string>;
  verifyPhoneCheckCode: (code: string, expectedCode: string) => Promise<boolean>;
  verifySignupOtp: (email: string, code: string) => Promise<{ ok: boolean; message?: string }>;
  resendSignupCode: (email: string) => Promise<{ ok: boolean; message?: string }>;
}

interface BooksStateValue {
  books: Book[];
  addBook: (book: Omit<Book, "id" | "createdAt" | "isSold">, signal?: AbortSignal) => Promise<void>;
  updateBook: (
    id: string,
    payload: {
      title?: string;
      author?: string;
      price?: number;
      description?: string;
      condition?: BookCondition;
      status?: "active" | "sold";
      imageUri?: string;
      pdfUri?: string;
    },
  ) => Promise<void>;
  removeBook: (id: string) => Promise<void>;
  browseNewBooksCount: number;
  markBrowseSeen: () => void;
  favorites: string[];
  toggleFavorite: (bookId: string) => Promise<void>;
  isFavorite: (bookId: string) => boolean;
}

interface CartStateValue {
  cart: CartItem[];
  orders: Order[];
  cartTotal: number;
  cartCount: number;
  hasSeenCart: boolean;
  setHasSeenCart: (v: boolean) => void;
  addToCart: (bookId: string) => Promise<void>;
  removeFromCart: (bookId: string) => Promise<void>;
  clearCart: () => Promise<void>;
  placeOrder: (method: "esewa" | "khalti") => Promise<Order>;
}

interface ChatsStateValue {
  chats: ChatThread[];
  startChat: (bookId: string, sellerId: string, sellerName: string) => Promise<ChatThread>;
  sendMessage: (chatId: string, text: string, options?: { replyToMessageId?: string }) => Promise<void>;
  sendImageMessage: (
    chatId: string,
    payload: { uri: string; name?: string; type?: string; file?: unknown; originalSize?: number; compressedSize?: number },
  ) => Promise<void>;
  editMessage: (chatId: string, messageId: string, content: string) => Promise<void>;
  deleteMessage: (chatId: string, messageId: string) => Promise<void>;
  reactToMessage: (chatId: string, messageId: string, emoji: string) => Promise<void>;
  forwardMessage: (chatId: string, messageId: string, targetChatId: string) => Promise<void>;
  setChatTyping: (chatId: string, isTyping: boolean) => void;
  markChatAsRead: (
    chatId: string,
    options?: { limit?: number; before?: string },
  ) => Promise<{ hasMore: boolean; loadedCount: number }>;
}

interface NotificationsStateValue {
  notifications: AppNotification[];
  setNotifications: React.Dispatch<React.SetStateAction<AppNotification[]>>;
  addNotification: (n: Omit<AppNotification, "id" | "createdAt" | "read">) => void;
  markNotificationRead: (id: string) => Promise<void>;
  markNotificationsReadAll: () => Promise<void>;
  unreadNotifCount: number;
}

const SessionContext = createContext<SessionStateValue | null>(null);
const BooksContext = createContext<BooksStateValue | null>(null);
const CartContext = createContext<CartStateValue | null>(null);
const ChatsContext = createContext<ChatsStateValue | null>(null);
const NotificationsContext = createContext<NotificationsStateValue | null>(null);
const ChatTypingContext = createContext<Record<string, string>>({});

const BOOK_CONDITIONS: BookCondition[] = ["Like New", "Good", "Fair", "Used"];
const BOOK_CATEGORIES: BookCategory[] = [
  "Fiction",
  "Science",
  "Education",
  "Technology",
  "Literature",
  "Children",
  "History",
  "Self-Help",
  "Softcopy",
];

const DATA_REFRESH_INTERVALS_MS = {
  books: 3 * 60 * 1000,
  cart: 2 * 60 * 1000,
  orders: 3 * 60 * 1000,
  notifications: 90 * 1000,
} as const;
const PUSH_TOKEN_CACHE_KEY = "mk_push_token_cache";

type RefreshBucket = keyof typeof DATA_REFRESH_INTERVALS_MS;


function asString(value: unknown, fallback = "") {
  return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function getApiOrigin() {
  const baseUrl = getApiUrl().replace(/\/+$/, "");
  try {
    return new URL(baseUrl).origin;
  } catch {
    return baseUrl;
  }
}

function isLoopbackHost(hostname: string) {
  const host = hostname.trim().toLowerCase();
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "10.0.2.2"
  );
}

function normalizeUploadPath(input: string) {
  const cleaned = input.replace(/\\/g, "/").trim();
  if (!cleaned) return "";

  if (/^null$/i.test(cleaned) || /^undefined$/i.test(cleaned)) return "";

  // Accept filesystem-like or malformed paths and extract upload segment.
  const uploadMatch = cleaned.match(/\/uploads\/[^?#]*/i);
  if (uploadMatch?.[0]) {
    return uploadMatch[0]
      .replace(/^\/api\/uploads\//i, "/uploads/")
      .replace(/\/{2,}/g, "/");
  }

  if (/^uploads\//i.test(cleaned)) {
    return `/${cleaned}`.replace(/^\/api\/uploads\//i, "/uploads/").replace(/\/{2,}/g, "/");
  }

  return cleaned.startsWith("/") ? cleaned.replace(/\/{2,}/g, "/") : `/${cleaned.replace(/\/{2,}/g, "/")}`;
}

function encodeUrlSafely(url: string) {
  try {
    return encodeURI(url);
  } catch {
    return url;
  }
}

function toAbsoluteImagePath(value: unknown) {
  const path = asString(value).trim();
  if (!path) return "";
  if (/^null$/i.test(path) || /^undefined$/i.test(path)) return "";
  if (path.startsWith("file:") || path.startsWith("content:") || path.startsWith("data:")) return path;

  const apiOrigin = getApiOrigin();
  const apiProtocol = (() => {
    try {
      return new URL(apiOrigin).protocol;
    } catch {
      return "https:";
    }
  })();

  if (path.startsWith("http://") || path.startsWith("https://")) {
    try {
      const parsed = new URL(path.replace(/\\/g, "/"));
      const pathFromAbsolute = normalizeUploadPath(parsed.pathname);

      if (isLoopbackHost(parsed.hostname)) {
        return encodeUrlSafely(`${apiOrigin}${pathFromAbsolute}${parsed.search || ""}`);
      }

      // Prevent cleartext HTTP media failures when API host is HTTPS.
      if (parsed.protocol === "http:" && apiProtocol === "https:") {
        return encodeUrlSafely(`https://${parsed.host}${pathFromAbsolute}${parsed.search || ""}`);
      }

      return encodeUrlSafely(`${parsed.origin}${pathFromAbsolute}${parsed.search || ""}`);
    } catch {
      return path;
    }
  }

  const normalizedPath = normalizeUploadPath(path);
  return encodeUrlSafely(`${apiOrigin}${normalizedPath}`);
}

function normalizeCondition(value: unknown): BookCondition {
  const raw = asString(value, "Good");
  if (BOOK_CONDITIONS.includes(raw as BookCondition)) return raw as BookCondition;
  if (/new/i.test(raw)) return "Like New";
  if (/fair/i.test(raw)) return "Fair";
  if (/used/i.test(raw)) return "Used";
  return "Good";
}

function normalizeCategory(value: unknown): BookCategory {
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

function parseBookCategories(rawCategories: unknown, fallbackCategory: unknown): BookCategory[] {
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

function areStringArraysEqual(a: string[] = [], b: string[] = []) {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function areBooksEqual(a: Book, b: Book) {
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

function areCartItemsEqual(a: CartItem, b: CartItem) {
  return a.bookId === b.bookId && a.quantity === b.quantity;
}

function areOrdersEqual(a: Order, b: Order) {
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

function areChatMessagesEqual(a: ChatMessage, b: ChatMessage) {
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

function areChatMessageArraysEqual(a: ChatMessage[], b: ChatMessage[]) {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (!areChatMessagesEqual(a[i], b[i])) return false;
  }
  return true;
}

function mergeOlderChatMessages(existing: ChatMessage[], olderPage: ChatMessage[]) {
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

function areChatThreadsMetaEqual(a: ChatThread, b: ChatThread) {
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

function areNotificationsEqual(a: AppNotification, b: AppNotification) {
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

function isAuthError(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error || "");
  return /invalid token|not authenticated|jwt|401|user not found|403|forbidden/i.test(text);
}

function isTransientNetworkError(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error || "");
  return /failed to fetch api endpoint|network request failed|failed to fetch|timed out|timeout|load failed|cannot reach server/i.test(text);
}

function composePreciseLocation(place: ExpoLocation.LocationGeocodedAddress | null | undefined): string {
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

async function mapServerChatMessage(raw: Record<string, unknown>, myUserId?: string): Promise<ChatMessage> {
  const senderId = asString(raw.sender_id);
  const messageTypeRaw = asString(raw.message_type, "text").toLowerCase();
  const contentRaw = asString(raw.content);
  // Decrypt content if it's text and encrypted
  const decryptedContent = (messageTypeRaw === "text" && isEncrypted(contentRaw))
    ? await decryptData(contentRaw)
    : contentRaw;

  const content = decryptedContent.startsWith("[IMG]") ? decryptedContent.replace(/^\[IMG\]\s*/i, "").trim() : decryptedContent;
  const isImage = messageTypeRaw === "image" || decryptedContent.startsWith("[IMG]");
  const imageUrl = isImage ? toAbsoluteImagePath((raw.image_url as string) || content) || content : "";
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
    ? (raw.reactions as Array<Record<string, unknown>>)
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

function mapServerBook(raw: Record<string, unknown>): Book {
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
    sellerLocation: asString(raw.seller_location) || asString(raw.location_name) || "Location not set",
    sellerAvatar: toAbsoluteImagePath(raw.seller_avatar),
    pickupLocation: asString(raw.pickup_location),
    imageUri: toAbsoluteImagePath(raw.image_url),
    pdfUri: toAbsoluteImagePath(raw.pdf_url),
    createdAt: asString(raw.created_at, new Date().toISOString()),
    isSold: asString(raw.status) === "sold",
    negotiable: Boolean(raw.negotiable),
    distance: normalizedDistance,
    isSoftcopy,
  };
}

function mapServerProfile(raw: Record<string, unknown>): UserProfile {
  return {
    id: asString(raw.id),
    userId: asString(raw.user_id),
    name: asString(raw.name, "User"),
    phone: asString(raw.phone),
    location: asString(raw.location_name) || asString(raw.address),
    email: asString(raw.email),
    imageUri: toAbsoluteImagePath(raw.avatar_url),
    bio: asString(raw.bio),
    phoneVerified: Boolean(asString(raw.phone)),
    latitude: asNumber(raw.latitude, 27.7172),
    longitude: asNumber(raw.longitude, 85.324),
  };
}

function normalizeNotificationType(raw: unknown): AppNotification["type"] {
  const value = asString(raw).toLowerCase();
  if (value === "order") return "order";
  if (value === "chat") return "chat";
  if (value === "promo" || value === "offer") return "promo";
  return "system";
}

function mapServerNotification(raw: Record<string, unknown>): AppNotification {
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

const SEED_BOOKS: Book[] = [
  { id: "seed-1", title: "Seto Dharti", author: "Amar Neupane", price: 150, originalPrice: 350, condition: "Good", category: "Fiction", description: "A powerful Nepali novel exploring rural life.", sellerName: "Hari Sharma", sellerPhone: "9841234567", sellerLocation: "Kathmandu, Baneshwor", createdAt: new Date(Date.now() - 86400000 * 2).toISOString(), isSold: false, negotiable: true, distance: 1.2, isSoftcopy: false },
  { id: "seed-2", title: "Muna Madan", author: "Laxmi Prasad Devkota", price: 80, originalPrice: 200, condition: "Like New", category: "Literature", description: "Epic Nepali poem. Perfect condition.", sellerName: "Ramesh Kumar", sellerPhone: "9842345678", sellerLocation: "Dillibazar, Kathmandu", createdAt: new Date(Date.now() - 86400000 * 5).toISOString(), isSold: false, distance: 2.5, isSoftcopy: true },
  { id: "seed-3", title: "Physics Grade 12", author: "Multiple Authors", price: 90, originalPrice: 300, condition: "Good", category: "Education", description: "Complete Grade 12 physics textbook.", sellerName: "Sita Devi", sellerPhone: "9843456789", sellerLocation: "Patan, Lalitpur", createdAt: new Date(Date.now() - 86400000 * 1).toISOString(), isSold: false, negotiable: true, distance: 3.1, isSoftcopy: false },
  { id: "seed-4", title: "Atomic Habits", author: "James Clear", price: 170, originalPrice: 400, condition: "Like New", category: "Self-Help", description: "Build good habits. Near perfect condition.", sellerName: "Anita Rai", sellerPhone: "9845678901", sellerLocation: "Bhaktapur", createdAt: new Date(Date.now() - 86400000 * 3).toISOString(), isSold: false, distance: 4.5, isSoftcopy: true },
  { id: "seed-5", title: "The Alchemist", author: "Paulo Coelho", price: 55, originalPrice: 280, condition: "Fair", category: "Fiction", description: "Follow your dreams. Some wear.", sellerName: "Bikash Tamang", sellerPhone: "9844567890", sellerLocation: "New Road, Kathmandu", createdAt: new Date(Date.now() - 86400000 * 7).toISOString(), isSold: false, negotiable: true, distance: 0.8, isSoftcopy: false },
  { id: "seed-6", title: "CEE Entrance Guide", author: "Various", price: 60, originalPrice: 500, condition: "Good", category: "Education", description: "Engineering entrance prep guide.", sellerName: "Ramesh Kumar", sellerPhone: "9842345678", sellerLocation: "Dillibazar, Kathmandu", createdAt: new Date(Date.now() - 86400000 * 4).toISOString(), isSold: false, distance: 2.5, isSoftcopy: false },
  { id: "seed-7", title: "Think and Grow Rich", author: "Napoleon Hill", price: 110, originalPrice: 350, condition: "Like New", category: "Self-Help", description: "Classic self-help book. Excellent.", sellerName: "Anita Rai", sellerPhone: "9845678901", sellerLocation: "Bhaktapur", createdAt: new Date(Date.now() - 86400000 * 10).toISOString(), isSold: false, distance: 4.5, isSoftcopy: true },
  { id: "seed-8", title: "Deep Work", author: "Cal Newport", price: 45, originalPrice: 380, condition: "Used", category: "Technology", description: "Rules for focused success.", sellerName: "Suresh Thapa", sellerPhone: "9846789012", sellerLocation: "Kirtipur", createdAt: new Date(Date.now() - 86400000 * 6).toISOString(), isSold: false, negotiable: true, distance: 3.8, isSoftcopy: false },
  { id: "seed-9", title: "Basain", author: "Lil Bahadur Chettri", price: 65, originalPrice: 180, condition: "Good", category: "Literature", description: "Nepali classic about migration.", sellerName: "Hari Sharma", sellerPhone: "9841234567", sellerLocation: "Kathmandu, Baneshwor", createdAt: new Date(Date.now() - 86400000 * 8).toISOString(), isSold: false, distance: 1.2, isSoftcopy: false },
  { id: "seed-10", title: "Business Studies", author: "CDC Nepal", price: 50, originalPrice: 250, condition: "Fair", category: "Education", description: "Grade 12 business studies textbook.", sellerName: "Sita Devi", sellerPhone: "9843456789", sellerLocation: "Patan, Lalitpur", createdAt: new Date(Date.now() - 86400000 * 9).toISOString(), isSold: false, negotiable: true, distance: 3.1, isSoftcopy: false },
];

export function AppProvider({ children }: { children: ReactNode }) {
  const [books, setBooks] = useState<Book[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [chats, setChats] = useState<ChatThread[]>([]);
  const [typingByChat, setTypingByChat] = useState<Record<string, string>>({});
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [theme, setThemeState] = useState<ThemeName>("system");
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [isGoogleAuthInProgress, setIsGoogleAuthInProgress] = useState(false);
  const [hasSeenOnboarding, setHasSeenOnboardingState] = useState(false);
  const [hasSeenCart, setHasSeenCart] = useState(false);
  const [browseNewBooksCount, setBrowseNewBooksCount] = useState(0);
  const [profile, setProfile] = useState<UserProfile>({
    name: "User", phone: "", location: "", email: "", phoneVerified: false,
  });
  const [isLoading, setIsLoading] = useState(true);
  const socketRef = useRef<Socket | null>(null);
  const typingTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const isAppActiveRef = useRef(AppState.currentState === "active");
  const refreshBooksPromiseRef = useRef<Promise<Book[]> | null>(null);
  const refreshCartPromiseRef = useRef<Promise<CartItem[]> | null>(null);
  const refreshOrdersPromiseRef = useRef<Promise<Order[]> | null>(null);
  const refreshChatsPromiseRef = useRef<Promise<ChatThread[]> | null>(null);
  const refreshNotificationsPromiseRef = useRef<Promise<AppNotification[]> | null>(null);
  const lastRefreshAtRef = useRef<Record<RefreshBucket, number>>({
    books: 0,
    cart: 0,
    orders: 0,
    notifications: 0,
  });
  const markRefresh = useCallback((bucket: RefreshBucket) => {
    lastRefreshAtRef.current[bucket] = Date.now();
  }, []);

  const shouldRefresh = useCallback((bucket: RefreshBucket) => {
    const last = lastRefreshAtRef.current[bucket] || 0;
    return Date.now() - last >= DATA_REFRESH_INTERVALS_MS[bucket];
  }, []);

  const isWeb = Platform.OS === "web";

  // Shared lock for Google OAuth processing to prevent duplicate sign-in handling.
  // Used by both the deep-link callback screen and the manual googleLogin() flow.
  const googleLoginProcessingRef = useRef(false);
  // When the user explicitly logs out, a stale OAuth result must not silently sign
  // them back in. The flag is cleared on the next explicit login attempt.
  const hasUserLoggedOutRef = useRef(false);

  // Shared post-auth state transition: profile first (decides the initial route),
  // then the rest of the user's data in the background.
  async function applyAuthSession() {
    await refreshProfile();
    setIsLoggedIn(true);
    setHasSeenOnboardingState(true);
    await AsyncStorage.setItem("mk_onboarding", "true");
    void Promise.allSettled([
      refreshBooks(),
      refreshCart(),
      refreshOrders(),
      refreshChats(),
      refreshNotifications(),
      refreshFavorites(),
    ]).then(() => {
      void syncPreciseLocation();
    });
  }

  async function completeGoogleOAuthCallback(payload: {
    code?: string;
    idToken?: string;
    accessToken?: string;
    error?: string;
    errorDescription?: string;
  }): Promise<boolean> {
    if (googleLoginProcessingRef.current) return true;
    if (isLoggedIn) return true;
    if (hasUserLoggedOutRef.current) return false;

    googleLoginProcessingRef.current = true;
    setIsGoogleAuthInProgress(true);
    try {
      const oauthError = asString(payload.errorDescription) || asString(payload.error);
      if (oauthError) throw new Error(oauthError);

      const code = asString(payload.code);
      if (!code) {
        throw new Error("Google sign-in callback did not include an authorization code.");
      }

      const auth = await completeOAuthCode(code);
      if (!auth.ok) throw new Error(auth.message || "Google sign-in failed");

      await applyAuthSession();
      router.replace("/(tabs)");
      void trackFunnelStep("login", "success", { method: "google", source: "oauthredirect" });
      return true;
    } catch (error) {
      console.warn("Google login failed", error);
      void trackFunnelStep("login", "failed", { method: "google", reason: "oauth_error" });
      void trackApiFailure("/auth/google", error, { stage: "google_login" });
      return false;
    } finally {
      googleLoginProcessingRef.current = false;
      setTimeout(() => setIsGoogleAuthInProgress(false), 800);
    }
  }

  const colors = themes[theme];

  function disconnectRealtime() {
    if (!socketRef.current) return;
    socketRef.current.removeAllListeners();
    socketRef.current.disconnect();
    socketRef.current = null;
    Object.values(typingTimersRef.current).forEach((timer) => clearTimeout(timer));
    typingTimersRef.current = {};
    setTypingByChat((prev) => (Object.keys(prev).length > 0 ? {} : prev));
  }

  async function handleRealtimeEvent(payload: RealtimePayload) {
    const eventType = asString(payload.type);
    if (!eventType) return;

    if (eventType === "new_message") {
      const chatId = asString(payload.chatId);
      const rawMessage =
        (payload.message as Record<string, unknown> | undefined) || {};
      const senderId = asString(rawMessage.sender_id);
      const senderName = asString(rawMessage.sender_name, "Seller");
      const mappedMessage = await mapServerChatMessage(rawMessage, profile.id);
      const messageType = mappedMessage.type || "text";
      const previewText = messageType === "image" ? "[IMG] Photo" : mappedMessage.text;
      const createdAt = asString(rawMessage.created_at, new Date().toISOString());
      const messageId = asString(rawMessage.id, `rt-${Date.now()}`);
      if (!chatId || (!mappedMessage.text && messageType !== "image")) return;

      const isMine = Boolean(profile.id) && senderId === profile.id;

      setChats((prev) => {
        let chatFound = false;
        const next = prev.map((chat) => {
          if (chat.id !== chatId) return chat;
          chatFound = true;
          const alreadyExists = chat.messages.some((m) => m.id === messageId);
          if (alreadyExists) {
            return {
              ...chat,
              lastMessage: previewText,
              lastMessageTime: createdAt,
            };
          }
          return {
            ...chat,
            messages: [
              ...chat.messages,
              { ...mappedMessage, id: messageId, senderId: isMine ? "me" : "seller", timestamp: createdAt },
            ],
            lastMessage: previewText,
            lastMessageTime: createdAt,
            unreadCount: isMine ? chat.unreadCount : chat.unreadCount + 1,
          };
        });

        if (chatFound) return next;
        return prev;
      });

      if (!isMine) {
        addNotificationInternal({
          title: `New message from ${senderName}`,
          body: messageType === "image" ? "Photo" : mappedMessage.text,
          type: "chat",
          referenceId: chatId,
        });
      }
      return;
    }

    if (eventType === "message_updated" || eventType === "message_deleted" || eventType === "message_reaction") {
      const chatId = asString(payload.chatId);
      const messageId = asString(payload.messageId);
      const rawMessage = (payload.message as Record<string, unknown> | undefined) || {};
      if (!chatId || !messageId) return;
      const mappedMessage = await mapServerChatMessage(rawMessage, profile.id);
      const previewText = mappedMessage.type === "image" ? "[IMG] Photo" : mappedMessage.text;
      setChats((prev) =>
        prev.map((chat) => {
          if (chat.id !== chatId) return chat;
          const updatedMessages = chat.messages.map((message) =>
            message.id === messageId ? { ...message, ...mappedMessage, id: messageId } : message,
          );
          const isLastMessage = updatedMessages.length > 0 && updatedMessages[updatedMessages.length - 1]?.id === messageId;
          return {
            ...chat,
            messages: updatedMessages,
            lastMessage: isLastMessage ? previewText : chat.lastMessage,
          };
        }),
      );
      return;
    }

    if (eventType === "messages_read") {
      const chatId = asString(payload.chatId);
      const readerId = asString(payload.readerId);
      if (!chatId || !readerId || (profile.id && readerId === profile.id)) return;
      setChats((prev) =>
        prev.map((chat) => {
          if (chat.id !== chatId) return chat;
          return {
            ...chat,
            messages: chat.messages.map((message) =>
              message.senderId === "me" ? { ...message, isRead: true } : message,
            ),
          };
        }),
      );
      return;
    }

    if (eventType === "presence") {
      const userId = asString(payload.userId);
      if (!userId) return;
      const isOnline =
        asString(payload.isOnline) === "1" ||
        asString(payload.isOnline) === "true" ||
        payload.isOnline === true ||
        asNumber(payload.isOnline) === 1;
      const lastSeenAt = asString(payload.lastSeenAt, new Date().toISOString());
      setChats((prev) =>
        prev.map((chat) =>
          chat.otherUserId === userId
            ? {
              ...chat,
              otherUserOnline: isOnline,
              otherUserLastSeen: lastSeenAt,
            }
            : chat,
        ),
      );
      return;
    }

    if (eventType === "typing") {
      const chatId = asString(payload.chatId);
      const senderId = asString(payload.userId);
      const senderName = asString(payload.sender_name, "User");
      const isTyping = Boolean(payload.isTyping);
      if (!chatId || !senderId || (profile.id && senderId === profile.id)) return;

      setTypingByChat((prev) => {
        if (isTyping) {
          if (prev[chatId] === senderName) return prev;
          return { ...prev, [chatId]: senderName };
        }
        if (!prev[chatId]) return prev;
        const next = { ...prev };
        delete next[chatId];
        return next;
      });

      const existing = typingTimersRef.current[chatId];
      if (existing) clearTimeout(existing);
      if (isTyping) {
        typingTimersRef.current[chatId] = setTimeout(() => {
          setTypingByChat((prev) => {
            if (!prev[chatId]) return prev;
            const next = { ...prev };
            delete next[chatId];
            return next;
          });
          delete typingTimersRef.current[chatId];
        }, 2200);
      }
      return;
    }

    if (eventType === "payment_status") {
      const order = (payload.order as Record<string, unknown> | undefined) || {};
      const orderNo = asString(order.order_number, "order");
      const paymentStatus = asString(order.payment_status, "pending");
      addNotificationInternal({
        title: "Payment Status Update",
        body: `Order #${orderNo}: ${paymentStatus}`,
        type: "order",
        referenceId: orderNo,
      });
      void refreshOrders().catch(() => { });
      return;
    }

    if (eventType === "new_book") {
      const rawBook = (payload.book as Record<string, unknown> | undefined) || {};
      const newBook = mapServerBook(rawBook);
      setBooks((prev) => {
        const alreadyExists = prev.some((b) => b.id === newBook.id);
        if (alreadyExists) return prev;
        return [newBook, ...prev];
      });
      setBrowseNewBooksCount((prev) => prev + 1);
      return;
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  // Supabase owns the session lifecycle. Mirror explicit sign-outs performed
  // outside this provider (revoked refresh token, another tab) and keep the
  // Socket.IO handshake token fresh after a background refresh.
  useEffect(() => {
    const unsubscribe = onAuthStateChange((event) => {
      if (event === "SIGNED_OUT" && !hasUserLoggedOutRef.current) {
        setIsLoggedIn(false);
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!isLoggedIn) return;
    void syncPushToken();
  }, [isLoggedIn, profile.id]);

  useEffect(() => {
    let mounted = true;

    async function connectRealtime() {
      if (!isLoggedIn) {
        disconnectRealtime();
        return;
      }

      const token = (await getStoredAuthToken()) || "";
      if (!token || !mounted) return;

      disconnectRealtime();
      socketRef.current = createRealtimeSocket({
        token,
        onEvent: handleRealtimeEvent,
      });
    }

    connectRealtime();

    return () => {
      mounted = false;
      disconnectRealtime();
    };
  }, [isLoggedIn, profile.id]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      isAppActiveRef.current = nextState === "active";
    });
    return () => {
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      if (!isAppActiveRef.current) return;

      const tasks: Array<Promise<unknown>> = [];
      if (isLoggedIn) {
        const hasLiveRealtime = Boolean(socketRef.current?.connected);
        if (shouldRefresh("books")) tasks.push(refreshBooks());
        if (shouldRefresh("cart")) tasks.push(refreshCart());
        if (shouldRefresh("orders")) tasks.push(refreshOrders());
        if (!hasLiveRealtime && shouldRefresh("notifications")) {
          tasks.push(refreshNotifications());
        }
        if (tasks.length > 0) {
          void Promise.allSettled(tasks);
        }
        return;
      }
      if (shouldRefresh("books")) {
        void refreshBooks().catch(() => { });
      }
    }, 30000);

    return () => clearInterval(timer);
  }, [isLoggedIn, profile.latitude, profile.longitude, profile.id, shouldRefresh]);

  async function refreshBooks() {
    if (refreshBooksPromiseRef.current) return refreshBooksPromiseRef.current;

    const task = (async () => {
      const hasCoords =
        Number.isFinite(profile.latitude) &&
        Number.isFinite(profile.longitude);
      let response: { books: Array<Record<string, unknown>> };
      try {
        response = await getBooksApi(
          hasCoords
            ? { lat: profile.latitude, lng: profile.longitude }
            : undefined,
        );
      } catch (error) {
        if (isTransientNetworkError(error)) {
          return books;
        }
        throw error;
      }
      const mapped = (response.books || []).map((b) =>
        mapServerBook(b as Record<string, unknown>),
      );
      setBooks((prev) => {
        const prevById = new Map(prev.map((book) => [book.id, book]));
        let changed = prev.length !== mapped.length;
        const next = mapped.map((incoming, index) => {
          if (prev[index]?.id !== incoming.id) changed = true;
          const existing = prevById.get(incoming.id);
          if (!existing) {
            changed = true;
            return incoming;
          }
          if (areBooksEqual(existing, incoming)) return existing;
          changed = true;
          return incoming;
        });
        return changed ? next : prev;
      });
      markRefresh("books");
      return mapped;
    })();

    refreshBooksPromiseRef.current = task;
    try {
      return await task;
    } finally {
      if (refreshBooksPromiseRef.current === task) {
        refreshBooksPromiseRef.current = null;
      }
    }
  }

  async function refreshProfile() {
    const userId = await getCurrentUserId();
    if (!userId) throw new Error("Not authenticated");
    const { data, error } = await supabase
      .from("users")
      .select("*")
      .eq("id", userId)
      .single();
    if (error) throw new Error(`Failed to load profile: ${error.message}`);
    const mapped = mapServerProfile(data);
    setProfile(mapped);
    return mapped;
  }

  async function refreshCart() {
    if (refreshCartPromiseRef.current) return refreshCartPromiseRef.current;

    const task = (async () => {
      const response = await getCartApi();
      const mapped = (response.items || []).map((i) => ({
        bookId: asString(i.book_id),
        quantity: Math.max(1, asNumber(i.quantity, 1)),
      }));
      setCart((prev) => {
        if (prev.length !== mapped.length) return mapped;
        for (let i = 0; i < prev.length; i += 1) {
          if (!areCartItemsEqual(prev[i], mapped[i])) return mapped;
        }
        return prev;
      });
      markRefresh("cart");
      return mapped;
    })();

    refreshCartPromiseRef.current = task;
    try {
      return await task;
    } finally {
      if (refreshCartPromiseRef.current === task) {
        refreshCartPromiseRef.current = null;
      }
    }
  }

  async function refreshOrders() {
    if (refreshOrdersPromiseRef.current) return refreshOrdersPromiseRef.current;

    const task = (async () => {
      const response = await getOrdersApi("bought");
      const mapped: Order[] = (response.orders || []).map((o) => {
        const order = o as Record<string, unknown>;
        const rawItems = Array.isArray(order.items) ? order.items : [];
        return {
          id: asString(order.id),
          items: rawItems.map((item) => {
            const row = item as Record<string, unknown>;
            return {
              book: {
                id: asString(row.book_id),
                title: asString(row.title, "Book"),
                author: asString(row.author, "Unknown"),
                price: asNumber(row.price),
                originalPrice: asNumber(row.price),
                condition: normalizeCondition(row.condition),
                category: "Fiction",
                description: "",
                sellerName: "",
                sellerPhone: "",
                sellerLocation: "",
                imageUri: toAbsoluteImagePath(row.image_url),
                createdAt: new Date().toISOString(),
                isSold: false,
              },
              quantity: asNumber(row.quantity, 1),
            };
          }),
          totalAmount: asNumber(order.total_amount),
          paymentMethod: asString(order.payment_method) === "khalti" ? "khalti" : "esewa",
          status: asString(order.payment_status) !== "completed"
            ? "pending"
            : asString(order.delivery_status) === "delivered"
              ? "delivered"
              : "confirmed",
          createdAt: asString(order.created_at, new Date().toISOString()),
        };
      });
      setOrders((prev) => {
        if (prev.length !== mapped.length) return mapped;
        for (let i = 0; i < prev.length; i += 1) {
          if (!areOrdersEqual(prev[i], mapped[i])) return mapped;
        }
        return prev;
      });
      markRefresh("orders");
      return mapped;
    })();

    refreshOrdersPromiseRef.current = task;
    try {
      return await task;
    } finally {
      if (refreshOrdersPromiseRef.current === task) {
        refreshOrdersPromiseRef.current = null;
      }
    }
  }

  async function refreshChats() {
    if (refreshChatsPromiseRef.current) return refreshChatsPromiseRef.current;

    const task = (async () => {
      const response = await getChatsApi();
      const mapped: ChatThread[] = await Promise.all((response.chats || []).map(async (c) => {
        const row = c as Record<string, unknown>;
        const rawLastMsg = asString(row.last_message);
        const lastMessage = isEncrypted(rawLastMsg) ? await decryptData(rawLastMsg) : rawLastMsg;
        return {
          id: asString(row.id),
          bookId: asString(row.book_id),
          bookTitle: asString(row.book_title, "Book"),
          otherUserId: asString(row.other_id),
          otherUserName: asString(row.other_name, "Seller"),
          otherUserAvatar: toAbsoluteImagePath(row.other_avatar),
          otherUserOnline:
            asString(row.other_online) === "1" ||
            asString(row.other_online).toLowerCase() === "true" ||
            asNumber(row.other_online) === 1,
          otherUserLastSeen: asString(row.other_last_seen),
          messages: [],
          lastMessage,
          lastMessageTime: asString(row.last_message_at),
          unreadCount: asNumber(row.unread_count),
        };
      }));
      // Send notification for new unread messages
      setChats((prev) => {
        const prevById = new Map(prev.map((chat) => [chat.id, chat]));
        let changed = prev.length !== mapped.length;
        const next = mapped.map((incomingChat, index) => {
          if (prev[index]?.id !== incomingChat.id) changed = true;
          const existing = prevById.get(incomingChat.id);
          const prevUnread = existing?.unreadCount || 0;
          if (incomingChat.unreadCount > prevUnread && incomingChat.lastMessage) {
            addNotificationInternal({
              title: `New message from ${incomingChat.otherUserName} ðŸ’¬`,
              body: incomingChat.lastMessage,
              type: "chat",
            });
          }
          if (!existing) {
            changed = true;
            return incomingChat;
          }
          const mergedChat: ChatThread = {
            ...incomingChat,
            messages: existing.messages,
          };
          if (areChatThreadsMetaEqual(existing, mergedChat) && existing.messages === mergedChat.messages) {
            return existing;
          }
          changed = true;
          return mergedChat;
        });
        return changed ? next : prev;
      });
      return mapped;
    })();

    refreshChatsPromiseRef.current = task;
    try {
      return await task;
    } finally {
      if (refreshChatsPromiseRef.current === task) {
        refreshChatsPromiseRef.current = null;
      }
    }
  }

  async function refreshNotifications() {
    if (refreshNotificationsPromiseRef.current) return refreshNotificationsPromiseRef.current;

    const task = (async () => {
      const response = await getNotificationsApi();
      const mapped = (response.notifications || []).map((n) =>
        mapServerNotification(n as Record<string, unknown>),
      );
      setNotifications((prev) => {
        if (prev.length !== mapped.length) return mapped;
        for (let i = 0; i < prev.length; i += 1) {
          if (!areNotificationsEqual(prev[i], mapped[i])) return mapped;
        }
        return prev;
      });
      markRefresh("notifications");
      return mapped;
    })();

    refreshNotificationsPromiseRef.current = task;
    try {
      return await task;
    } finally {
      if (refreshNotificationsPromiseRef.current === task) {
        refreshNotificationsPromiseRef.current = null;
      }
    }
  }

  async function refreshFavorites() {
    const userId = await getCurrentUserId();
    if (!userId) return [];
    try {
      const response = await getFavoritesApi();
      const ids = response.map((f: any) => String(f.id || f.bookId || "")).filter(Boolean);
      setFavorites(ids);
      return ids;
    } catch (error) {
      console.error("Failed to fetch favorites:", error);
      return [];
    }
  }

  const toggleFavorite = useCallback(async (bookId: string) => {
    if (!isLoggedIn) return;
    const isFav = favorites.includes(bookId);
    setFavorites(prev => isFav ? prev.filter(id => id !== bookId) : [...prev, bookId]);
    try {
      if (isFav) {
        await removeFavoriteApi(bookId);
      } else {
        await addFavoriteApi(bookId);
      }
    } catch (error) {
      setFavorites(prev => isFav ? [...prev, bookId] : prev.filter(id => id !== bookId));
    }
  }, [isLoggedIn, favorites]);

  const isFavorite = useCallback((bookId: string) => {
    return favorites.includes(bookId);
  }, [favorites]);

  async function syncPreciseLocation() {
    if (!isLoggedIn) return;
    try {
      const locationResult = await requestPreciseLocation();
      if (!locationResult.granted) return;
      const latitude = locationResult.latitude;
      const longitude = locationResult.longitude;

      let locationName = "";
      try {
        const places = await ExpoLocation.reverseGeocodeAsync({ latitude, longitude });
        locationName = composePreciseLocation(places[0]);
      } catch {
        // Keep coordinates only if reverse geocoding fails.
      }

      await updateLocationApi({ latitude, longitude, locationName: locationName || undefined });
      setProfile((prev) => ({
        ...prev,
        latitude,
        longitude,
        location: locationName || prev.location || "Location set",
      }));
    } catch {
      // Ignore location sync failure.
    }
  }

  async function syncPushToken() {
    if (!notificationsModule) return;
    try {
      let { status } = await notificationsModule.getPermissionsAsync();
      if (status !== "granted") {
        const requested = await notificationsModule.requestPermissionsAsync();
        status = requested.status;
      }
      if (status !== "granted") return;

      const tokenPayload = await notificationsModule.getDevicePushTokenAsync();
      const token = typeof tokenPayload?.data === "string" ? tokenPayload.data.trim() : "";
      if (!token) return;

      const tokenFingerprint = `${Platform.OS}:${token}`;
      const cachedFingerprint = await AsyncStorage.getItem(PUSH_TOKEN_CACHE_KEY);
      if (cachedFingerprint === tokenFingerprint) return;

      await registerPushTokenApi(token, Platform.OS);
      await AsyncStorage.setItem(PUSH_TOKEN_CACHE_KEY, tokenFingerprint);
    } catch (error) {
      console.warn("Push token registration failed", error);
    }
  }

  async function loadData() {
    try {
      const [savedTheme, savedOnboarding, sessionResult] = await Promise.all([
        AsyncStorage.getItem("mk_theme"),
        AsyncStorage.getItem("mk_onboarding"),
        supabase.auth.getSession(),
      ]);

      if (savedTheme && savedTheme in themes) {
        setThemeState(savedTheme as ThemeName);
      } else {
        setThemeState("system");
      }
      if (savedOnboarding === "true") setHasSeenOnboardingState(true);

      const session = sessionResult.data.session;
      if (session) {
        try {
          // Only wait for mandatory profile info to determine initial route
          await refreshProfile();
          setIsLoggedIn(true);

          // Fetch everything else in background to hide splash faster
          void Promise.allSettled([
            refreshBooks(),
            refreshCart(),
            refreshOrders(),
            refreshChats(),
            refreshNotifications(), refreshFavorites(),
          ]).then(() => {
            void syncPreciseLocation();
          });
        } catch (error) {
          if (isAuthError(error)) {
            // Session/row rejected by the backend; clear it so the UI is truthful.
            await supabase.auth.signOut({ scope: "local" }).catch(() => {});
            setIsLoggedIn(false);
            void refreshBooks().catch(() => setBooks(SEED_BOOKS));
          } else if (isTransientNetworkError(error)) {
            // Supabase is slow / offline â€” keep the user logged in optimistically
            // and retry the profile fetch in the background.
            console.warn("Profile service unreachable during startup, keeping session optimistic:", error instanceof Error ? error.message : error);
            setIsLoggedIn(true);
            void refreshBooks().catch(() => setBooks(SEED_BOOKS));
            setTimeout(() => {
              void refreshProfile().catch(() => { });
            }, 5000);
          } else {
            console.warn("Profile validation failed, keeping Supabase session:", error instanceof Error ? error.message : error);
            setIsLoggedIn(true);
            void refreshBooks().catch(() => setBooks(SEED_BOOKS));
          }
        }
      } else {
        setIsLoggedIn(false);
        void refreshBooks().catch(() => setBooks(SEED_BOOKS));
      }
    } catch (e) {
      console.error("Load error:", e);
    } finally {
      setIsLoading(false);
      // Setup notifications in background
      void (async () => {
        try {
          if (!notificationsModule) return;
          const { status } = await notificationsModule.getPermissionsAsync();
          if (status !== 'granted') {
            await notificationsModule.requestPermissionsAsync();
          }
          if (Platform.OS === "android") {
            await notificationsModule.setNotificationChannelAsync("default", {
              name: "Default",
              importance: notificationsModule.AndroidImportance.MAX,
              vibrationPattern: [0, 250, 250, 250],
              lightColor: "#2563EB",
              sound: "default",
            });
          }
        } catch (err) {
          console.warn("Notification permissions failed", err);
        }
      })();
    }
  }

  async function setTheme(t: ThemeName) {
    setThemeState(t);
    await AsyncStorage.setItem("mk_theme", t);
  }
  async function setHasSeenOnboarding(v: boolean) {
    setHasSeenOnboardingState(v);
    await AsyncStorage.setItem("mk_onboarding", v ? "true" : "false");
    if (v) {
      void trackFunnelStep("onboarding", "completed");
    }
  }

  async function login(email: string, password: string): Promise<boolean> {
    if (!email || !password) {
      void trackFunnelStep("login", "validation_failed");
      return false;
    }
    const startedAt = Date.now();
    void trackButtonClick("login_submit", { screenName: "/login" });
    void trackFunnelStep("login", "started", { method: "password" });
    hasUserLoggedOutRef.current = false;
    try {
      const auth = await signInWithEmail(email, password);
      if (!auth.ok) {
        void trackFunnelStep("login", "failed", { reason: auth.reason || "auth_error", durationMs: Date.now() - startedAt });
        if (auth.message) console.warn(`[Auth] Sign-in rejected: ${auth.message}`);
        return false;
      }
      await applyAuthSession();
      void trackFunnelStep("login", "success", { durationMs: Date.now() - startedAt });
      return true;
    } catch (error) {
      void trackFunnelStep("login", "failed", { reason: "api_error", durationMs: Date.now() - startedAt });
      void trackApiFailure("/auth/login", error, { stage: "login" });
      return false;
    }
  }

  async function signup(name: string, email: string, password: string): Promise<boolean> {
    if (!name || !email || !password) {
      void trackFunnelStep("signup", "validation_failed");
      return false;
    }
    const startedAt = Date.now();
    void trackButtonClick("signup_submit", { screenName: "/signup" });
    void trackFunnelStep("signup", "started");
    try {
      const auth = await signUpWithEmail(name, email, password);
      if (!auth.ok) {
        void trackFunnelStep("signup", "failed", { reason: auth.reason || "auth_error", durationMs: Date.now() - startedAt });
        if (auth.message) console.warn(`[Auth] Sign-up rejected: ${auth.message}`);
        return false;
      }
      // When email confirmation is disabled in Supabase the sign-up already returns a
      // session; treat that as a completed login instead of asking for an OTP.
      const { data } = await supabase.auth.getSession();
      if (data.session) await applyAuthSession();
      void trackFunnelStep("signup", "success", { durationMs: Date.now() - startedAt });
      return true;
    } catch (error) {
      console.error("Signup failed", error);
      void trackFunnelStep("signup", "failed", { reason: "api_error", durationMs: Date.now() - startedAt });
      void trackApiFailure("/auth/signup", error, { stage: "signup" });
      return false;
    }
  }

  async function verifySignupOtp(email: string, code: string): Promise<{ ok: boolean; message?: string }> {
    const auth = await verifyEmailOtp(email, code, "signup");
    if (!auth.ok) return { ok: false, message: auth.message };
    await applyAuthSession();
    void trackFunnelStep("signup_verification", "success");
    return { ok: true };
  }

  async function resendSignupCode(email: string): Promise<{ ok: boolean; message?: string }> {
    const auth = await resendSignupOtp(email);
    return auth.ok ? { ok: true } : { ok: false, message: auth.message };
  }

  async function googleLogin(): Promise<boolean> {
    if (googleLoginProcessingRef.current) return false;
    void trackButtonClick("google_login_submit", { screenName: "/login" });
    void trackFunnelStep("login", "started", { method: "google" });
    googleLoginProcessingRef.current = true;
    hasUserLoggedOutRef.current = false;
    setIsGoogleAuthInProgress(true);
    try {
      const url = await startOAuth("google");
      if (!url) {
        throw new Error("Google sign-in is not configured. Enable the Google provider in Supabase Auth.");
      }

      // On web the OAuth round-trip leaves the SPA and comes back through /oauthredirect;
      // on native the in-app browser returns the deep link here directly.
      if (isWeb) {
        const browser = globalThis as unknown as { location?: { assign: (url: string) => void } };
        browser.location?.assign(url);
        return true;
      }

      const result = await openOAuthUrl(url);
      if (result.type !== "success" || !("url" in result) || !result.url) {
        if (result.type === "cancel" || result.type === "dismiss") return false;
        throw new Error("Google sign-in did not return an authorization code.");
      }

      const auth = await completeOAuth(result.url);
      if (!auth.ok) throw new Error(auth.message || "Google sign-in failed");

      await applyAuthSession();
      router.replace("/(tabs)");
      void trackFunnelStep("login", "success", { method: "google" });
      return true;
    } catch (error) {
      console.warn("Google login failed", error);
      void trackFunnelStep("login", "failed", { method: "google", reason: "oauth_error" });
      void trackApiFailure("/auth/google", error, { stage: "google_login" });
      return false;
    } finally {
      googleLoginProcessingRef.current = false;
      setTimeout(() => setIsGoogleAuthInProgress(false), 800);
    }
  }

  async function logout() {
    // Mark the explicit logout so a stale OAuth callback cannot sign the user back in.
    hasUserLoggedOutRef.current = true;
    disconnectRealtime();
    try {
      const auth = await supabaseSignOut();
      if (!auth.ok) console.warn(`[Auth] Sign-out failed: ${auth.message}`);
    } catch (error) {
      console.warn("[Auth] Sign-out failed", error);
    }
    await AsyncStorage.removeItem(PUSH_TOKEN_CACHE_KEY);
    setIsLoggedIn(false);
    setCart([]);
    setOrders([]);
    setChats([]);
    setNotifications([]);
    setProfile({ name: "User", phone: "", location: "", email: "", phoneVerified: false });
    try {
      await refreshBooks();
    } catch {
      setBooks(SEED_BOOKS);
    }
    void trackEvent("logout", { screenName: "/settings" });
  }

  function addNotificationInternal(n: Omit<AppNotification, "id" | "createdAt" | "read">) {
    setNotifications(prev => [
      { ...n, id: `notif-${Date.now()}-${Math.random()}`, createdAt: new Date().toISOString(), read: false },
      ...prev,
    ]);
    if (!notificationsModule) return;
    notificationsModule.scheduleNotificationAsync({
      content: {
        title: n.title,
        body: n.body,
        sound: true,
      },
      trigger: { type: "timeInterval" as any, seconds: 1 } as any,
    }).catch(() => { });
  }

  function addNotification(n: Omit<AppNotification, "id" | "createdAt" | "read">) {
    addNotificationInternal(n);
  }

  function markBrowseSeen() {
    setBrowseNewBooksCount(0);
  }

  async function addBook(bookData: Omit<Book, "id" | "createdAt" | "isSold">, signal?: AbortSignal) {
    const response = await createBookApi({
      title: bookData.title,
      author: bookData.author,
      description: bookData.description,
      category: bookData.category,
      categories: bookData.categories,
      condition: bookData.condition,
      price: bookData.price,
      original_price: bookData.originalPrice,
      negotiable: Boolean(bookData.negotiable),
      is_softcopy: Boolean(bookData.isSoftcopy),
      imageUri: bookData.imageUri,
      pdfUri: bookData.pdfUri,
      pickup_location: bookData.pickupLocation,
    }, signal);
    const createdId = asString((response as Record<string, unknown>).id, `local-${Date.now()}`);
    const optimisticBook: Book = {
      ...bookData,
      id: createdId,
      author: String(bookData.author || "").trim(),
      sellerName: profile.name || bookData.sellerName || "Seller",
      sellerPhone: profile.userId || profile.phone || profile.id || bookData.sellerPhone,
      sellerLocation: bookData.sellerLocation || profile.location || "Location not set",
      sellerAvatar: profile.imageUri,
      createdAt: new Date().toISOString(),
      isSold: false,
      distance: undefined,
    };
    setBooks((prev) => [optimisticBook, ...prev.filter((book) => book.id !== createdId)]);
    void refreshBooks().catch(() => { });
    // Increment browse badge â€” new book listed
    setBrowseNewBooksCount(prev => prev + 1);
  }

  async function updateBook(
    id: string,
    payload: {
      title?: string;
      author?: string;
      price?: number;
      description?: string;
      condition?: BookCondition;
      status?: "active" | "sold";
      imageUri?: string;
      pdfUri?: string;
    },
  ) {
    const previous = books.find((book) => book.id === id);
    setBooks((prev) =>
      prev.map((book) =>
        book.id === id
          ? {
            ...book,
            title: payload.title ?? book.title,
            author: payload.author !== undefined ? payload.author : book.author,
            price: payload.price ?? book.price,
            description: payload.description ?? book.description,
            condition: payload.condition ?? book.condition,
            isSold: payload.status ? payload.status === "sold" : book.isSold,
            imageUri: payload.imageUri ?? book.imageUri,
            pdfUri: payload.pdfUri ?? book.pdfUri,
          }
          : book,
      ),
    );
    try {
      await updateBookApi(id, payload);
      void refreshBooks().catch(() => { });
    } catch (error) {
      if (previous) {
        setBooks((prev) => prev.map((book) => (book.id === id ? previous : book)));
      }
      throw error;
    }
  }

  async function removeBook(id: string) {
    const previous = books.find((book) => book.id === id);
    setBooks((prev) =>
      prev.map((book) => (book.id === id ? { ...book, isSold: true } : book)),
    );
    try {
      await updateBookApi(id, { status: "sold" });
      void refreshBooks().catch(() => { });
    } catch (error) {
      if (previous) {
        setBooks((prev) => prev.map((book) => (book.id === id ? previous : book)));
      }
      throw error;
    }
  }

  async function addToCart(bookId: string) {
    const targetBook = books.find((b) => b.id === bookId);
    const isOwnListing =
      !!targetBook &&
      (
        targetBook.sellerPhone === profile.id ||
        targetBook.sellerPhone === profile.userId ||
        targetBook.sellerPhone === profile.phone
      );
    if (isOwnListing) {
      void trackFunnelStep("cart", "blocked", { reason: "own_listing" });
      throw new Error("You cannot add your own listing to cart.");
    }
    const previousCart = cart;
    setHasSeenCart(false);
    setCart((prev) => {
      const existing = prev.find((item) => item.bookId === bookId);
      if (existing) {
        return prev.map((item) =>
          item.bookId === bookId ? { ...item, quantity: item.quantity + 1 } : item,
        );
      }
      return [...prev, { bookId, quantity: 1 }];
    });
    try {
      await addToCartApi(bookId);
      void trackEvent("cart_add", {
        screenName: "/(tabs)/cart",
        properties: {
          bookId,
          sellerId: targetBook?.sellerPhone || "",
        },
      });
    } catch (error) {
      setCart(previousCart);
      void trackApiFailure("/api/cart", error, { action: "add", bookId });
      throw error;
    }
    void refreshCart().catch(() => { });
    const bookTitle = targetBook?.title || "a book";
    addNotificationInternal({ title: "Added to Cart", body: `"${bookTitle}" has been added to your cart.`, type: "order" });
    if (targetBook) {
      try {
        const chatThread = await startChat(targetBook.id, targetBook.sellerPhone, targetBook.sellerName);
        const autoMessage = `Hi! I added "${targetBook.title}" to my cart. Can we discuss the deal and delivery details?`;
        await sendMessage(chatThread.id, autoMessage);
      } catch (error) {
        console.error("Auto chat message after cart add failed", error);
        void trackAppError(error, {
          source: "app",
          screenName: "/(tabs)/cart",
          context: { action: "auto_chat_after_cart_add", bookId: targetBook.id },
        });
      }
    }
  }
  async function removeFromCart(bookId: string) {
    const previousCart = cart;
    setCart((prev) => prev.filter((item) => item.bookId !== bookId));
    try {
      await removeFromCartApi(bookId);
      void trackEvent("cart_remove", {
        screenName: "/(tabs)/cart",
        properties: { bookId },
      });
    } catch (error) {
      setCart(previousCart);
      void trackApiFailure(`/api/cart/${bookId}`, error, { action: "remove", bookId });
      throw error;
    }
    void refreshCart().catch(() => { });
  }

  async function clearCart() {
    const previousCart = cart;
    setCart([]);
    try {
      await clearCartApi();
      void trackEvent("cart_clear", { screenName: "/(tabs)/cart" });
    } catch (error) {
      setCart(previousCart);
      void trackApiFailure("/api/cart", error, { action: "clear" });
      throw error;
    }
    void refreshCart().catch(() => { });
  }

  async function placeOrder(method: "esewa" | "khalti"): Promise<Order> {
    const checkoutStartedAt = Date.now();
    void trackButtonClick("checkout_place_order", {
      screenName: "/checkout",
      properties: { method, cartCount: cart.length },
    });
    void trackFunnelStep("checkout", "started", { method, cartCount: cart.length });

    try {
      const created = await trackMeasuredAsync("checkout.place_order", async () => placeOrderApi(method), {
        category: "api",
        screenName: "/checkout",
        context: { method },
      });
      const updatedOrders = await refreshOrders();
      await Promise.allSettled([refreshCart(), refreshBooks()]);
      addNotificationInternal({ title: "Order Confirmed! âœ…", body: `Your payment via ${method === "esewa" ? "eSewa" : "Khalti"} was successful. Your order is confirmed!`, type: "order" });

      void trackFunnelStep("checkout", "success", {
        method,
        durationMs: Date.now() - checkoutStartedAt,
        orderId: created.orders?.[0]?.id || "",
      });

      const createdId = created.orders?.[0]?.id;
      if (createdId) {
        const exactOrder = updatedOrders.find((order) => order.id === createdId);
        if (exactOrder) return exactOrder;
      }

      if (updatedOrders[0]) return updatedOrders[0];
      return {
        id: `order-${Date.now()}`,
        items: [],
        totalAmount: 0,
        paymentMethod: method,
        status: "pending",
        createdAt: new Date().toISOString(),
      };
    } catch (error) {
      void trackFunnelStep("checkout", "failed", {
        method,
        durationMs: Date.now() - checkoutStartedAt,
      });
      void trackApiFailure("/api/orders", error, { stage: "checkout", method });
      throw error;
    }
  }

  async function updateProfile(p: UserProfile): Promise<{ avatarUploaded: boolean; avatarError?: string }> {
    const currentImage = (profile.imageUri || "").trim();
    const nextImage = (p.imageUri || "").trim();
    const hasNewLocalAvatar =
      Boolean(nextImage) &&
      nextImage !== currentImage &&
      !/^https?:\/\//i.test(nextImage);
    let avatarUploaded = false;
    let avatarError = "";

    const payload: Record<string, unknown> = {
      name: p.name,
      phone: p.phone,
      address: p.location,
      bio: p.bio || "",
    };

    let mappedProfile: UserProfile = {
      ...profile,
      name: p.name,
      phone: p.phone,
      location: p.location,
      bio: p.bio,
      imageUri: !hasNewLocalAvatar ? (nextImage || profile.imageUri) : profile.imageUri,
    };

    const userId = await getCurrentUserId();
    try {
      if (!userId) throw new Error("Not authenticated");
      const { data, error } = await supabase
        .from("users")
        .update({
          name: payload.name,
          phone: payload.phone,
          address: payload.address,
          location_name: payload.address,
          bio: payload.bio,
        })
        .eq("id", userId)
        .select("*")
        .single();
      if (error) throw new Error(error.message);
      const mapped = mapServerProfile(data);
      mappedProfile = { ...mappedProfile, ...mapped };
      try {
        await updateProfileApi(payload);
      } catch (error) {
        console.warn(
          "[Profile] Local mirror sync failed:",
          error instanceof Error ? error.message : error,
        );
      }
    } catch (error) {
      console.error("Profile update failed", error);
    }

    if (hasNewLocalAvatar) {
      try {
        const avatar = await uploadAvatarApi(nextImage);
        const avatarUrl = toAbsoluteImagePath(avatar.avatar_url);
        if (avatarUrl) {
          mappedProfile.imageUri = avatarUrl;
          avatarUploaded = true;
          if (userId) {
            const { error } = await supabase
              .from("users")
              .update({ avatar_url: avatar.avatar_url })
              .eq("id", userId);
            if (error) console.warn(`[Profile] Avatar URL not saved to Supabase: ${error.message}`);
          }
        }
      } catch (error) {
        avatarError = error instanceof Error ? error.message : "Avatar upload failed";
        mappedProfile.imageUri = profile.imageUri;
      }
    }

    setProfile((prev) => ({
      ...prev,
      ...mappedProfile,
      phoneVerified: Boolean((mappedProfile.phone || "").trim()),
    }));
    return { avatarUploaded, avatarError: avatarError || undefined };
  }

  async function verifyPhoneSendCode(phone: string): Promise<string> {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    return code;
  }

  async function verifyPhoneCheckCode(code: string, expectedCode: string): Promise<boolean> {
    if (code === expectedCode) {
      const updated = { ...profile, phoneVerified: true };
      setProfile(updated);
      return true;
    }
    return false;
  }

  async function startChat(bookId: string, sellerId: string, sellerName: string): Promise<ChatThread> {
    const existing = chats.find(
      (c) => c.bookId === bookId && (c.otherUserId === sellerId || c.otherUserName === sellerName),
    );
    if (existing) return existing;

    const created = await createChatApi({ recipientId: sellerId, bookId });
    const chatList = await refreshChats();
    const serverChat = chatList.find((c) => c.id === created.chatId);

    if (serverChat) return serverChat;

    const fallback: ChatThread = {
      id: created.chatId,
      bookId,
      bookTitle: books.find((b) => b.id === bookId)?.title || "Book",
      otherUserId: sellerId,
      otherUserName: sellerName,
      otherUserAvatar: "",
      otherUserOnline: false,
      otherUserLastSeen: "",
      messages: [],
      unreadCount: 0,
    };
    setChats((prev) => [fallback, ...prev]);
    return fallback;
  }

  async function sendMessage(chatId: string, text: string, options?: { replyToMessageId?: string }) {
    const encryptedText = await encryptData(text);
    const response = await sendChatMessageApi(chatId, {
      content: encryptedText,
      type: "text",
      replyToMessageId: options?.replyToMessageId,
    });
    const rawMessage = (response.message as Record<string, unknown> | undefined) || {
      id: asString(response.id, `local-${Date.now()}`),
      content: encryptedText,
      message_type: "text",
      sender_id: profile.id || "me",
      is_read: 0,
      is_deleted: 0,
      reaction_json: "{}",
      reply_to_message_id: options?.replyToMessageId || "",
      reply_preview: "",
      created_at: new Date().toISOString(),
    };
    const mappedMessage = await mapServerChatMessage(rawMessage, profile.id);
    setChats((prev) =>
      prev.map((chat) => {
        if (chat.id !== chatId) return chat;
        const exists = chat.messages.some((m) => m.id === mappedMessage.id);
        return {
          ...chat,
          messages: exists ? chat.messages : [...chat.messages, mappedMessage],
          lastMessage: mappedMessage.type === "image" ? "[IMG] Photo" : mappedMessage.text,
          lastMessageTime: mappedMessage.timestamp,
        };
      }),
    );
  }

  async function sendImageMessage(
    chatId: string,
    payload: { uri: string; name?: string; type?: string; file?: unknown; originalSize?: number; compressedSize?: number },
  ) {
    const response = await sendChatImageApi(chatId, payload);
    const originalSize = asNumber(response.originalSize, asNumber(payload.originalSize));
    const compressedSize = asNumber(response.compressedSize, asNumber(payload.compressedSize));
    const rawMessage = (response.message as Record<string, unknown> | undefined) || {
      id: asString(response.id, `img-${Date.now()}`),
      content: asString(response.imageUrl),
      image_url: asString(response.imageUrl),
      original_size: originalSize > 0 ? originalSize : undefined,
      compressed_size: compressedSize > 0 ? compressedSize : undefined,
      message_type: "image",
      sender_id: profile.id || "me",
      is_read: 0,
      is_deleted: 0,
      reaction_json: "{}",
      reply_to_message_id: "",
      reply_preview: "",
      created_at: new Date().toISOString(),
    };
    const mappedMessage = await mapServerChatMessage(rawMessage, profile.id);
    setChats((prev) =>
      prev.map((chat) => {
        if (chat.id !== chatId) return chat;
        const exists = chat.messages.some((m) => m.id === mappedMessage.id);
        return {
          ...chat,
          messages: exists ? chat.messages : [...chat.messages, mappedMessage],
          lastMessage: "[IMG] Photo",
          lastMessageTime: mappedMessage.timestamp,
        };
      }),
    );
  }

  async function editMessage(chatId: string, messageId: string, content: string) {
    const encryptedContent = await encryptData(content);
    const response = await editChatMessageApi(chatId, messageId, encryptedContent);
    const rawMessage = (response.message as Record<string, unknown> | undefined) || {
      id: messageId,
      content: encryptedContent,
      message_type: "text",
      sender_id: profile.id || "me",
      is_read: 0,
      is_deleted: 0,
      reaction_json: "{}",
      edited_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    };
    const mappedMessage = await mapServerChatMessage(rawMessage, profile.id);
    setChats((prev) =>
      prev.map((chat) => {
        if (chat.id !== chatId) return chat;
        const updatedMessages = chat.messages.map((message) =>
          message.id === messageId ? { ...message, ...mappedMessage, id: messageId } : message,
        );
        const isLastMessage = updatedMessages.length > 0 && updatedMessages[updatedMessages.length - 1].id === messageId;
        return {
          ...chat,
          messages: updatedMessages,
          lastMessage: isLastMessage ? mappedMessage.text : chat.lastMessage,
        };
      }),
    );
  }

  async function deleteMessage(chatId: string, messageId: string) {
    const response = await deleteChatMessageApi(chatId, messageId);
    const rawMessage = (response.message as Record<string, unknown> | undefined) || {
      id: messageId,
      content: "",
      message_type: "text",
      sender_id: profile.id || "me",
      is_read: 0,
      is_deleted: 1,
      reaction_json: "{}",
      deleted_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    };
    const mappedMessage = await mapServerChatMessage(rawMessage, profile.id);
    setChats((prev) =>
      prev.map((chat) => {
        if (chat.id !== chatId) return chat;
        const updatedMessages = chat.messages.map((message) =>
          message.id === messageId ? { ...message, ...mappedMessage, id: messageId } : message,
        );
        const isLastMessage = updatedMessages.length > 0 && updatedMessages[updatedMessages.length - 1].id === messageId;
        return {
          ...chat,
          messages: updatedMessages,
          lastMessage: isLastMessage ? "Message deleted" : chat.lastMessage,
        };
      }),
    );
  }

  async function reactToMessage(chatId: string, messageId: string, emoji: string) {
    const response = await reactChatMessageApi(chatId, messageId, emoji);
    const rawMessage = (response.message as Record<string, unknown> | undefined) || null;
    if (!rawMessage) return;
    const mappedMessage = await mapServerChatMessage(rawMessage, profile.id);
    setChats((prev) =>
      prev.map((chat) =>
        chat.id !== chatId
          ? chat
          : {
            ...chat,
            messages: chat.messages.map((message) =>
              message.id === messageId ? { ...message, ...mappedMessage, id: messageId } : message,
            ),
          },
      ),
    );
  }

  async function forwardMessage(chatId: string, messageId: string, targetChatId: string) {
    const response = await forwardChatMessageApi(chatId, messageId, targetChatId);
    const rawMessage = (response.message as Record<string, unknown> | undefined) || null;
    if (!rawMessage) return;
    const mappedMessage = await mapServerChatMessage(rawMessage, profile.id);
    setChats((prev) =>
      prev.map((chat) => {
        if (chat.id !== targetChatId) return chat;
        return {
          ...chat,
          messages: [...chat.messages, mappedMessage],
          lastMessage: mappedMessage.type === "image" ? "[IMG] Photo" : mappedMessage.text,
          lastMessageTime: mappedMessage.timestamp,
        };
      }),
    );
  }

  function setChatTyping(chatId: string, isTyping: boolean) {
    if (!chatId || !socketRef.current?.connected) return;
    socketRef.current.emit("chat_message", {
      type: "typing",
      chatId,
      isTyping,
    });
  }

  async function markChatAsRead(
    chatId: string,
    options?: { limit?: number; before?: string },
  ): Promise<{ hasMore: boolean; loadedCount: number }> {
    const messagesData = await getChatMessagesApi(chatId, options);
    const mappedMessages = await Promise.all((messagesData.messages || []).map((m) =>
      mapServerChatMessage(m as Record<string, unknown>, profile.id),
    ));
    setTypingByChat((prev) => {
      if (!prev[chatId]) return prev;
      const next = { ...prev };
      delete next[chatId];
      return next;
    });
    setChats((prev) =>
      prev.map((chat) => {
        if (chat.id !== chatId) return chat;
        const nextMessages = options?.before
          ? mergeOlderChatMessages(chat.messages, mappedMessages)
          : mappedMessages;
        const sameMessages = areChatMessageArraysEqual(chat.messages, nextMessages);
        if (sameMessages && chat.unreadCount === 0) return chat;
        return { ...chat, unreadCount: 0, messages: nextMessages };
      }),
    );
    return {
      hasMore: Boolean(messagesData.hasMore),
      loadedCount: mappedMessages.length,
    };
  }

  async function markNotificationRead(id: string) {
    setNotifications((prev) =>
      prev.map((notification) =>
        notification.id === id ? { ...notification, read: true } : notification,
      ),
    );

    try {
      await markNotificationReadApi(id);
    } catch (error) {
      console.error("Failed to mark notification as read", error);
      await refreshNotifications();
    }
  }

  async function markNotificationsReadAll() {
    setNotifications((prev) =>
      prev.map((notification) =>
        notification.read ? notification : { ...notification, read: true },
      ),
    );

    try {
      await markNotificationsReadAllApi();
    } catch (error) {
      console.error("Failed to mark all notifications as read", error);
      await refreshNotifications();
    }
  }


  const unreadNotifCount = useMemo(() => notifications.filter(n => !n.read).length, [notifications]);
  const booksById = useMemo(() => {
    const map = new Map<string, Book>();
    for (const book of books) map.set(book.id, book);
    return map;
  }, [books]);

  const cartTotal = useMemo(
    () =>
      cart.reduce((sum, item) => {
        const book = booksById.get(item.bookId);
        if (!book) return sum;
        const qty = Math.max(1, asNumber(item.quantity, 1));
        const payableUnit = book.isSoftcopy && Number(book.price) <= 1 ? 0 : book.price;
        return sum + payableUnit * qty;
      }, 0),
    [cart, booksById],
  );
  const cartCount = useMemo(
    () => cart.reduce((s, item) => s + Math.max(1, asNumber(item.quantity, 1)), 0),
    [cart],
  );

  const sessionValue = useMemo<SessionStateValue>(() => ({
    profile,
    theme,
    colors,
    isLoggedIn,
    isLoading,
    isGoogleAuthInProgress,
    hasSeenOnboarding,
    setTheme,
    setHasSeenOnboarding,
    login,
    signup,
    googleLogin,
    completeGoogleOAuthCallback,
    logout,
    updateProfile,
    verifyPhoneSendCode,
    verifyPhoneCheckCode,
    verifySignupOtp,
    resendSignupCode,
  }), [
    profile,
    theme,
    colors,
    isLoggedIn,
    isLoading,
    isGoogleAuthInProgress,
    hasSeenOnboarding,
    setTheme,
    setHasSeenOnboarding,
    login,
    signup,
    googleLogin,
    completeGoogleOAuthCallback,
    logout,
    updateProfile,
    verifyPhoneSendCode,
    verifyPhoneCheckCode,
    verifySignupOtp,
    resendSignupCode,
  ]);

  const booksValue = useMemo<BooksStateValue>(() => ({
    books,
    addBook,
    updateBook,
    removeBook,
    browseNewBooksCount,
    markBrowseSeen,
    favorites,
    toggleFavorite,
    isFavorite,
  }), [books, addBook, updateBook, removeBook, browseNewBooksCount, markBrowseSeen, favorites, toggleFavorite, isFavorite]);

  const cartValue = useMemo(() => ({
    cart,
    orders,
    cartTotal,
    cartCount,
    hasSeenCart,
    setHasSeenCart,
    addToCart,
    removeFromCart,
    clearCart,
    placeOrder,
  }), [
    cart,
    orders,
    cartTotal,
    cartCount,
    hasSeenCart,
    setHasSeenCart,
    addToCart,
    removeFromCart,
    clearCart,
    placeOrder,
  ]);

  const chatsValue = useMemo(() => ({
    chats,
    startChat,
    sendMessage,
    sendImageMessage,
    editMessage,
    deleteMessage,
    reactToMessage,
    forwardMessage,
    setChatTyping,
    markChatAsRead,
  }), [
    chats,
    startChat,
    sendMessage,
    sendImageMessage,
    editMessage,
    deleteMessage,
    reactToMessage,
    forwardMessage,
    setChatTyping,
    markChatAsRead,
  ]);

  const notificationsValue = useMemo(() => ({
    notifications,
    setNotifications,
    addNotification,
    markNotificationRead,
    markNotificationsReadAll,
    unreadNotifCount,
  }), [
    notifications,
    setNotifications,
    addNotification,
    markNotificationRead,
    markNotificationsReadAll,
    unreadNotifCount,
  ]);

  return (
    <SessionContext.Provider value={sessionValue}>
      <BooksContext.Provider value={booksValue}>
        <CartContext.Provider value={cartValue}>
          <ChatsContext.Provider value={chatsValue}>
            <NotificationsContext.Provider value={notificationsValue}>
              <ChatTypingContext.Provider value={typingByChat}>
                {children}
              </ChatTypingContext.Provider>
            </NotificationsContext.Provider>
          </ChatsContext.Provider>
        </CartContext.Provider>
      </BooksContext.Provider>
    </SessionContext.Provider>
  );
}

export function useSessionState() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSessionState must be used within AppProvider");
  return ctx;
}

export function useBooksState() {
  const ctx = useContext(BooksContext);
  if (!ctx) throw new Error("useBooksState must be used within AppProvider");
  return ctx;
}

export function useCartState() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCartState must be used within AppProvider");
  return ctx;
}

export function useChatsState() {
  const ctx = useContext(ChatsContext);
  if (!ctx) throw new Error("useChatsState must be used within AppProvider");
  return ctx;
}

export function useNotificationsState() {
  const ctx = useContext(NotificationsContext);
  if (!ctx) throw new Error("useNotificationsState must be used within AppProvider");
  return ctx;
}

export function useChatTyping(chatId?: string) {
  const typingByChat = useContext(ChatTypingContext);
  if (!chatId) return "";
  return typingByChat[chatId] || "";
}
