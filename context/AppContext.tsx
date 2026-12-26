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
  addToCart as addToCartRemote,
  clearCart as clearCartRemote,
  createBook as createBookRemote,
  createChat,
  deleteChatMessage,
  editChatMessage,
  forwardChatMessage,
  getBooks,
  getMyBooks,
  getCart,
  getChatMessages,
  getChats,
  getNotifications,
  getOrders,
  markNotificationRead as markNotificationReadRemote,
  markNotificationsReadAll as markNotificationsReadAllRemote,
  placeOrder as placeOrderRemote,
  placeOrderForSeller as placeOrderForSellerRemote,
  registerPushToken,
  clearPushToken,
  reactChatMessage,
  removeFromCart as removeFromCartRemote,
  setCartQuantity as setCartQuantityRemote,
  sendChatImage,
  sendChatMessage,
  updateLocation,
  updateBook as updateBookRemote,
  uploadAvatar,
  getFavorites,
  addFavorite,
  removeFavorite,
} from "@/lib/supabase-data";
import { resolvePrivateMediaUrl, resolvePublicMediaUrl } from "@/lib/media";
import { resolveNotificationRoute } from "@/lib/notification-routing";
import { readCatalogCache, writeCatalogCache } from "@/lib/catalog-cache";
import {
  DEFAULT_NOTIFICATION_PREFS,
  readNotificationPrefs,
  shouldDeliverSystemNotification,
  writeNotificationPrefs,
  type NotificationPrefs,
} from "@/lib/notification-prefs";
import {
  computeCatalogPageState,
  countNewListings,
  foldCatalogPage,
} from "@/lib/catalog-pagination";
import { supabase } from "@/lib/supabase";
import {
  clearStaleSession,
  completeOAuth,
  completeOAuthCode,
  getCurrentUserId,
  isGoogleAuthEnabled,
  onAuthStateChange,
  openOAuthUrl,
  refreshSessionProactively,
  resendSignupOtp,
  signInWithEmail,
  signOut as supabaseSignOut,
  signUpWithEmail,
  startOAuth,
  verifyEmailOtp,
  wipeLocalSession,
} from "@/lib/supabase-auth";
import {
  sendPhoneOtp,
  verifyPhoneOtpCode,
  sendWhatsAppOtp,
  verifyWhatsAppOtpCode,
} from "@/lib/phone-verification";
import {
  subscribeToChatRealtime,
  type ChatRealtimeController,
  type RealtimePayload,
} from "@/lib/realtime-chat";
import { assertChatMessageAllowed } from "@/lib/chat-policy";
import {
  trackApiFailure,
  trackAppError,
  trackButtonClick,
  trackEvent,
  trackFunnelStep,
  trackMeasuredAsync,
} from "@/lib/analytics";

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


import type {
  BookCondition,
  BookCategory,
  Book,
  CartItem,
  Order,
  UserProfile,
  AppNotification,
  ChatMessage,
  ChatThread,
} from "./types";
import {
  asString,
  asNumber,
  normalizeCondition,
  normalizeCategory,
  parseBookCategories,
  areStringArraysEqual,
  areBooksEqual,
  areCartItemsEqual,
  areOrdersEqual,
  areChatMessagesEqual,
  areChatMessageArraysEqual,
  mergeOlderChatMessages,
  areChatThreadsMetaEqual,
  areNotificationsEqual,
  isAuthError,
  isTransientNetworkError,
  composePreciseLocation,
  mapServerChatMessage,
  mapServerBook,
  mapServerProfile,
  mapServerNotification,
} from "./mappers";
export { mapServerBook } from "./mappers";



interface SessionStateValue {
  profile: UserProfile;
  theme: ThemeName;
  colors: ThemeColors;
  isLoggedIn: boolean;
  isLoading: boolean;
  isGoogleAuthInProgress: boolean;
  hasSeenOnboarding: boolean;
  /** Persisted notification switches used by Settings and by the delivery path. */
  notificationPrefs: NotificationPrefs;
  setNotificationPref: (patch: Partial<NotificationPrefs>) => Promise<void>;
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
  /** Re-reads the signed-in user's profile row; used by pull-to-refresh. Throws if not authenticated. */
  refreshProfile: () => Promise<UserProfile>;
  updateProfile: (p: UserProfile) => Promise<{
    ok: boolean;
    avatarUploaded: boolean;
    error?: string;
    avatarError?: string;
  }>;
  verifyPhoneSendCode: (phone: string) => Promise<{ ok: boolean; message?: string }>;
  verifyPhoneCheckCode: (code: string, phone: string) => Promise<{ ok: boolean; message?: string }>;
  verifyWhatsAppSendCode: (phone: string) => Promise<{ ok: boolean; message?: string }>;
  verifyWhatsAppCheckCode: (code: string, phone: string) => Promise<{ ok: boolean; message?: string }>;
  verifySignupOtp: (email: string, code: string) => Promise<{ ok: boolean; message?: string }>;
  resendSignupCode: (email: string) => Promise<{ ok: boolean; message?: string }>;
}

interface BooksStateValue {
  books: Book[];
  myBooks: Book[];
  favoriteBooks: Book[];
  /** True until the first catalog request settles; drives the shimmer grid. */
  booksLoading: boolean;
  /** Total active listings on the server for the current sort/location (0 until known). */
  booksTotal: number;
  /** True while another catalog page can still be fetched. */
  booksHasMore: boolean;
  /** True while a follow-up catalog page is in flight. */
  booksLoadingMore: boolean;
  /** Appends the next catalog page; safe to call repeatedly from list scroll events. */
  loadMoreBooks: () => Promise<void>;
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
  /** Marketplace screens call this on focus (true) / blur (false) to gate the catalog poll. */
  setCatalogActive: (active: boolean) => void;
  favorites: string[];
  toggleFavorite: (bookId: string) => Promise<void>;
  isFavorite: (bookId: string) => boolean;
  /** Re-reads the catalog; used by pull-to-refresh. */
  refreshBooks: () => Promise<Book[]>;
  /** Re-reads the signed-in user's own listings directly from Supabase. */
  refreshMyBooks: () => Promise<Book[]>;
  /** Re-reads the user's favorite ids and books; used by pull-to-refresh. */
  refreshFavorites: () => Promise<string[]>;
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
  updateCartQuantity: (bookId: string, quantity: number) => Promise<void>;
  clearCart: () => Promise<void>;
  placeOrder: (method: "esewa" | "khalti") => Promise<Order>;
  placeOrderForSeller: (method: "esewa" | "khalti", sellerId: string) => Promise<Order>;
  /** Re-reads the user's orders; used by pull-to-refresh. */
  refreshOrders: () => Promise<Order[]>;
}

interface ChatsStateValue {
  chats: ChatThread[];
  /** Re-reads the thread list; used when a deep link points at a thread not yet in state. */
  refreshChats: () => Promise<ChatThread[]>;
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



const DATA_REFRESH_INTERVALS_MS = {
  books: 3 * 60 * 1000,
  cart: 2 * 60 * 1000,
  orders: 3 * 60 * 1000,
  notifications: 90 * 1000,
} as const;
const PUSH_TOKEN_CACHE_KEY = "mk_push_token_cache";
// The catalog RPC caps p_limit at 100, so a page is 100 listings. Loaded pages are bounded so a
// low-end device never holds an unbounded array in memory while scrolling.
const BOOKS_PAGE_SIZE = 100;
const BOOKS_MAX_LOADED = 1000;
// A burst of new listings must not translate into one catalog refetch per row.
const CATALOG_REFRESH_COALESCE_MS = 8000;

type RefreshBucket = keyof typeof DATA_REFRESH_INTERVALS_MS;




export function AppProvider({ children }: { children: ReactNode }) {
  const [books, setBooks] = useState<Book[]>([]);
  const [myBooks, setMyBooks] = useState<Book[]>([]);
  const [favoriteBooks, setFavoriteBooks] = useState<Book[]>([]);
  const [booksLoading, setBooksLoading] = useState(true);
  const [booksTotal, setBooksTotal] = useState(0);
  const [booksPage, setBooksPage] = useState(0);
  const [booksHasMore, setBooksHasMore] = useState(false);
  const [booksLoadingMore, setBooksLoadingMore] = useState(false);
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
  const [notificationPrefs, setNotificationPrefsState] = useState<NotificationPrefs>(
    DEFAULT_NOTIFICATION_PREFS,
  );
  const notificationPrefsRef = useRef<NotificationPrefs>(DEFAULT_NOTIFICATION_PREFS);
  const [hasSeenCart, setHasSeenCart] = useState(false);
  const [browseNewBooksCount, setBrowseNewBooksCount] = useState(0);
  const [profile, setProfile] = useState<UserProfile>({
    name: "User", phone: "", location: "", email: "", phoneVerified: false,
  });
  const [isLoading, setIsLoading] = useState(true);
  const realtimeRef = useRef<ChatRealtimeController | null>(null);
  const chatsRef = useRef<ChatThread[]>([]);
  chatsRef.current = chats;
  const typingTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const isAppActiveRef = useRef(AppState.currentState === "active");
  // True only while a marketplace screen (browse / home) is focused. The catalog poll is gated on
  // this so listings are never polled on unrelated screens; realtime new_book events still update
  // every screen regardless of focus.
  const catalogActiveRef = useRef(false);
  // Set when a realtime new_book arrives while no marketplace screen is focused. The catalog is
  // not refetched at that moment (only the badge bumps); this flag makes setCatalogActive(true)
  // catch up with a single refresh the next time the user views listings.
  const catalogDirtyRef = useRef(false);
  const refreshBooksPromiseRef = useRef<Promise<Book[]> | null>(null);
  const refreshMyBooksPromiseRef = useRef<Promise<Book[]> | null>(null);
  const refreshCartPromiseRef = useRef<Promise<CartItem[]> | null>(null);
  const refreshOrdersPromiseRef = useRef<Promise<Order[]> | null>(null);
  const refreshChatsPromiseRef = useRef<Promise<ChatThread[]> | null>(null);
  const refreshNotificationsPromiseRef = useRef<Promise<AppNotification[]> | null>(null);
  const booksRef = useRef<Book[]>([]);
  booksRef.current = books;
  // Mirrors isLoggedIn for render-time freshness inside async mappers (no stale closure), so
  // logged-out catalog rows can show a "sign in" hint instead of a real location.
  const isLoggedInRef = useRef(isLoggedIn);
  isLoggedInRef.current = isLoggedIn;
  const booksLoadingMoreRef = useRef(false);
  const booksPageRef = useRef(0);
  const booksHasMoreRef = useRef(false);
  const catalogRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chatsRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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
    if (isLoggedIn) {
      router.replace("/(tabs)");
      return true;
    }
    if (googleLoginProcessingRef.current) return true;
    if (hasUserLoggedOutRef.current) return false;

    googleLoginProcessingRef.current = true;
    setIsGoogleAuthInProgress(true);
    try {
      const oauthError = asString(payload.errorDescription) || asString(payload.error);
      if (oauthError) throw new Error(oauthError);

      // On web, supabase-js has detectSessionInUrl enabled and may already have exchanged
      // the single-use PKCE authorization code before this screen runs.
      const existingUserId = await getCurrentUserId();
      if (existingUserId) {
        await applyAuthSession();
        router.replace("/(tabs)");
        void trackFunnelStep("login", "success", { method: "google", source: "oauthredirect" });
        return true;
      }

      const code = asString(payload.code);
      if (!code) {
        throw new Error("Google sign-in callback did not include an authorization code.");
      }

      const auth = await completeOAuthCode(code);
      if (!auth.ok) {
        const postExchangeUserId = await getCurrentUserId();
        if (!postExchangeUserId) {
          throw new Error(auth.message || "Google sign-in failed");
        }
      }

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

  /** One trailing catalog refetch for a burst of realtime catalog inserts. */
  function scheduleCatalogRefresh() {
    if (catalogRefreshTimerRef.current) return;
    catalogRefreshTimerRef.current = setTimeout(() => {
      catalogRefreshTimerRef.current = null;
      if (!isAppActiveRef.current) return;
      void refreshBooks().catch(() => {});
    }, CATALOG_REFRESH_COALESCE_MS);
  }

  /** One trailing thread-list refetch for a burst of realtime chat events. */
  function scheduleChatsRefresh() {
    if (chatsRefreshTimerRef.current) return;
    chatsRefreshTimerRef.current = setTimeout(() => {
      chatsRefreshTimerRef.current = null;
      if (!isAppActiveRef.current) return;
      void refreshChats().catch(() => {});
    }, 1500);
  }

  function disconnectRealtime() {
    if (!realtimeRef.current) return;
    realtimeRef.current.disconnect();
    realtimeRef.current = null;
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
      const senderName =
        asString(rawMessage.sender_name) ||
        chatsRef.current.find((chat) => chat.id === chatId)?.otherUserName ||
        "Seller";
      const mappedMessage = await mapServerChatMessage(rawMessage, profile.id);
      const messageType = mappedMessage.type || "text";
      const previewText = messageType === "image" ? "[IMG] Photo" : mappedMessage.text;
      const createdAt = asString(rawMessage.created_at, new Date().toISOString());
      const messageId = asString(rawMessage.id, `rt-${Date.now()}`);
      if (!chatId || (!mappedMessage.text && messageType !== "image")) return;

      const isMine = Boolean(profile.id) && senderId === profile.id;

      // A message can arrive before the chat-list row (peer started a new thread).
      // Refresh the thread list so the conversation is present instead of dropping it.
      if (!chatsRef.current.some((chat) => chat.id === chatId)) {
        scheduleChatsRefresh();
      }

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

    if (eventType === "new_chat") {
      scheduleChatsRefresh();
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
      // The Realtime row has no joined seller columns, so re-read the catalog through
      // mk_search_books instead of rendering a half-populated card. A busy marketplace can
      // publish many inserts per second, so the refetch is coalesced into one trailing call
      // instead of one full catalog RPC per row. When no marketplace screen is focused we skip the
      // refetch entirely and only bump the badge, flagging the catalog dirty so it catches up on
      // the next focus — inactive screens never pay for listing churn they are not looking at.
      setBrowseNewBooksCount((prev) => prev + 1);
      if (catalogActiveRef.current) {
        scheduleCatalogRefresh();
      } else {
        catalogDirtyRef.current = true;
      }
      return;
    }
  }

  const latestHandlersRef = useRef({
    loadData,
    handleRealtimeEvent,
    refreshChats,
    refreshBooks,
    refreshCart,
    refreshOrders,
    refreshNotifications,
  });
  latestHandlersRef.current = {
    loadData,
    handleRealtimeEvent,
    refreshChats,
    refreshBooks,
    refreshCart,
    refreshOrders,
    refreshNotifications,
  };

  useEffect(() => {
    void latestHandlersRef.current.loadData();
  }, []);

  // Supabase owns the session lifecycle. Mirror sign-outs performed outside
  // this provider (for example, a revoked refresh token or another browser tab).
  useEffect(() => {
    void readNotificationPrefs().then((prefs) => {
      notificationPrefsRef.current = prefs;
      setNotificationPrefsState(prefs);
    });
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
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
      if (!isLoggedIn || !profile.id) {
        disconnectRealtime();
        return;
      }
      if (!mounted) return;

      disconnectRealtime();
      realtimeRef.current = subscribeToChatRealtime({
        userId: profile.id,
        onEvent: (event) => latestHandlersRef.current.handleRealtimeEvent(event),
        onStatus: (status) => {
          if (status === "SUBSCRIBED") {
            void latestHandlersRef.current.refreshChats().catch(() => {});
          }
        },
      });
    }

    connectRealtime();

    return () => {
      mounted = false;
      disconnectRealtime();
    };
  }, [isLoggedIn, profile.id]);

  // Notification taps were previously inert: the app opened but never navigated. The server's
  // mk_push_payload sends camelCase keys ("type", "chatId", "orderId").
  useEffect(() => {
    if (!notificationsModule) return;
    let active = true;

    const routeFromData = (data?: Record<string, unknown>) => {
      const route = resolveNotificationRoute(data);
      if (!route) return;
      if (route.kind === "chat") {
        router.push({ pathname: "/chat/[id]", params: { id: route.chatId } });
        return;
      }
      if (route.kind === "chatList") {
        router.push({ pathname: "/profile", params: { tab: "messages" } });
        return;
      }
      router.push("/transactions");
    };

    const subscription = notificationsModule.addNotificationResponseReceivedListener((response) => {
      const content = response?.notification?.request?.content as
        | { data?: Record<string, unknown> }
        | undefined;
      routeFromData(content?.data);
    });

    // Cold start: the app may have been launched by the tap itself.
    void Promise.resolve(notificationsModule.getLastNotificationResponseAsync?.())
      .then((response) => {
        if (!active || !response) return;
        const content = response.notification?.request?.content as
          | { data?: Record<string, unknown> }
          | undefined;
        routeFromData(content?.data);
      })
      .catch(() => {});

    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      isAppActiveRef.current = nextState === "active";
      // Pause non-essential realtime work (presence heartbeat + track) in the background and
      // resume it on return. The channel stays subscribed so server-pushed chat/order events
      // are not lost; we simply stop the periodic DB presence writes while not visible.
      realtimeRef.current?.setActive(nextState === "active");
      // autoRefreshToken is off, so renew the session ourselves on resume: refresh while the access
      // token is still valid (returns 200, no 401) and clear it locally if it already expired, so
      // returning to the app never reattaches a dead JWT or fires a 401-ing refresh.
      if (nextState === "active") {
        void refreshSessionProactively().then(({ signedOut }) => {
          if (signedOut) {
            console.warn("[Auth] Session expired while backgrounded — signed out locally");
            setIsLoggedIn(false);
          }
        });
      }
    });
    return () => {
      subscription.remove();
    };
  }, []);

  // With autoRefreshToken disabled, keep a live session renewed while the app stays open. The tick
  // only acts when the access token is near expiry (still valid → refresh returns 200) and is a
  // no-op when signed out, so it never produces a 401.
  useEffect(() => {
    if (!isLoggedIn) return;
    const timer = setInterval(() => {
      if (!isAppActiveRef.current) return;
      void refreshSessionProactively().then(({ signedOut }) => {
        if (signedOut) setIsLoggedIn(false);
      });
    }, 60_000);
    return () => clearInterval(timer);
  }, [isLoggedIn]);

  // Coalescing timers must not outlive the provider, otherwise a queued refresh can fire against
  // an unmounted tree during a fast refresh or a test teardown.
  useEffect(() => {
    return () => {
      if (catalogRefreshTimerRef.current) clearTimeout(catalogRefreshTimerRef.current);
      if (chatsRefreshTimerRef.current) clearTimeout(chatsRefreshTimerRef.current);
      catalogRefreshTimerRef.current = null;
      chatsRefreshTimerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      if (!isAppActiveRef.current) return;

      const tasks: Array<Promise<unknown>> = [];
      if (isLoggedIn) {
        // With a live realtime connection every bucket is event-driven: new_book triggers a
        // coalesced catalog refresh, and cart/orders/notifications are re-read after each
        // mutation / arrive via push. The poll is a fallback only when realtime is down or the
        // user is anonymous, so it never issues redundant periodic requests while connected.
        const hasLiveRealtime = Boolean(realtimeRef.current);
        if (catalogActiveRef.current && !hasLiveRealtime && shouldRefresh("books")) tasks.push(latestHandlersRef.current.refreshBooks());
        if (!hasLiveRealtime && shouldRefresh("cart")) tasks.push(latestHandlersRef.current.refreshCart());
        if (!hasLiveRealtime && shouldRefresh("orders")) tasks.push(latestHandlersRef.current.refreshOrders());
        if (!hasLiveRealtime && shouldRefresh("notifications")) {
          tasks.push(latestHandlersRef.current.refreshNotifications());
        }
        if (tasks.length > 0) {
          void Promise.allSettled(tasks);
        }
        return;
      }
      if (catalogActiveRef.current && shouldRefresh("books")) {
        void latestHandlersRef.current.refreshBooks().catch(() => { });
      }
    }, 30000);

    return () => clearInterval(timer);
  }, [isLoggedIn, profile.latitude, profile.longitude, profile.id, shouldRefresh]);

  function bookQueryParams(page: number) {
    const hasCoords =
      Number.isFinite(profile.latitude) &&
      Number.isFinite(profile.longitude);
    return {
      page,
      limit: BOOKS_PAGE_SIZE,
      ...(hasCoords ? { lat: profile.latitude, lng: profile.longitude } : {}),
    };
  }

  /**
   * Folds a freshly fetched catalog page into state.
   * A reset keeps the identity of unchanged books so memoized cards do not re-render; an append
   * only adds listings that are not already loaded.
   */
  function applyCatalogPage(page: number, incoming: Book[], total: number, reset: boolean) {
    const knownIds = reset ? new Set<string>() : new Set(booksRef.current.map((book) => book.id));
    const addedCount = countNewListings(knownIds, incoming);
    const state = computeCatalogPageState({
      incomingCount: incoming.length,
      addedCount,
      loadedCount: booksRef.current.length,
      reportedTotal: total,
      pageSize: BOOKS_PAGE_SIZE,
      maxLoaded: BOOKS_MAX_LOADED,
      reset,
    });

    booksPageRef.current = page;
    booksHasMoreRef.current = state.hasMore;
    setBooksPage(page);
    setBooksTotal(state.total);
    setBooksHasMore(state.hasMore);
    setBooks((prev) => foldCatalogPage(prev, incoming, reset, areBooksEqual));
  }

  async function refreshBooks(): Promise<Book[]> {
    if (refreshBooksPromiseRef.current) return refreshBooksPromiseRef.current;
    setBooksLoading(true);

    const task = (async () => {
      let response: { books: Array<Record<string, unknown>>; total?: number };
      try {
        response = await getBooks(bookQueryParams(1));
      } catch (error) {
        if (isTransientNetworkError(error)) {
          return books;
        }
        throw error;
      }
      const mapped = (response.books || []).map((b) =>
        mapServerBook(b as Record<string, unknown>, isLoggedInRef.current),
      );
      applyCatalogPage(1, mapped, Number(response.total), true);
      markRefresh("books");
      void writeCatalogCache(mapped);
      return mapped;
    })();

    refreshBooksPromiseRef.current = task;
    try {
      return await task;
    } finally {
      if (refreshBooksPromiseRef.current === task) {
        refreshBooksPromiseRef.current = null;
      }
      setBooksLoading(false);
    }
  }

  /**
   * Appends the next server page. Browse calls this from its end-of-list callback, so a catalog
   * with thousands of listings can be scrolled without holding all of them in memory.
   */
  async function loadMoreBooks(): Promise<void> {
    if (booksLoadingMoreRef.current || !booksHasMoreRef.current) return;
    if (booksRef.current.length >= BOOKS_MAX_LOADED) {
      booksHasMoreRef.current = false;
      setBooksHasMore(false);
      return;
    }

    const nextPage = booksPageRef.current + 1;
    booksLoadingMoreRef.current = true;
    setBooksLoadingMore(true);
    try {
      const response = await getBooks(bookQueryParams(nextPage));
      const incoming = (response.books || []).map((b) =>
        mapServerBook(b as Record<string, unknown>, isLoggedInRef.current),
      );
      applyCatalogPage(nextPage, incoming, Number(response.total), false);
      markRefresh("books");
    } catch (error) {
      // Stop paging on a permanent failure so the list cannot spin forever; a later refresh
      // re-enables it. Transient failures stay retryable on the next scroll.
      if (!isTransientNetworkError(error)) {
        booksHasMoreRef.current = false;
        setBooksHasMore(false);
      }
    } finally {
      booksLoadingMoreRef.current = false;
      setBooksLoadingMore(false);
    }
  }

  async function refreshMyBooks(): Promise<Book[]> {
    if (refreshMyBooksPromiseRef.current) return refreshMyBooksPromiseRef.current;

    const task = (async () => {
      try {
        const response = await getMyBooks();
        const mapped = (response.books || []).map((b) =>
          mapServerBook(
            {
              ...(b as Record<string, unknown>),
              seller_name: profile.name,
              seller_avatar: profile.imageUri,
              seller_location: profile.location,
              seller_user_id: profile.userId || profile.id,
            },
            true,
          ),
        );
        setMyBooks(mapped);
        return mapped;
      } catch (error) {
        if (isTransientNetworkError(error)) {
          return myBooks;
        }
        return myBooks;
      }
    })();

    refreshMyBooksPromiseRef.current = task;
    try {
      return await task;
    } finally {
      if (refreshMyBooksPromiseRef.current === task) {
        refreshMyBooksPromiseRef.current = null;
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
      const response = await getCart();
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
      const response = await getOrders("bought");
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
                imageUri: resolvePublicMediaUrl(row.image_url),
                createdAt: new Date().toISOString(),
                isSold: false,
              },
              quantity: asNumber(row.quantity, 1),
            };
          }),
          totalAmount: asNumber(order.total_amount),
          paymentMethod: asString(order.payment_method) === "khalti" ? "khalti" : "esewa",
          status: asString(order.delivery_status) === "cancelled"
            ? "cancelled"
            : asString(order.payment_status) !== "completed"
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
      const response = await getChats();
      const mapped: ChatThread[] = await Promise.all((response.chats || []).map(async (c) => {
        const row = c as Record<string, unknown>;
        const rawLastMsg = asString(row.last_message);
        const lastMessage = rawLastMsg;
        return {
          id: asString(row.id),
          bookId: asString(row.book_id),
          bookTitle: asString(row.book_title, "Book"),
          otherUserId: asString(row.other_id),
          otherUserName: asString(row.other_name, "Seller"),
          otherUserAvatar: resolvePublicMediaUrl(row.other_avatar),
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
      const response = await getNotifications();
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
      const response = await getFavorites();
      const ids = response.map((f: any) => String(f.id || f.bookId || "")).filter(Boolean);
      const mappedBooks = response
        .map((f: { book?: Record<string, unknown> | null }) =>
          f.book ? mapServerBook(f.book, isLoggedInRef.current) : null,
        )
        .filter((b): b is Book => b !== null);
      setFavorites(ids);
      setFavoriteBooks(mappedBooks);
      return ids;
    } catch (error) {
      console.error("Failed to fetch favorites:", error);
      return [];
    }
  }

  const favoriteIdSet = useMemo(() => new Set(favorites), [favorites]);

  const toggleFavorite = useCallback(async (bookId: string) => {
    if (!isLoggedIn) return;
    const isFav = favoriteIdSet.has(bookId);
    setFavorites(prev => isFav ? prev.filter(id => id !== bookId) : [...prev, bookId]);
    if (isFav) {
      setFavoriteBooks(prev => prev.filter(b => b.id !== bookId));
    } else {
      const candidate = booksRef.current.find(b => b.id === bookId) || myBooks.find(b => b.id === bookId);
      if (candidate) {
        setFavoriteBooks(prev => [candidate, ...prev.filter(b => b.id !== bookId)]);
      }
    }
    try {
      if (isFav) {
        await removeFavorite(bookId);
      } else {
        await addFavorite(bookId);
        void refreshFavorites();
      }
    } catch (error) {
      setFavorites(prev => isFav ? [...prev, bookId] : prev.filter(id => id !== bookId));
      void refreshFavorites();
    }
  }, [isLoggedIn, favoriteIdSet, myBooks]);

  const isFavorite = useCallback((bookId: string) => {
    return favoriteIdSet.has(bookId);
  }, [favoriteIdSet]);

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

      await updateLocation({ latitude, longitude, locationName: locationName || undefined });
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

      await registerPushToken(token, Platform.OS);
      await AsyncStorage.setItem(PUSH_TOKEN_CACHE_KEY, tokenFingerprint);
    } catch (error) {
      console.warn("Push token registration failed", error);
    }
  }

  async function loadData() {
    try {
      const [savedTheme, savedOnboarding, sessionResult, cachedBooks] = await Promise.all([
        AsyncStorage.getItem("mk_theme"),
        AsyncStorage.getItem("mk_onboarding"),
        supabase.auth.getSession(),
        readCatalogCache(),
      ]);

      // Paint the last known catalog immediately (cold start / offline), then let the network
      // refresh replace it once the RPC resolves.
      if (cachedBooks.length > 0) {
        setBooks((prev) => (prev.length > 0 ? prev : cachedBooks));
      }

      if (savedTheme && savedTheme in themes) {
        setThemeState(savedTheme as ThemeName);
      } else {
        setThemeState("system");
      }
      if (savedOnboarding === "true") setHasSeenOnboardingState(true);

      let session = sessionResult.data.session;
      // A persisted session whose access token is dead (expired, or missing a trustworthy expiry)
      // must be wiped before anything reads it, otherwise supabase-js keeps attaching the invalid
      // JWT and every authenticated request returns 401. clearStaleSession is the single source of
      // truth for this and is also used on app resume, so cold boot no longer relies on a weaker
      // inline expiry check that silently skipped sessions with no expires_at.
      if (session) {
        const clearedStale = await clearStaleSession();
        if (clearedStale) {
          console.warn("[Auth] Stored session is stale on startup — cleared local tokens");
          session = null;
        }
      }
      if (session) {
        if (session.user) {
          const meta = session.user.user_metadata ?? {};
          // Hydrate cloud-synced preferences when available (offline/local stays fallback).
          const remoteTheme = meta.mk_theme;
          if (!savedTheme && typeof remoteTheme === "string" && remoteTheme in themes) {
            setThemeState(remoteTheme as ThemeName);
            void AsyncStorage.setItem("mk_theme", remoteTheme).catch(() => {});
          }
          const remoteNotifPrefs = meta.mk_notification_prefs;
          if (remoteNotifPrefs && typeof remoteNotifPrefs === "object") {
            const merged = {
              ...DEFAULT_NOTIFICATION_PREFS,
              ...(remoteNotifPrefs as Partial<NotificationPrefs>),
            };
            notificationPrefsRef.current = merged;
            setNotificationPrefsState(merged);
            void writeNotificationPrefs(merged).catch(() => {});
          }
          setProfile((prev) => ({
            ...prev,
            id: session.user.id,
            email: session.user.email || prev.email,
            name:
              (meta.full_name as string) ||
              (meta.name as string) ||
              prev.name,
          }));
        }
        try {
          // Race profile fetch against a defensive 3.5s timeout on poor mobile connectivity (2G)
          await Promise.race([
            refreshProfile(),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error("Startup profile timeout: Network request failed")), 3500)
            ),
          ]);
          setIsLoggedIn(true);

          // Fetch everything else in background to hide splash faster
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
        } catch (error) {
          if (isAuthError(error)) {
            // Session/row rejected by the backend; clear it so the UI is truthful.
            await supabase.auth.signOut({ scope: "local" }).catch(() => {});
            setIsLoggedIn(false);
            void refreshBooks().catch(() => setBooks([]));
          } else if (isTransientNetworkError(error)) {
            // Supabase is slow / offline â€” keep the user logged in optimistically
            // and retry the profile fetch in the background.
            console.warn("Profile service unreachable during startup, keeping session optimistic:", error instanceof Error ? error.message : error);
            setIsLoggedIn(true);
            void refreshBooks().catch(() => { });
            setTimeout(() => {
              void refreshProfile().catch(() => { });
            }, 5000);
          } else {
            console.warn("Profile validation failed, keeping Supabase session:", error instanceof Error ? error.message : error);
            setIsLoggedIn(true);
            void refreshBooks().catch(() => { });
          }
        }
      } else {
        setIsLoggedIn(false);
        void refreshBooks().catch(() => { });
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
            });
          }
        } catch (err) {
          console.warn("Notification permissions failed", err);
        }
      })();
    }
  }

  const setNotificationPref = useCallback(async (patch: Partial<NotificationPrefs>) => {
    const next = { ...notificationPrefsRef.current, ...patch };
    // Update the ref first so a notification raised in the same tick already respects the change.
    notificationPrefsRef.current = next;
    setNotificationPrefsState(next);
    await writeNotificationPrefs(next).catch(() => {});
    // Sync to Supabase user_metadata so preferences follow the user across devices.
    void supabase.auth.updateUser({ data: { mk_notification_prefs: next } }).catch(() => {});
  }, []);

  async function setTheme(t: ThemeName) {
    setThemeState(t);
    await AsyncStorage.setItem("mk_theme", t);
    // Sync to Supabase user_metadata so the chosen theme follows the user across devices.
    void supabase.auth.updateUser({ data: { mk_theme: t } }).catch(() => {});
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
        if (auth.reason === "email_not_confirmed") {
          throw new Error("Email not confirmed. Please check your inbox and verify your email.");
        }
        if (auth.reason === "rate_limited") {
          throw new Error("Too many login attempts. Please wait a moment and try again.");
        }
        if (auth.reason === "network") {
          throw new Error("Cannot reach server. Please check your network connection.");
        }
        return false;
      }
      await applyAuthSession();
      void trackFunnelStep("login", "success", { durationMs: Date.now() - startedAt });
      return true;
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message.includes("Email not confirmed") ||
          error.message.includes("Too many") ||
          error.message.includes("Cannot reach"))
      ) {
        throw error;
      }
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
        if (auth.reason === "network") {
          throw new Error("Cannot reach server. Please check your network connection.");
        }
        if (auth.reason === "rate_limited") {
          throw new Error("Too many requests. Please wait a moment and try again.");
        }
        return false;
      }
      // When email confirmation is disabled in Supabase the sign-up already returns a
      // session; treat that as a completed login instead of asking for an OTP.
      const { data } = await supabase.auth.getSession();
      if (data.session) await applyAuthSession();
      void trackFunnelStep("signup", "success", { durationMs: Date.now() - startedAt });
      return true;
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message.includes("Cannot reach") || error.message.includes("Too many"))
      ) {
        throw error;
      }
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
      const googleConfigured = await isGoogleAuthEnabled();
      if (!googleConfigured) {
        throw new Error(
          "Google sign-in is not enabled on your Supabase project. Please enable Google provider in your Supabase Dashboard under Authentication -> Providers -> Google."
        );
      }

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
      throw error;
    } finally {
      googleLoginProcessingRef.current = false;
      setTimeout(() => setIsGoogleAuthInProgress(false), 800);
    }
  }

  async function logout() {
    // Mark the explicit logout so a stale OAuth callback cannot sign the user back in.
    hasUserLoggedOutRef.current = true;
    disconnectRealtime();
    // The device token is stored on the account row, so it has to go before the session does:
    // otherwise the next person to sign in on this phone keeps receiving this account's pushes.
    await clearPushToken().catch(() => {});
    try {
      await supabaseSignOut();
    } catch (error) {
      console.warn("[Auth] Sign-out failed", error);
    }
    // Guarantee local tokens are gone even if the server call above threw (shared, logged wipe).
    await wipeLocalSession();
    await AsyncStorage.removeItem(PUSH_TOKEN_CACHE_KEY).catch(() => {});
    setIsLoggedIn(false);
    setMyBooks([]);
    setFavoriteBooks([]);
    setFavorites([]);
    setCart([]);
    setOrders([]);
    setChats([]);
    setNotifications([]);
    setProfile({ name: "User", phone: "", location: "", email: "", phoneVerified: false });
    try {
      await refreshBooks();
    } catch {
      // Keep whatever catalog is already on screen; there is no offline seed data to fall back to.
    }
    void trackEvent("logout", { screenName: "/settings" });
  }

  function addNotificationInternal(n: Omit<AppNotification, "id" | "createdAt" | "read">) {
    // The in-app list always records the event; the switch only suppresses the OS banner/sound.
    setNotifications(prev => [
      { ...n, id: `notif-${Date.now()}-${Math.random()}`, createdAt: new Date().toISOString(), read: false },
      ...prev,
    ]);
    if (!notificationsModule) return;
    if (!shouldDeliverSystemNotification(notificationPrefsRef.current, n.type)) return;
    // The data payload is what makes a notification tap land on the right screen.
    const notificationData: Record<string, string> = { type: n.type };
    if (n.referenceId) {
      if (n.type === "chat") notificationData.chatId = n.referenceId;
      if (n.type === "order") notificationData.orderId = n.referenceId;
    }
    notificationsModule.scheduleNotificationAsync({
      content: {
        title: n.title,
        body: n.body,
        sound: true,
        data: notificationData,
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

  /**
   * Called by marketplace screens (browse / home) on focus/blur. While active, the periodic
   * catalog poll is allowed; while inactive the poll is skipped entirely and listings rely on
   * realtime new_book events. On becoming active we opportunistically refresh once if the data
   * is stale and realtime is not covering us, so returning to the screen feels current.
   */
  function setCatalogActive(active: boolean) {
    catalogActiveRef.current = active;
    if (!active) return;
    if (!isAppActiveRef.current) return;
    // A new_book arrived while we were focused away from listings — catch up now, even when
    // realtime is live, because the event-driven refresh was intentionally suppressed.
    if (catalogDirtyRef.current) {
      catalogDirtyRef.current = false;
      void refreshBooks().catch(() => {});
      return;
    }
    if (realtimeRef.current) return; // realtime keeps the catalog fresh and nothing was missed
    if (shouldRefresh("books")) {
      void refreshBooks().catch(() => {});
    }
  }

  async function addBook(bookData: Omit<Book, "id" | "createdAt" | "isSold">, signal?: AbortSignal) {
    const response = await createBookRemote({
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
      pdfPreviewUri: bookData.pdfPreviewUri,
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
    setMyBooks((prev) => [optimisticBook, ...prev.filter((book) => book.id !== createdId)]);
    void refreshBooks().catch(() => { });
    void refreshMyBooks().catch(() => { });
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
      await updateBookRemote(id, payload);
      void refreshBooks().catch(() => { });
      void refreshMyBooks().catch(() => { });
    } catch (error) {
      if (previous) {
        setBooks((prev) => prev.map((book) => (book.id === id ? previous : book)));
      }
      throw error;
    }
  }

  async function removeBook(id: string) {
    const previous = books.find((book) => book.id === id);
    const previousMine = myBooks.find((book) => book.id === id);
    setBooks((prev) =>
      prev.map((book) => (book.id === id ? { ...book, isSold: true } : book)),
    );
    setMyBooks((prev) =>
      prev.map((book) => (book.id === id ? { ...book, isSold: true } : book)),
    );
    try {
      await updateBookRemote(id, { status: "sold" });
      void refreshBooks().catch(() => { });
      void refreshMyBooks().catch(() => { });
    } catch (error) {
      if (previous) {
        setBooks((prev) => prev.map((book) => (book.id === id ? previous : book)));
      }
      if (previousMine) {
        setMyBooks((prev) => prev.map((book) => (book.id === id ? previousMine : book)));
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
      await addToCartRemote(bookId);
      void trackEvent("cart_add", {
        screenName: "/(tabs)/cart",
        properties: {
          bookId,
          sellerId: targetBook?.sellerPhone || "",
        },
      });
    } catch (error) {
      setCart(previousCart);
      void trackApiFailure("supabase.rpc:mk_add_to_cart", error, { action: "add", bookId });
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
      await removeFromCartRemote(bookId);
      void trackEvent("cart_remove", {
        screenName: "/(tabs)/cart",
        properties: { bookId },
      });
    } catch (error) {
      setCart(previousCart);
      void trackApiFailure("supabase.rpc:mk_remove_from_cart", error, { action: "remove", bookId });
      throw error;
    }
    void refreshCart().catch(() => { });
  }

  async function updateCartQuantity(bookId: string, quantity: number) {
    // Backend clamps to 1..10 (mk_set_cart_quantity); mirror it so the optimistic UI never
    // shows a value the server will reject.
    const next = Math.min(10, Math.max(1, Math.floor(Number(quantity) || 1)));
    const previousCart = cart;
    let changed = false;
    setCart((prev) => {
      const exists = prev.some((item) => item.bookId === bookId);
      if (!exists) return prev;
      const mapped = prev.map((item) => (item.bookId === bookId ? { ...item, quantity: next } : item));
      changed = true;
      return mapped;
    });
    if (!changed) return;
    try {
      await setCartQuantityRemote(bookId, next);
      void trackEvent("cart_update_quantity", {
        screenName: "/(tabs)/cart",
        properties: { bookId, quantity: next },
      });
    } catch (error) {
      setCart(previousCart);
      void trackApiFailure("supabase.rpc:mk_set_cart_quantity", error, { action: "set_quantity", bookId, quantity: next });
      throw error;
    }
    void refreshCart().catch(() => { });
  }

  async function clearCart() {
    const previousCart = cart;
    setCart([]);
    try {
      await clearCartRemote();
      void trackEvent("cart_clear", { screenName: "/(tabs)/cart" });
    } catch (error) {
      setCart(previousCart);
      void trackApiFailure("supabase.rpc:mk_clear_cart", error, { action: "clear" });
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
      const result = await trackMeasuredAsync("checkout.place_order", async () => placeOrderRemote(method), {
        category: "api",
        screenName: "/checkout",
        context: { method },
      });
      // placeOrder returns Order directly, use as any for compatibility
      const created = result as any as { orders: Array<{ id: string; orderNumber?: string; paymentReference?: string }> };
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
      void trackApiFailure("supabase.rpc:mk_place_order", error, { stage: "checkout", method });
      throw error;
    }
  }

  async function placeOrderForSeller(method: "esewa" | "khalti", sellerId: string): Promise<Order> {
    const checkoutStartedAt = Date.now();
    void trackButtonClick("checkout_place_order_for_seller", {
      screenName: "/checkout",
      properties: { method, sellerId },
    });
    void trackFunnelStep("checkout", "started", { method, sellerId });

    try {
      const result = await trackMeasuredAsync("checkout.place_order_for_seller", async () => placeOrderForSellerRemote(method, sellerId), {
        category: "api",
        screenName: "/checkout",
        context: { method, sellerId },
      });
      const created = result as any as { orders: Array<{ id: string; orderNumber?: string; paymentReference?: string }> };
      const updatedOrders = await refreshOrders();
      // Only this seller's cart rows are cleared server-side; re-read cart + books so the
      // remaining sellers' items stay visible and reserved books reflect their new status.
      await Promise.allSettled([refreshCart(), refreshBooks()]);
      addNotificationInternal({ title: "Order Confirmed! ✅", body: `Your payment via ${method === "esewa" ? "eSewa" : "Khalti"} was successful. Your order is confirmed!`, type: "order" });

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
        sellerId,
      });
      void trackApiFailure("supabase.rpc:mk_place_order_for_seller", error, { stage: "checkout", method, sellerId });
      throw error;
    }
  }

  async function updateProfile(p: UserProfile): Promise<{
    ok: boolean;
    avatarUploaded: boolean;
    error?: string;
    avatarError?: string;
  }> {
    let profileSaved = true;
    let profileSaveError = "";
    const currentImage = (profile.imageUri || "").trim();
    const nextImage = (p.imageUri || "").trim();
    const hasNewLocalAvatar =
      Boolean(nextImage) &&
      nextImage !== currentImage &&
      !/^https?:\/\//i.test(nextImage);
    let avatarUploaded = false;
    let avatarError = "";

    const phoneChanged = (p.phone || "").trim() !== (profile.phone || "").trim();
    const cleanInterests = Array.isArray(p.interests)
      ? p.interests.map((item) => String(item || "").trim()).filter(Boolean)
      : (profile.interests ?? []);
    const payload: Record<string, unknown> = {
      name: p.name,
      phone: p.phone,
      address: p.location,
      bio: p.bio || "",
      gender: p.gender ?? profile.gender ?? "",
      university: p.university ?? profile.university ?? "",
      custom_university: p.customUniversity ?? profile.customUniversity ?? "",
      school: p.school ?? profile.school ?? "",
      interests: cleanInterests,
      hobbies: p.hobbies ?? profile.hobbies ?? "",
    };

    let mappedProfile: UserProfile = {
      ...profile,
      name: p.name,
      phone: p.phone,
      location: p.location,
      bio: p.bio,
      gender: String(payload.gender),
      university: String(payload.university),
      customUniversity: String(payload.custom_university),
      school: String(payload.school),
      interests: cleanInterests,
      hobbies: String(payload.hobbies),
      imageUri: !hasNewLocalAvatar ? (nextImage || profile.imageUri) : profile.imageUri,
      ...(phoneChanged ? { phoneVerified: false } : {}),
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
          gender: payload.gender,
          university: payload.university,
          custom_university: payload.custom_university,
          school: payload.school,
          interests: payload.interests,
          hobbies: payload.hobbies,
        })
        .eq("id", userId)
        .select("*")
        .single();
      if (error) throw new Error(error.message);
      const mapped = mapServerProfile(data);
      mappedProfile = { ...mappedProfile, ...mapped };
    } catch (error) {
      // Showing "Profile Saved!" while this failed left users believing a change was stored.
      console.error("Profile update failed", error);
      profileSaved = false;
      profileSaveError = error instanceof Error ? error.message : "Profile update failed";
    }

    if (hasNewLocalAvatar) {
      try {
        const avatar = await uploadAvatar(nextImage);
        const avatarUrl = resolvePublicMediaUrl(avatar.avatar_url);
        if (avatarUrl) {
          mappedProfile.imageUri = avatarUrl;
          avatarUploaded = true;
        }
      } catch (error) {
        avatarError = error instanceof Error ? error.message : "Avatar upload failed";
        mappedProfile.imageUri = profile.imageUri;
      }
    }

    setProfile((prev) => ({
      ...prev,
      ...mappedProfile,
      phoneVerified: phoneChanged ? false : mappedProfile.phoneVerified,
    }));
    return {
      ok: profileSaved,
      avatarUploaded,
      error: profileSaveError || undefined,
      avatarError: avatarError || undefined,
    };
  }

  async function verifyWhatsAppSendCode(phone: string): Promise<{ ok: boolean; message?: string }> {
    return sendWhatsAppOtp(phone);
  }

  async function verifyWhatsAppCheckCode(code: string, phone: string): Promise<{ ok: boolean; message?: string }> {
    const result = await verifyWhatsAppOtpCode(phone, code);
    if (result.ok) await refreshProfile();
    return result;
  }

  async function verifyPhoneSendCode(phone: string): Promise<{ ok: boolean; message?: string }> {
    return sendPhoneOtp(phone);
  }

  async function verifyPhoneCheckCode(code: string, phone: string): Promise<{ ok: boolean; message?: string }> {
    const result = await verifyPhoneOtpCode(phone, code);
    if (result.ok) await refreshProfile();
    return result;
  }

  async function startChat(bookId: string, sellerId: string, sellerName: string): Promise<ChatThread> {
    const existing = chats.find(
      (c) => c.bookId === bookId && (c.otherUserId === sellerId || c.otherUserName === sellerName),
    );
    if (existing) return existing;

    const created = await createChat({ recipientId: sellerId, bookId });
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
    // Central policy gate: every chat screen uses this function, so links, OTP codes and spam
    // never reach the server even if a UI check is bypassed.
    const safeText = assertChatMessageAllowed(text);
    const response = await sendChatMessage(chatId, {
      content: safeText,
      type: "text",
      replyToMessageId: options?.replyToMessageId,
    });
    const rawMessage = (response.message as Record<string, unknown> | undefined) || {
      id: asString(response.id, `local-${Date.now()}`),
      content: safeText,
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
    const response = await sendChatImage(chatId, payload);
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
    const safeContent = assertChatMessageAllowed(content);
    const response = await editChatMessage(chatId, messageId, safeContent);
    const rawMessage = (response.message as Record<string, unknown> | undefined) || {
      id: messageId,
      content: safeContent,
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
    const response = await deleteChatMessage(chatId, messageId);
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
    const response = await reactChatMessage(chatId, messageId, emoji);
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
    // Forwarding must not become a way to pass a blocked link or OTP along.
    const source = chats.find((chat) => chat.id === chatId)?.messages.find((message) => message.id === messageId);
    if (source && source.type !== "image" && !source.isDeleted) {
      assertChatMessageAllowed(source.text);
    }
    const response = await forwardChatMessage(chatId, messageId, targetChatId);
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
    if (!chatId || !realtimeRef.current) return;
    realtimeRef.current.sendTyping(chatId, isTyping, profile.name);
  }

  async function markChatAsRead(
    chatId: string,
    options?: { limit?: number; before?: string },
  ): Promise<{ hasMore: boolean; loadedCount: number }> {
    const messagesData = await getChatMessages(chatId, options);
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
    // Notifications are Supabase-pgsql-backed (user_id-scoped, RLS). Logged out there is no auth
    // and no row to update, so do nothing — never mutate local UI state to diverge from the DB.
    if (!isLoggedInRef.current) return;
    setNotifications((prev) =>
      prev.map((notification) =>
        notification.id === id ? { ...notification, read: true } : notification,
      ),
    );

    try {
      await markNotificationReadRemote(id);
    } catch (error) {
      console.error("Failed to mark notification as read", error);
      await refreshNotifications();
    }
  }

  async function markNotificationsReadAll() {
    // Same Supabase-only rule as markNotificationRead: skip entirely when there is no session.
    if (!isLoggedInRef.current) return;
    setNotifications((prev) =>
      prev.map((notification) =>
        notification.read ? notification : { ...notification, read: true },
      ),
    );

    try {
      await markNotificationsReadAllRemote();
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

  // Keep action identities permanently stable across AppProvider renders so the split context
  // memos below actually prevent cross-context re-renders, and screen focus/effect hooks never
  // re-fire just because an unrelated state slice updated.
  const contextActionsRef = useRef({
    setNotificationPref,
    setTheme,
    setHasSeenOnboarding,
    login,
    signup,
    googleLogin,
    completeGoogleOAuthCallback,
    logout,
    refreshProfile,
    updateProfile,
    verifyPhoneSendCode,
    verifyPhoneCheckCode,
    verifyWhatsAppSendCode,
    verifyWhatsAppCheckCode,
    verifySignupOtp,
    resendSignupCode,
    loadMoreBooks,
    addBook,
    updateBook,
    removeBook,
    markBrowseSeen,
    setCatalogActive,
    toggleFavorite,
    refreshBooks,
    refreshMyBooks,
    refreshFavorites,
    setHasSeenCart,
    addToCart,
    removeFromCart,
    updateCartQuantity,
    clearCart,
    placeOrder,
    placeOrderForSeller,
    refreshOrders,
    refreshChats,
    startChat,
    sendMessage,
    sendImageMessage,
    editMessage,
    deleteMessage,
    reactToMessage,
    forwardMessage,
    setChatTyping,
    markChatAsRead,
    addNotification,
    markNotificationRead,
    markNotificationsReadAll,
  });
  contextActionsRef.current = {
    setNotificationPref,
    setTheme,
    setHasSeenOnboarding,
    login,
    signup,
    googleLogin,
    completeGoogleOAuthCallback,
    logout,
    refreshProfile,
    updateProfile,
    verifyPhoneSendCode,
    verifyPhoneCheckCode,
    verifyWhatsAppSendCode,
    verifyWhatsAppCheckCode,
    verifySignupOtp,
    resendSignupCode,
    loadMoreBooks,
    addBook,
    updateBook,
    removeBook,
    markBrowseSeen,
    setCatalogActive,
    toggleFavorite,
    refreshBooks,
    refreshMyBooks,
    refreshFavorites,
    setHasSeenCart,
    addToCart,
    removeFromCart,
    updateCartQuantity,
    clearCart,
    placeOrder,
    placeOrderForSeller,
    refreshOrders,
    refreshChats,
    startChat,
    sendMessage,
    sendImageMessage,
    editMessage,
    deleteMessage,
    reactToMessage,
    forwardMessage,
    setChatTyping,
    markChatAsRead,
    addNotification,
    markNotificationRead,
    markNotificationsReadAll,
  };

  const stableSessionActions = useMemo(() => ({
    setNotificationPref: (...args: Parameters<typeof setNotificationPref>) => contextActionsRef.current.setNotificationPref(...args),
    setTheme: (...args: Parameters<typeof setTheme>) => contextActionsRef.current.setTheme(...args),
    setHasSeenOnboarding: (...args: Parameters<typeof setHasSeenOnboarding>) => contextActionsRef.current.setHasSeenOnboarding(...args),
    login: (...args: Parameters<typeof login>) => contextActionsRef.current.login(...args),
    signup: (...args: Parameters<typeof signup>) => contextActionsRef.current.signup(...args),
    googleLogin: (...args: Parameters<typeof googleLogin>) => contextActionsRef.current.googleLogin(...args),
    completeGoogleOAuthCallback: (...args: Parameters<typeof completeGoogleOAuthCallback>) => contextActionsRef.current.completeGoogleOAuthCallback(...args),
    logout: (...args: Parameters<typeof logout>) => contextActionsRef.current.logout(...args),
    refreshProfile: (...args: Parameters<typeof refreshProfile>) => contextActionsRef.current.refreshProfile(...args),
    updateProfile: (...args: Parameters<typeof updateProfile>) => contextActionsRef.current.updateProfile(...args),
    verifyPhoneSendCode: (...args: Parameters<typeof verifyPhoneSendCode>) => contextActionsRef.current.verifyPhoneSendCode(...args),
    verifyPhoneCheckCode: (...args: Parameters<typeof verifyPhoneCheckCode>) => contextActionsRef.current.verifyPhoneCheckCode(...args),
    verifyWhatsAppSendCode: (...args: Parameters<typeof verifyWhatsAppSendCode>) => contextActionsRef.current.verifyWhatsAppSendCode(...args),
    verifyWhatsAppCheckCode: (...args: Parameters<typeof verifyWhatsAppCheckCode>) => contextActionsRef.current.verifyWhatsAppCheckCode(...args),
    verifySignupOtp: (...args: Parameters<typeof verifySignupOtp>) => contextActionsRef.current.verifySignupOtp(...args),
    resendSignupCode: (...args: Parameters<typeof resendSignupCode>) => contextActionsRef.current.resendSignupCode(...args),
  }), []);

  const stableBooksActions = useMemo(() => ({
    loadMoreBooks: (...args: Parameters<typeof loadMoreBooks>) => contextActionsRef.current.loadMoreBooks(...args),
    addBook: (...args: Parameters<typeof addBook>) => contextActionsRef.current.addBook(...args),
    updateBook: (...args: Parameters<typeof updateBook>) => contextActionsRef.current.updateBook(...args),
    removeBook: (...args: Parameters<typeof removeBook>) => contextActionsRef.current.removeBook(...args),
    markBrowseSeen: (...args: Parameters<typeof markBrowseSeen>) => contextActionsRef.current.markBrowseSeen(...args),
    setCatalogActive: (...args: Parameters<typeof setCatalogActive>) => contextActionsRef.current.setCatalogActive(...args),
    toggleFavorite: (...args: Parameters<typeof toggleFavorite>) => contextActionsRef.current.toggleFavorite(...args),
    refreshBooks: (...args: Parameters<typeof refreshBooks>) => contextActionsRef.current.refreshBooks(...args),
    refreshMyBooks: (...args: Parameters<typeof refreshMyBooks>) => contextActionsRef.current.refreshMyBooks(...args),
    refreshFavorites: (...args: Parameters<typeof refreshFavorites>) => contextActionsRef.current.refreshFavorites(...args),
  }), []);

  const stableCartActions = useMemo(() => ({
    setHasSeenCart: (...args: Parameters<typeof setHasSeenCart>) => contextActionsRef.current.setHasSeenCart(...args),
    addToCart: (...args: Parameters<typeof addToCart>) => contextActionsRef.current.addToCart(...args),
    removeFromCart: (...args: Parameters<typeof removeFromCart>) => contextActionsRef.current.removeFromCart(...args),
    updateCartQuantity: (...args: Parameters<typeof updateCartQuantity>) => contextActionsRef.current.updateCartQuantity(...args),
    clearCart: (...args: Parameters<typeof clearCart>) => contextActionsRef.current.clearCart(...args),
    placeOrder: (...args: Parameters<typeof placeOrder>) => contextActionsRef.current.placeOrder(...args),
    placeOrderForSeller: (...args: Parameters<typeof placeOrderForSeller>) => contextActionsRef.current.placeOrderForSeller(...args),
    refreshOrders: (...args: Parameters<typeof refreshOrders>) => contextActionsRef.current.refreshOrders(...args),
  }), []);

  const stableChatsActions = useMemo(() => ({
    refreshChats: (...args: Parameters<typeof refreshChats>) => contextActionsRef.current.refreshChats(...args),
    startChat: (...args: Parameters<typeof startChat>) => contextActionsRef.current.startChat(...args),
    sendMessage: (...args: Parameters<typeof sendMessage>) => contextActionsRef.current.sendMessage(...args),
    sendImageMessage: (...args: Parameters<typeof sendImageMessage>) => contextActionsRef.current.sendImageMessage(...args),
    editMessage: (...args: Parameters<typeof editMessage>) => contextActionsRef.current.editMessage(...args),
    deleteMessage: (...args: Parameters<typeof deleteMessage>) => contextActionsRef.current.deleteMessage(...args),
    reactToMessage: (...args: Parameters<typeof reactToMessage>) => contextActionsRef.current.reactToMessage(...args),
    forwardMessage: (...args: Parameters<typeof forwardMessage>) => contextActionsRef.current.forwardMessage(...args),
    setChatTyping: (...args: Parameters<typeof setChatTyping>) => contextActionsRef.current.setChatTyping(...args),
    markChatAsRead: (...args: Parameters<typeof markChatAsRead>) => contextActionsRef.current.markChatAsRead(...args),
  }), []);

  const stableNotificationActions = useMemo(() => ({
    addNotification: (...args: Parameters<typeof addNotification>) => contextActionsRef.current.addNotification(...args),
    markNotificationRead: (...args: Parameters<typeof markNotificationRead>) => contextActionsRef.current.markNotificationRead(...args),
    markNotificationsReadAll: (...args: Parameters<typeof markNotificationsReadAll>) => contextActionsRef.current.markNotificationsReadAll(...args),
  }), []);

  const sessionValue = useMemo<SessionStateValue>(() => ({
    profile,
    theme,
    colors,
    isLoggedIn,
    isLoading,
    isGoogleAuthInProgress,
    hasSeenOnboarding,
    notificationPrefs,
    ...stableSessionActions,
  }), [
    profile,
    theme,
    colors,
    isLoggedIn,
    isLoading,
    isGoogleAuthInProgress,
    hasSeenOnboarding,
    notificationPrefs,
    stableSessionActions,
  ]);

  const booksValue = useMemo<BooksStateValue>(() => ({
    books,
    myBooks,
    favoriteBooks,
    booksLoading,
    booksTotal,
    booksHasMore,
    booksLoadingMore,
    browseNewBooksCount,
    favorites,
    isFavorite,
    ...stableBooksActions,
  }), [
    books,
    myBooks,
    favoriteBooks,
    booksLoading,
    booksTotal,
    booksHasMore,
    booksLoadingMore,
    browseNewBooksCount,
    favorites,
    isFavorite,
    stableBooksActions,
  ]);

  const cartValue = useMemo(() => ({
    cart,
    orders,
    cartTotal,
    cartCount,
    hasSeenCart,
    ...stableCartActions,
  }), [
    cart,
    orders,
    cartTotal,
    cartCount,
    hasSeenCart,
    stableCartActions,
  ]);

  const chatsValue = useMemo(() => ({
    chats,
    ...stableChatsActions,
  }), [
    chats,
    stableChatsActions,
  ]);

  const notificationsValue = useMemo(() => ({
    notifications,
    setNotifications,
    unreadNotifCount,
    ...stableNotificationActions,
  }), [
    notifications,
    setNotifications,
    unreadNotifCount,
    stableNotificationActions,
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
