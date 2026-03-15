import React, { createContext, useContext, useState, useEffect, useMemo, useRef, useCallback, ReactNode } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState, Platform } from "react-native";
import * as ExpoLocation from "expo-location";
import * as WebBrowser from "expo-web-browser";
import { router } from "expo-router";
import * as AuthSession from "expo-auth-session";


import * as Google from "expo-auth-session/providers/google";
import Constants from "expo-constants";
import { themes, type ThemeName, type ThemeColors } from "@/constants/colors";
import { requestPreciseLocation } from "@/lib/location-permission";
import {
  addToCartApi,
  AUTH_TOKEN_KEY,
  clearAuthToken,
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
  getMeApi,
  getNotificationsApi,
  getOrdersApi,
  loginApi,
  markNotificationReadApi,
  markNotificationsReadAllApi,
  placeOrderApi,
  registerPushTokenApi,
  reactChatMessageApi,
  removeFromCartApi,
  sendChatImageApi,
  sendChatMessageApi,
  setAuthToken,
  signupApi,
  socialLoginApi,
  updateLocationApi,
  updateBookApi,
  updateProfileApi,
  uploadAvatarApi,
} from "@/lib/mobile-api";
import { getApiUrl } from "@/lib/query-client";
import { createRealtimeSocket, type RealtimePayload } from "@/lib/realtime-socket";
import { encryptData, decryptData, isEncrypted } from "@/lib/encryption";
import type { Socket } from "socket.io-client";

WebBrowser.maybeCompleteAuthSession();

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

const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim() || undefined;
const GOOGLE_ANDROID_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID?.trim() || undefined;
const GOOGLE_IOS_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim() || undefined;
const GOOGLE_FALLBACK_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID?.trim() || undefined;
const GOOGLE_PUBLIC_SECRET =
  process.env.EXPO_PUBLIC_GOOGLE_CLIENT_SECRET?.trim() ||
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_SECRET?.trim();
const GOOGLE_PKCE_STORAGE_KEY = "mk_google_pkce_verifier";
const GOOGLE_AUTH_PENDING_KEY = "mk_google_auth_pending";

if (GOOGLE_PUBLIC_SECRET) {
  console.warn(
    "Security warning: Google client secrets must not be set in EXPO_PUBLIC_* env vars. Move them to server-only env vars.",
  );
}

export type BookCondition = "Like New" | "Good" | "Fair" | "Used";
export type BookCategory = "Fiction" | "Science" | "Education" | "Technology" | "Literature" | "Children" | "History" | "Self-Help" | "Softcopy";
export type AppLanguage = "en";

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

// ═══════════════════════════════════════
// Full translations — EN + NE (Upgraded)
// ═══════════════════════════════════════
const translations: Record<AppLanguage, Record<string, string>> = {
  en: {
    home: "Home", browse: "Browse", sell: "Sell", cart: "Cart", profile: "Profile",
    settings: "Settings", search: "Search books, authors...",
    nearMeSearch: "Search Near Me",
    softcopy: "Softcopy/Digital", premiumUi: "Material Premium Interface",
    namaste: "Namaste,",
    browseByCategory: "Browse by Category", likeNewBooks: "Like New Books",
    seeAll: "See All", newArrivals: "New Arrivals", nearYou: "Near You",
    topSellers: "Top Sellers", cheapestBooks: "Cheapest Books",
    brokerFree: "BROKER-FREE", buyAndSell: "Buy & Sell Books",
    sellABook: "+ Sell a Book", booksListed: "Books Listed",
    categories: "Categories", paymentMethods: "Payment Methods",
    addToCart: "Add to Cart", viewCart: "View Cart",
    chatWithSeller: "Chat with Seller", warning: "Warning",
    purchaseWarning: "Please verify the book condition and seller details before purchasing. Mero Kitab is not responsible for disputes after delivery.",
    continuePurchase: "Continue", cancel: "Cancel",
    editProfile: "Edit Profile", save: "Save",
    noActiveListings: "No active listings", noOrders: "No orders yet",
    myListings: "My Listings", orders: "Orders",
    appearance: "Appearance", theme: "Theme", language: "Language",
    notifications: "Notifications", account: "Account", support: "Support",
    about: "About Mero Kitab", version: "Mero Kitab v1.1.0 (Sustainable)",
    madeInNepal: "Made with 💚 in Nepal",
    listed: "Listed", sold: "Sold",
    turnOldBooks: "Turn your old books into someone's new story.",
    all: "All", booksFound: "books found", clearFilters: "Clear filters",
    condition: "Condition", sortBy: "Sort By", newest: "Newest",
    priceLowHigh: "Price: Low to High", priceHighLow: "Price: High to Low",
    noBooksFound: "No books found", adjustSearch: "Try adjusting your search or filters",
    bookTitle: "Book Title", author: "Author", price: "Price",
    originalPrice: "Original Price", description: "Description",
    category: "Category", bookPhoto: "Book Photo", addBookPhoto: "Add Book Photo",
    tapToUpload: "Tap to upload book cover", bookDetails: "Book Details",
    contactInfo: "Contact Info", yourName: "Your Name", phoneNumber: "Phone Number",
    location: "Location", listMyBook: "List My Book",
    priceNegotiable: "Price Negotiable",
    sellerInfo: "Seller Info",
    checkout: "Checkout", orderSummary: "Order Summary",
    total: "Total", selectPayment: "Select Payment Method",
    payNow: "Pay Now", totalAmount: "Total Amount",
    orderPlaced: "Order Placed!", paymentSuccess: "Your payment was successful",
    backToHome: "Back to Home", viewMyOrders: "View My Orders",
    loginRequired: "Login Required", pleaseLoginFirst: "Please login to continue.",
    phoneRequired: "Phone Required", pleaseAddPhone: "Please add your phone number before listing a book. You can still buy books without a phone number.",
    verifyPhone: "Verify Phone", enterCode: "Enter the 6-digit code sent to",
    verify: "Verify", resendCode: "Resend Code",
    invalidCode: "Invalid code. Please try again.",
    phoneVerified: "Phone Verified!", phoneVerifiedMsg: "Your phone number has been verified successfully.",
    changePassword: "Change Password", wallet: "Wallet",
    orderHistory: "Order History", logout: "Logout",
    helpFaq: "Help & FAQ", termsOfService: "Terms of Service",
    privacyPolicy: "Privacy Policy",
    sellerDetails: "Seller Details", booksBy: "Books by",
    bookCondition: "Book Condition", negotiable: "Negotiable",
    items: "items", item: "item", empty: "Empty",
    yourCartEmpty: "Your cart is empty",
    browseBooks: "Browse books and add them to your cart",
    proceedCheckout: "Proceed to Checkout",
    verifyBeforePurchase: "Verify book details and seller info before purchase.",
    youSave: "You save", onThisOrder: "on this order!",
    pushNotifications: "Push Notifications",
    getAlerts: "Get alerts for messages & updates",
    walletBalance: "Your balance: Rs. 0",
    comingSoon: "Coming Soon",
    passwordChangeComingSoon: "Password change feature is coming soon!",
    loggedOut: "You have been logged out.",
    contactUs: "Contact us: support@merokitab.com",
    termsText: "Mero Kitab Terms of Service v1.0",
    privacyText: "Your data is safe with Mero Kitab.",
    bookPhotoRequired: "Book Photo Required",
    invalidBookImage: "Invalid Book Image",
    imageNotBook: "The uploaded image doesn't appear to be a book. Please upload a clear photo of the book cover.",
    googleLogin: "Continue with Google",
    signupGoogle: "Sign up with Google",
    loading: "Loading Mero Kitab...",
    softcopyBadge: "SOFTCOPY",
    hardcopyBadge: "PHYSICAL",
    viewSellerProfile: "View Seller Profile",
    active: "Active", soldStatus: "Sold", rating: "Rating", partiallySold: "Partially Sold",
    missingFields: "Missing fields",
    bookTitleRequired: "Book title is required.",
    priceRequired: "Price is required.",
    selectOneCategory: "Please select at least one category.",
    selectBookCondition: "Please select book condition.",
    descriptionRequired20: "Description must be at least 20 words.",
    pdfRequired: "PDF Required",
    uploadPdfSoftcopy: "Please upload a PDF for softcopy.",
    invalidPrice: "Invalid price",
    softcopyPriceRangeMsg: "Softcopy price must be Free (1) or between Rs. 9 and Rs. 29.",
    listingFailed: "Listing Failed",
    listingFailedMsg: "Something went wrong while listing your book. Please try again.",
    listedTitle: "Book Listed! 🎉",
    listedLiveMsg: "Your book is now live and visible to buyers near you.",
    current: "Current",
    pdfAttached: "PDF Attached",
    pdfPickFailed: "Failed to pick PDF.",
    allowPhotoAccess: "Allow photo library access.",
    photoUploadedOptimized: "Photo uploaded and optimized.",
    photoProcessFailed: "Failed to process image.",
    uploadPdfFile: "Upload PDF File",
    digitalCoverAuto: "A digital cover image will be generated automatically.",
    selectedCount: "selected",
    Fiction: "Fiction", Science: "Science", Education: "Education", Technology: "Technology", Literature: "Literature", Children: "Children", History: "History", "Self-Help": "Self-Help", Softcopy: "Softcopy",
    ourFeature: "Earn Point", adMarketingEarning: "Collect points",
    totalModules: "Total Modules", activeFeatures: "Active Features",
    featureGrid: "Earn Point or Collect points", featureDescription: "Includes Video Ads, Marketing Ads, Google Ads, Custom Ads, and extra earning channels.",
    watchAdToActivate: "Watch ad to activate", demoAdSupported: "Demo ad supported",
    manage: "Manage", preparingAd: "Preparing Ad",
    standardThemes: "Standard Themes", premiumAetherThemes: "Premium Aether Themes",
    allNotifications: "All Notifications", orderUpdates: "Order Updates",
    newMessages: "New Messages", accountActivity: "Account & Activity",
    unlockPremiumFeature: "Collect & Grab points", transactionHistory: "Transaction History",
    printStatement: "Print Statement", supportLegal: "Support & Legal",
    contactUsHelp: "Contact Us / Help", meroKitabSupport: "Mero Kitab Support",
    chatbotAssistant: "Chatbot Assistant", typeYourQuestion: "Type your question...",
    discoverRareGems: "Discover Rare Gems",
    browseRareGemsDesc: "Browse thousands of second-hand books from local sellers. Find bestsellers at 70% off.",
    ecoFriendlyReading: "Eco-Friendly Reading",
    ecoFriendlyDesc: "Give old books a new home and help the environment. Save money while saving the planet.",
    secureSimple: "Secure & Simple",
    secureSimpleDesc: "Verified sellers, secure payments, and easy chat. Buying and selling books has never been easier.",
    getStarted: "Get Started", next: "Next", skipIntro: "Skip Intro",
    allAds: "All Notifications",
    imageUploadLocked: "Image Upload Locked",
    imageUploadLock: "When you once upload image you cannot re-upload or edit option.",
    beforeUploading: "Before Uploading",
    imageFormats: "JPG, JPEG, PNG, WebP (Max 10MB)",
    pdfFormats: "Max size: 5 MB · PDF only",
    changePdf: "Change PDF",
    optimized: "Optimized",
    detectedTitle: "Detected title:",
    secondaryLocationRequired: "Secondary Location Required",
    invalidPriceMsg: "Please enter a valid price.",
    yesCancel: "Yes, Cancel",
    noContinue: "No, Continue",
    processCancelled: "Process cancelled",
    words: "words",
    sellerLocation: "Seller Location",
    exactLocationAuto: "Exact Location (auto-detected)",
    detectExactLocation: "Detect Exact Location",
    secondaryPickupAddress: "Secondary Pickup Address",
    secondaryPickupRequired: "Required when exact location is unavailable",
    secondaryPlaceholder: "e.g. House no., landmark, tole",
    originalPriceLabel: "Original Price",
    negotiableLabel: "Negotiable",
    softcopyLabel: "Softcopy",
    chatbotGreeting: "Namaste! I am Mero Kitab Support Bot. Ask me about second-hand books, softcopy/PDF, buying, selling, reporting, and account help.",
  },
};

interface SessionStateValue {
  profile: UserProfile;
  theme: ThemeName;
  colors: ThemeColors;
  language: AppLanguage;
  t: (key: string) => string;
  isLoggedIn: boolean;
  isLoading: boolean;
  isGoogleAuthInProgress: boolean;
  hasSeenOnboarding: boolean;
  setTheme: (t: ThemeName) => Promise<void>;
  setLanguage: (l: AppLanguage) => Promise<void>;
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
  getStoredAuthToken: () => Promise<string | null>;
  getMeApi: () => Promise<UserProfile>;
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

async function getStableSocialEmail(provider: "google") {
  const storageKey = `mk_social_${provider}_email`;
  const existing = await AsyncStorage.getItem(storageKey);
  if (existing) return existing;

  const generated = `${provider}_${Date.now()}@merokitab.local`;
  await AsyncStorage.setItem(storageKey, generated);
  return generated;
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
  const [cart, setCart] = useState<CartItem[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [chats, setChats] = useState<ChatThread[]>([]);
  const [typingByChat, setTypingByChat] = useState<Record<string, string>>({});
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [theme, setThemeState] = useState<ThemeName>("light");
  const [language, setLanguageState] = useState<AppLanguage>("en");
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
  // Correct Expo Go detection: covers both 'expo' appOwnership (dev tunnel) and 'storeClient' (Expo Store build)
  const isExpoGo =
    (Constants as any).appOwnership === "expo" ||
    Constants.executionEnvironment === "storeClient";
  const isWeb = Platform.OS === "web";
  const isNativeAndroid = Platform.OS === "android" && !isWeb;
  const isDevelopment = __DEV__;

  const developmentLog = (message: string, data?: any) => {
    if (isDevelopment || process.env.EXPO_PUBLIC_DEBUG_GOOGLE_AUTH === "true") {
      console.log(`[GoogleAuth:${Platform.OS}] ${message}`, data || "");
    }
  };
  // Force direct browser auth for all Android users. 
  // This bypasses the blocked auth.expo.io proxy in restricted regions.
  const useDirectBrowserAuth = isNativeAndroid;

  const googleRedirectUri = useMemo(() => {
    // For all mobile platforms (Expo Go, iOS, Android), use Expo Auth proxy
    // This is the only reliable redirect URI that works with Google OAuth
    if (!isWeb) {
      // Use direct native scheme to bypass all proxies (Expo/Render).
      // This is the fastest and most reliable way if proxies are blocked.
      const uri = AuthSession.makeRedirectUri({
        scheme: "merokitab",
        path: "oauthredirect",
      });
      console.log("[OAuth] Using native scheme redirect:", uri);
      return uri;
    }

    // For web, use the web redirect
    const uri = AuthSession.makeRedirectUri({ path: "oauthredirect" });
    console.log("[OAuth] Web redirect URI:", uri);
    return uri;
  }, [isWeb]);

  const googleWebClientId = GOOGLE_WEB_CLIENT_ID || GOOGLE_FALLBACK_CLIENT_ID;
  const googlePlatformClientId =
    Platform.OS === "android"
      ? GOOGLE_ANDROID_CLIENT_ID
      : Platform.OS === "ios"
        ? GOOGLE_IOS_CLIENT_ID
        : undefined;
  // Always use web client ID for implicit grant (id_token) on mobile.
  // For Expo Go, always use web client ID to match the redirect URI
  const googleEffectiveClientId = isWeb
    ? googleWebClientId
    : googlePlatformClientId || googleWebClientId;

  // For web and iOS standalone, use the hook-based flow.
  // For Android / Expo Go, we bypass the hook and use direct browser auth.
  const [googleRequest, googleResponse, googlePromptAsync] = Google.useAuthRequest({
    clientId: googleEffectiveClientId,
    webClientId: googleWebClientId,
    androidClientId: GOOGLE_ANDROID_CLIENT_ID,
    iosClientId: GOOGLE_IOS_CLIENT_ID,
    redirectUri: googleRedirectUri || undefined,
    responseType: useDirectBrowserAuth ? AuthSession.ResponseType.IdToken : undefined,
    shouldAutoExchangeCode: false,
    scopes: ["openid", "profile", "email"],
  });
  // Keep refs that always point to the latest hook values so async code can read them.
  const googleRequestRef = useRef(googleRequest);
  useEffect(() => { googleRequestRef.current = googleRequest; }, [googleRequest]);
  const googlePromptAsyncRef = useRef(googlePromptAsync);
  useEffect(() => { googlePromptAsyncRef.current = googlePromptAsync; }, [googlePromptAsync]);
  const getRuntimeGoogleRedirectUri = useCallback(() => {
    const requestRedirectUri = asString(
      (googleRequestRef.current as { redirectUri?: string } | null)?.redirectUri,
    );
    if (requestRedirectUri) return requestRedirectUri;
    if (googleRedirectUri) return googleRedirectUri;
    // Fallback for web only
    if (isWeb) {
      return AuthSession.makeRedirectUri({ path: "oauthredirect" });
    }
    // For mobile, always use Expo proxy
    return `https://auth.expo.io/@merokitabs-organization/merokitab`;
  }, [googleRedirectUri, isWeb]);
  const shouldLogGoogleAuthDebug = process.env.EXPO_PUBLIC_DEBUG_GOOGLE_AUTH === "true";

  const markRefresh = useCallback((bucket: RefreshBucket) => {
    lastRefreshAtRef.current[bucket] = Date.now();
  }, []);

  const shouldRefresh = useCallback((bucket: RefreshBucket) => {
    const last = lastRefreshAtRef.current[bucket] || 0;
    return Date.now() - last >= DATA_REFRESH_INTERVALS_MS[bucket];
  }, []);


  useEffect(() => {
    if (!shouldLogGoogleAuthDebug) return;
    const requestUrl = asString((googleRequest as { url?: string } | null)?.url);
    if (!requestUrl) return;
    const runtimeRedirectUri = getRuntimeGoogleRedirectUri();
    const responseType = asString((googleRequest as { responseType?: string } | null)?.responseType, "unknown");
    developmentLog("OAuth Request Prepared", {
      isExpoGo,
      useDirectBrowserAuth,
      isWeb,
      responseType,
      effectiveClientId: googleEffectiveClientId,
      redirectUri: runtimeRedirectUri,
      requestUrl,
    });
  }, [
    shouldLogGoogleAuthDebug,
    googleRequest,
    isExpoGo,
    useDirectBrowserAuth,
    isWeb,
    googleEffectiveClientId,
    googleWebClientId,
    getRuntimeGoogleRedirectUri,
  ]);

  // Shared lock for Google OAuth processing to prevent duplicate sign-in handling.
  // Used by both auto-complete effect and manual googleLogin() flow.
  const googleLoginProcessingRef = useRef(false);
  // When the user explicitly logs out, we must prevent the cached Google OAuth
  // response (still held in memory by expo-auth-session) from silently re-logging
  // the user back in.  This flag stays true until a NEW explicit login attempt.
  const hasUserLoggedOutRef = useRef(false);

  async function finalizeGoogleLoginTokens(params: {
    idToken?: string;
    accessToken?: string;
    source: "auto-response" | "oauthredirect" | "manual-flow";
  }): Promise<boolean> {
    const idToken = asString(params.idToken);
    const accessToken = asString(params.accessToken);
    if (!idToken && !accessToken) {
      throw new Error("Google callback did not include valid tokens.");
    }

    const response = await socialLoginApi(
      "google",
      { idToken, accessToken, name: "Google User" },
    );
    await setAuthToken(response.token);
    setHasSeenOnboardingState(true);
    await AsyncStorage.setItem("mk_onboarding", "true");
    await AsyncStorage.multiRemove([GOOGLE_PKCE_STORAGE_KEY, GOOGLE_AUTH_PENDING_KEY]);
    setIsLoggedIn(true);
    await refreshProfile();
    router.replace("/(tabs)");
    void Promise.allSettled([
      refreshBooks(), refreshCart(), refreshOrders(),
      refreshChats(), refreshNotifications(),
    ]).then(() => void syncPreciseLocation());
    if (shouldLogGoogleAuthDebug) {
      console.log("[GoogleAuthDebug] login-complete", {
        source: params.source,
        hasIdToken: Boolean(idToken),
        hasAccessToken: Boolean(accessToken),
      });
    }
    return true;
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
    // If the user explicitly logged out, do NOT auto-login with stale tokens.
    if (hasUserLoggedOutRef.current) return false;

    googleLoginProcessingRef.current = true;
    setIsGoogleAuthInProgress(true);
    try {
      const oauthError =
        asString(payload.errorDescription) ||
        asString(payload.error);
      if (oauthError) {
        throw new Error(oauthError);
      }

      let idToken = asString(payload.idToken);
      let accessToken = asString(payload.accessToken);
      const authCode = asString(payload.code);
      const runtimeRedirectUri = getRuntimeGoogleRedirectUri();

      if (!idToken && !accessToken && authCode) {
        const inMemoryVerifier = asString(
          (googleRequestRef.current as { codeVerifier?: string } | null)?.codeVerifier,
        );
        const storedVerifier = asString(await AsyncStorage.getItem(GOOGLE_PKCE_STORAGE_KEY));
        const codeVerifier = inMemoryVerifier || storedVerifier;

        if (!codeVerifier) {
          throw new Error("Google callback is missing PKCE verifier. Please retry sign in.");
        }

        const tokenResponse = await AuthSession.exchangeCodeAsync(
          {
            clientId: googleEffectiveClientId || "",
            code: authCode,
            redirectUri: runtimeRedirectUri,
            extraParams: { code_verifier: codeVerifier },
          },
          Google.discovery,
        );
        idToken = asString(tokenResponse.idToken);
        accessToken = asString(tokenResponse.accessToken);
      }

      return await finalizeGoogleLoginTokens({
        idToken,
        accessToken,
        source: "oauthredirect",
      });
    } catch (error) {
      console.warn("[GoogleAuth] Callback login failed", error);
      await AsyncStorage.removeItem(GOOGLE_AUTH_PENDING_KEY);
      return false;
    } finally {
      googleLoginProcessingRef.current = false;
      setTimeout(() => setIsGoogleAuthInProgress(false), 500);
    }
  }

  // Auto-complete Google login when the app resumes with a valid OAuth response.
  // This handles the case where the browser redirect re-mounts the component.
  useEffect(() => {
    if (!googleResponse || googleResponse.type !== "success") return;
    if (isLoggedIn) return; // Already logged in
    // If user explicitly logged out, ignore the stale Google response.
    if (hasUserLoggedOutRef.current) return;

    const resultAny = googleResponse as any;
    void completeGoogleOAuthCallback({
      idToken: asString(
        resultAny?.authentication?.idToken ||
        resultAny?.params?.id_token,
      ),
      accessToken: asString(
        resultAny?.authentication?.accessToken ||
        resultAny?.params?.access_token,
      ),
      code: asString(resultAny?.params?.code),
      error: asString(resultAny?.params?.error),
      errorDescription: asString(resultAny?.params?.error_description),
    });
  }, [googleResponse, isLoggedIn]);

  const colors = themes[theme];

  function t(key: string): string {
    return translations[language]?.[key] || translations.en[key] || key;
  }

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
    const me = await getMeApi();
    const mapped = mapServerProfile(me);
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
              title: `New message from ${incomingChat.otherUserName} 💬`,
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
      const [savedTheme, savedLang, savedOnboarding, token] = await Promise.all([
        AsyncStorage.getItem("mk_theme"),
        AsyncStorage.getItem("mk_lang"),
        AsyncStorage.getItem("mk_onboarding"),
        getStoredAuthToken(),
      ]);

      if (savedTheme && savedTheme in themes) setThemeState(savedTheme as ThemeName);
      if (savedLang === "en") setLanguageState("en");
      if (savedOnboarding === "true") setHasSeenOnboardingState(true);

      if (token) {
        const isLikelyJwt = token.split(".").length === 3;
        if (!isLikelyJwt) {
          await clearAuthToken();
          setIsLoggedIn(false);
          void refreshBooks().catch(() => setBooks(SEED_BOOKS));
        } else {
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
              refreshNotifications(),
            ]).then(() => {
              void syncPreciseLocation();
            });
          } catch (error) {
            if (isAuthError(error)) {
              // Token expired or invalid — silently clean up (not a real error)
              await clearAuthToken();
              setIsLoggedIn(false);
              void refreshBooks().catch(() => setBooks(SEED_BOOKS));
            } else if (isTransientNetworkError(error)) {
              // Server is slow / cold-starting — keep the user logged in
              // optimistically and retry profile fetch in the background.
              console.warn("Server unreachable during startup, keeping session optimistic:", error instanceof Error ? error.message : error);
              setIsLoggedIn(true);
              void refreshBooks().catch(() => setBooks(SEED_BOOKS));
              // Retry profile fetch after a delay
              setTimeout(() => {
                void refreshProfile().catch(() => { });
              }, 5000);
            } else {
              // Unknown error — clear auth as a safety measure.
              console.warn("Profile validation failed. Forcing login:", error instanceof Error ? error.message : error);
              await clearAuthToken();
              setIsLoggedIn(false);
              void refreshBooks().catch(() => setBooks(SEED_BOOKS));
            }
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
  async function setLanguage(l: AppLanguage) {
    setLanguageState(l);
    await AsyncStorage.setItem("mk_lang", l);
  }
  async function setHasSeenOnboarding(v: boolean) {
    setHasSeenOnboardingState(v);
    await AsyncStorage.setItem("mk_onboarding", v ? "true" : "false");
  }

  async function login(email: string, password: string): Promise<boolean> {
    if (!email || !password) return false;
    hasUserLoggedOutRef.current = false;
    const response = await loginApi(email, password);
    if (!response.token) return false;
    await setAuthToken(response.token);
    await refreshProfile();
    setIsLoggedIn(true);
    // Load other data in background — don't block login UX
    void Promise.allSettled([
      refreshBooks(),
      refreshCart(),
      refreshOrders(),
      refreshChats(),
      refreshNotifications(),
    ]).then(() => {
      void syncPreciseLocation();
    });
    return true;
  }

  async function signup(name: string, email: string, password: string): Promise<boolean> {
    if (!name || !email || !password) return false;
    try {
      const response = await signupApi(name, email, password);
      return Boolean(response.verificationRequired);
    } catch (error) {
      console.error("Signup failed", error);
      return false;
    }
  }

  async function googleLogin(): Promise<boolean> {
    if (googleLoginProcessingRef.current) return false;
    googleLoginProcessingRef.current = true;
    // User is explicitly starting a new login — clear the logout guard.
    hasUserLoggedOutRef.current = false;
    setIsGoogleAuthInProgress(true);
    try {
      const hasGoogleClientId = Boolean(googleEffectiveClientId);

      if (!hasGoogleClientId) {
        if (process.env.NODE_ENV !== "production") {
          console.warn("Using dev mockup login because client IDs are missing");
          const email = await getStableSocialEmail("google");
          const devResponse = await socialLoginApi("google", { email, name: "Google User" });
          await setAuthToken(devResponse.token);
          setHasSeenOnboardingState(true);
          await AsyncStorage.setItem("mk_onboarding", "true");
          await refreshProfile();
          setIsLoggedIn(true);
          router.replace("/(tabs)");
          await Promise.allSettled([
            refreshBooks(),
            refreshCart(),
            refreshOrders(),
            refreshChats(),
            refreshNotifications(),
          ]);
          await syncPreciseLocation();
          return true;
        }
        throw new Error("Google OAuth client IDs are missing in environment variables");
      }

      await AsyncStorage.setItem(GOOGLE_AUTH_PENDING_KEY, String(Date.now()));

      // ─── Direct browser-based OAuth for Android / Expo Go ───
      // Google's implicit grant (response_type=id_token) requires a Web-type
      // OAuth client ID and an HTTPS redirect URI. The Android client ID and
      // exp:// scheme are NOT supported for this flow.
      if (useDirectBrowserAuth) {
        const nonce = Math.random().toString(36).slice(2) + Date.now().toString(36);
        // Must use the WEB client ID for implicit grant (id_token)
        const directClientId = googleWebClientId || googleEffectiveClientId || "";
        // We use the Render backend as the OAuth redirect proxy.
        // This is necessary because auth.expo.io is blocked by some ISPs.
        // The backend server will receive the Google redirect and then bounce
        // back to our app's deep link (or Expo Go).
        const directRedirectUri = `${process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, "") || "https://merokitab.onrender.com"}/oauthredirect`;
        const googleAuthUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
        googleAuthUrl.searchParams.set("client_id", directClientId);
        googleAuthUrl.searchParams.set("redirect_uri", directRedirectUri);
        // We use code flow rather than implicit (id_token) because fragments (#)
        // are often lost during server redirects, while query params (?) are preserved.
        // In this implementation, the backend gets the token or code and passes it back.
        // However, to keep this client minimally changed, we still request id_token
        // and let the server append it. But remember implicit grant fragments drop.
        // For maximum compatibility with a custom server proxy:
        googleAuthUrl.searchParams.set("response_type", "id_token");
        googleAuthUrl.searchParams.set("scope", "openid profile email");
        googleAuthUrl.searchParams.set("nonce", nonce);
        
        // Pass the return deep link in the state parameter.
        // The backend /oauthredirect endpoint reads this and redirects back.
        const returnUrl = AuthSession.makeRedirectUri({ path: "oauthredirect" });
        const stateStr = `${returnUrl}?nonce=${nonce}`;
        googleAuthUrl.searchParams.set("state", stateStr);

        developmentLog("Starting direct browser auth via web client", {
          directRedirectUri,
          clientId: directClientId,
          authUrl: googleAuthUrl.toString(),
        });

        const browserResult = await WebBrowser.openAuthSessionAsync(
          googleAuthUrl.toString(),
          directRedirectUri,
        );

        if (browserResult.type !== "success") {
          const detail = browserResult.type;
          if (detail === "cancel" || detail === "dismiss") {
            await AsyncStorage.removeItem(GOOGLE_AUTH_PENDING_KEY);
            return false;
          }
          return false;
        }

        // Parse id_token from the redirect URL fragment (hash)
        const resultUrl = (browserResult as { url?: string }).url || "";
        const hashFragment = resultUrl.includes("#") ? resultUrl.split("#")[1] : "";
        const queryFragment = resultUrl.includes("?") ? resultUrl.split("?")[1]?.split("#")[0] : "";
        const fragmentParams = new URLSearchParams(hashFragment || queryFragment || "");

        const idToken = fragmentParams.get("id_token") || "";
        const accessToken = fragmentParams.get("access_token") || "";
        const resultError = fragmentParams.get("error") || "";

        if (resultError) {
          throw new Error(fragmentParams.get("error_description") || resultError);
        }

        if (!idToken && !accessToken) {
          throw new Error("Google sign-in did not return tokens. Please check your Google OAuth configuration.");
        }

        if (shouldLogGoogleAuthDebug) {
          console.log("[GoogleAuthDebug] direct-browser-result", {
            hasIdToken: Boolean(idToken),
            hasAccessToken: Boolean(accessToken),
          });
        }

        return await finalizeGoogleLoginTokens({
          idToken,
          accessToken,
          source: "manual-flow",
        });
      }

      // ─── Hook-based flow for Web & iOS ───
      // Wait for the Google OAuth request to become FULLY ready (up to 8 seconds).
      const MAX_WAIT_RETRIES = 40;
      const WAIT_DELAY_MS = 200;
      let readyRequest = googleRequestRef.current;
      const hasUrl = (r: typeof readyRequest) =>
        Boolean(r && (r as { url?: string }).url);

      if (!hasUrl(readyRequest)) {
        for (let attempt = 0; attempt < MAX_WAIT_RETRIES; attempt++) {
          await new Promise((r) => setTimeout(r, WAIT_DELAY_MS));
          readyRequest = googleRequestRef.current;
          if (hasUrl(readyRequest)) break;
        }
      }
      if (!readyRequest) {
        throw new Error(
          "Google OAuth is still initialising. Please check your internet connection and try again in a few seconds.",
        );
      }
      const initialCodeVerifier = asString((readyRequest as { codeVerifier?: string } | null)?.codeVerifier);
      if (initialCodeVerifier) {
        await AsyncStorage.setItem(GOOGLE_PKCE_STORAGE_KEY, initialCodeVerifier);
      } else {
        await AsyncStorage.removeItem(GOOGLE_PKCE_STORAGE_KEY);
      }
      const runtimeRedirectUri = asString(
        (readyRequest as { redirectUri?: string } | null)?.redirectUri,
        getRuntimeGoogleRedirectUri(),
      );

      if (shouldLogGoogleAuthDebug) {
        console.log("[GoogleAuthDebug] before-prompt", {
          isExpoGo,
          useDirectBrowserAuth,
          isWeb,
          effectiveClientId: googleEffectiveClientId,
          redirectUri: runtimeRedirectUri,
          requestUrl: asString((readyRequest as { url?: string } | null)?.url),
        });
      }

      // Retry promptAsync up to 4 times in case the request is still loading internally.
      let authResult: AuthSession.AuthSessionResult;
      const PROMPT_MAX_RETRIES = 4;
      const PROMPT_RETRY_DELAY = 2000;
      for (let attempt = 0; ; attempt++) {
        try {
          authResult = await googlePromptAsyncRef.current();
          break;
        } catch (promptError) {
          const msg = promptError instanceof Error ? promptError.message : "";
          const isNotReady = msg.includes("finished loading") || msg.includes("not ready");
          if (isNotReady && attempt < PROMPT_MAX_RETRIES) {
            await new Promise((r) => setTimeout(r, PROMPT_RETRY_DELAY));
            readyRequest = googleRequestRef.current || readyRequest;
            continue;
          }
          throw promptError;
        }
      }
      if (shouldLogGoogleAuthDebug) {
        console.log("[GoogleAuthDebug] prompt-result", {
          type: authResult?.type,
          params: (authResult as { params?: Record<string, unknown> } | null)?.params || null,
          hasAuthentication: Boolean((authResult as { authentication?: unknown } | null)?.authentication),
        });
      }
      if (authResult.type !== "success") {
        const detail = asString((authResult as Record<string, unknown>)?.type, "cancelled");
        if (detail === "cancel" || detail === "dismiss") {
          await AsyncStorage.removeItem(GOOGLE_AUTH_PENDING_KEY);
          return false;
        }
        const googleResponseAny = googleResponse as unknown as {
          error?: { message?: string };
        } | null;
        const authParamsAny = (authResult as unknown as {
          params?: Record<string, unknown>;
        } | null)?.params;
        const responseError =
          asString(googleResponseAny?.error?.message) ||
          asString(authParamsAny?.error_description) ||
          asString(authParamsAny?.error);
        if (responseError) throw new Error(responseError);
        return false;
      }

      const authResultAny = authResult as any;
      let idToken = asString(
        authResultAny?.authentication?.idToken ||
        authResultAny?.params?.id_token,
      );
      let accessToken = asString(
        authResultAny?.authentication?.accessToken ||
        authResultAny?.params?.access_token,
      );
      const authCode = asString(authResultAny?.params?.code);

      // Web/iOS flow may return an auth code that needs explicit exchange.
      if (!idToken && !accessToken && authCode) {
        const codeVerifier = asString((readyRequest as { codeVerifier?: string } | null)?.codeVerifier);
        if (!codeVerifier) {
          throw new Error("Missing PKCE code verifier for Google OAuth exchange.");
        }

        if (shouldLogGoogleAuthDebug) {
          console.log("[GoogleAuthDebug] exchange-code", {
            hasCode: Boolean(authCode),
            hasCodeVerifier: Boolean(codeVerifier),
            clientId: googleEffectiveClientId,
            redirectUri: runtimeRedirectUri,
          });
        }

        let tokenResponse: AuthSession.TokenResponse;
        try {
          tokenResponse = await AuthSession.exchangeCodeAsync(
            {
              clientId: googleEffectiveClientId || "",
              code: authCode,
              redirectUri: runtimeRedirectUri,
              extraParams: { code_verifier: codeVerifier },
            },
            Google.discovery,
          );
        } catch (exchangeError) {
          const err = exchangeError as {
            code?: string;
            message?: string;
            params?: Record<string, unknown>;
            response?: { status?: number };
          };
          if (shouldLogGoogleAuthDebug) {
            console.error("[GoogleAuthDebug] exchange-failed", {
              code: err?.code,
              message: err?.message,
              params: err?.params || null,
              status: err?.response?.status || null,
              clientId: googleEffectiveClientId,
              redirectUri: runtimeRedirectUri,
            });
          }
          const details =
            asString(err?.params?.error_description) ||
            asString(err?.params?.error) ||
            asString(err?.message) ||
            "Token exchange failed";
          throw new Error(`Google token exchange failed: ${details}`);
        }

        idToken = asString(tokenResponse.idToken);
        accessToken = asString(tokenResponse.accessToken);
        if (shouldLogGoogleAuthDebug) {
          console.log("[GoogleAuthDebug] exchange-result", {
            hasIdToken: Boolean(idToken),
            hasAccessToken: Boolean(accessToken),
          });
        }
      }

      if (!idToken && !accessToken) {
        throw new Error("Google sign-in did not return tokens. Check client IDs and redirect URIs.");
      }

      return await finalizeGoogleLoginTokens({
        idToken,
        accessToken,
        source: "manual-flow",
      });
    } catch (error) {
      console.warn("Google login failed", error);
      await AsyncStorage.removeItem(GOOGLE_AUTH_PENDING_KEY);
      return false;
    } finally {
      googleLoginProcessingRef.current = false;
      // Small delay ensures navigation and context state stabilize before lifting the guard
      setTimeout(() => setIsGoogleAuthInProgress(false), 800);
    }
  }

  async function logout() {
    // Mark that the user explicitly logged out so the Google OAuth
    // auto-complete effect does not re-login with stale tokens.
    hasUserLoggedOutRef.current = true;
    disconnectRealtime();
    await clearAuthToken();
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
    // Increment browse badge — new book listed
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
    } catch (error) {
      setCart(previousCart);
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
      }
    }
  }
  async function removeFromCart(bookId: string) {
    const previousCart = cart;
    setCart((prev) => prev.filter((item) => item.bookId !== bookId));
    try {
      await removeFromCartApi(bookId);
    } catch (error) {
      setCart(previousCart);
      throw error;
    }
    void refreshCart().catch(() => { });
  }

  async function clearCart() {
    const previousCart = cart;
    setCart([]);
    try {
      await clearCartApi();
    } catch (error) {
      setCart(previousCart);
      throw error;
    }
    void refreshCart().catch(() => { });
  }

  async function placeOrder(method: "esewa" | "khalti"): Promise<Order> {
    const created = await placeOrderApi(method);
    const updatedOrders = await refreshOrders();
    await Promise.allSettled([refreshCart(), refreshBooks()]);
    addNotificationInternal({ title: "Order Confirmed! ✅", body: `Your payment via ${method === "esewa" ? "eSewa" : "Khalti"} was successful. Your order is confirmed!`, type: "order" });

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

    try {
      const updated = await updateProfileApi(payload);
      const mapped = mapServerProfile(updated);
      mappedProfile = { ...mappedProfile, ...mapped };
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
    language,
    t,
    isLoggedIn,
    isLoading,
    isGoogleAuthInProgress,
    hasSeenOnboarding,
    setTheme,
    setLanguage,
    setHasSeenOnboarding,
    login,
    signup,
    googleLogin,
    completeGoogleOAuthCallback,
    logout,
    updateProfile,
    verifyPhoneSendCode,
    verifyPhoneCheckCode,
    getStoredAuthToken: async () => {
      const token = await getStoredAuthToken();
      return token;
    },
    getMeApi: async () => {
      const me = await getMeApi();
      return mapServerProfile(me);
    },
  }), [
    profile,
    theme,
    colors,
    language,
    t,
    isLoggedIn,
    isLoading,
    isGoogleAuthInProgress,
    hasSeenOnboarding,
    setTheme,
    setLanguage,
    setHasSeenOnboarding,
    login,
    signup,
    googleLogin,
    completeGoogleOAuthCallback,
    logout,
    updateProfile,
    verifyPhoneSendCode,
    verifyPhoneCheckCode,
  ]);

  const booksValue = useMemo<BooksStateValue>(() => ({
    books,
    addBook,
    updateBook,
    removeBook,
    browseNewBooksCount,
    markBrowseSeen,
  }), [books, addBook, updateBook, removeBook, browseNewBooksCount, markBrowseSeen]);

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
