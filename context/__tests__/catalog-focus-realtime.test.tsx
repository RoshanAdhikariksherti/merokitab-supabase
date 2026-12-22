/**
 * Provider-level regression for the focus-gated realtime catalog.
 *
 * Drives a real new_book event through the AppProvider's wired realtime handler while NO
 * marketplace screen is focused, and asserts:
 *   1. the "new listings" badge bumps but the catalog is NOT refetched (no getBooks call), and
 *   2. regaining focus (setCatalogActive(true)) triggers exactly one catch-up refresh.
 *
 * All network modules are mocked; the realtime transport is mocked to capture the onEvent
 * callback the provider registers, which is the real handleRealtimeEvent.
 */
import React from "react";
import { render, act, waitFor } from "@testing-library/react-native";
import { AppState } from "react-native";

// The provider only allows catalog refreshes while the app is foregrounded.
Object.defineProperty(AppState, "currentState", { value: "active", configurable: true });
jest.spyOn(AppState, "addEventListener").mockReturnValue({ remove: jest.fn() } as never);

jest.mock("@/lib/supabase", () => {
  const profileRow = { id: "u1", name: "Test", email: "t@e.com", phone: "9800000000" };
  const makeQuery = () => {
    const q: Record<string, any> = {};
    for (const m of ["select", "eq", "neq", "in", "order", "limit", "range", "gte", "lte", "is", "or", "filter"]) {
      q[m] = jest.fn(() => q);
    }
    q.single = jest.fn(() => Promise.resolve({ data: profileRow, error: null }));
    q.maybeSingle = jest.fn(() => Promise.resolve({ data: profileRow, error: null }));
    q.then = (res: any, rej: any) => Promise.resolve({ data: [], error: null }).then(res, rej);
    return q;
  };
  return {
    __esModule: true,
    supabase: {
      auth: {
        getSession: jest.fn(() =>
          Promise.resolve({ data: { session: { user: { id: "u1", email: "t@e.com", user_metadata: { name: "Test" } } } } })
        ),
        getUser: jest.fn(() => Promise.resolve({ data: { user: { id: "u1" } }, error: null })),
        signOut: jest.fn(() => Promise.resolve({ error: null })),
      },
      from: jest.fn(() => makeQuery()),
      functions: { invoke: jest.fn(() => Promise.resolve({ data: null, error: null })) },
      channel: jest.fn(() => ({ on: jest.fn().mockReturnThis(), subscribe: jest.fn(), track: jest.fn(), untrack: jest.fn(), send: jest.fn(), presenceState: jest.fn(() => ({})) })),
      removeChannel: jest.fn(() => Promise.resolve()),
    },
    getSupabaseProjectUrl: () => "https://test.supabase.co",
    getSupabaseAnonKey: () => "anon",
    isSupabaseConfigured: () => true,
  };
});

jest.mock("@/lib/supabase-data", () => {
  const impl: Record<string, any> = {
    isTransientNetworkError: jest.fn(() => false),
    getBooks: jest.fn(() => Promise.resolve({ books: [], total: 0 })),
    getCart: jest.fn(() => Promise.resolve({ items: [] })),
    getChats: jest.fn(() => Promise.resolve({ chats: [] })),
    getNotifications: jest.fn(() => Promise.resolve({ notifications: [] })),
    getOrders: jest.fn(() => Promise.resolve({ orders: [] })),
    getFavorites: jest.fn(() => Promise.resolve([])),
    getChatMessages: jest.fn(() => Promise.resolve({ messages: [] })),
    registerPushToken: jest.fn(() => Promise.resolve({})),
    clearPushToken: jest.fn(() => Promise.resolve({})),
    updateLocation: jest.fn(() => Promise.resolve({})),
    uploadAvatar: jest.fn(() => Promise.resolve({ url: "" })),
  };
  const cache = new Map<string, any>();
  return new Proxy(impl, {
    get(target, prop: string | symbol) {
      if (prop === "__esModule") return true;
      if (typeof prop === "symbol") return undefined;
      if (prop in target) return target[prop];
      if (!cache.has(prop)) cache.set(prop, jest.fn(() => Promise.resolve({})));
      return cache.get(prop);
    },
  });
});

jest.mock("@/lib/supabase-auth", () => {
  const impl: Record<string, any> = {
    getCurrentUserId: jest.fn(() => Promise.resolve("u1")),
    clearStaleSession: jest.fn(() => Promise.resolve(false)),
    refreshSessionProactively: jest.fn(() => Promise.resolve({ signedOut: false })),
    onAuthStateChange: jest.fn(() => () => {}),
    isGoogleAuthEnabled: jest.fn(() => Promise.resolve(false)),
    wipeLocalSession: jest.fn(() => Promise.resolve()),
    signOut: jest.fn(() => Promise.resolve({ error: null })),
  };
  const cache = new Map<string, any>();
  return new Proxy(impl, {
    get(target, prop: string | symbol) {
      if (prop === "__esModule") return true;
      if (typeof prop === "symbol") return undefined;
      if (prop in target) return target[prop];
      if (!cache.has(prop)) cache.set(prop, jest.fn(() => Promise.resolve({ error: null })));
      return cache.get(prop);
    },
  });
});

// Capture the onEvent callback the provider registers — this is the real handleRealtimeEvent.
jest.mock("@/lib/realtime-chat", () => ({
  subscribeToChatRealtime: jest.fn(() => ({
    disconnect: jest.fn(),
    setActive: jest.fn(),
    sendTyping: jest.fn(),
  })),
}));

jest.mock("@/lib/media", () => ({
  resolvePublicMediaUrl: jest.fn(() => ""),
  resolvePrivateMediaUrl: jest.fn(() => ""),
  getOptimizedImageUrl: jest.fn((u: string) => u),
  mapServerChatMessage: jest.fn(async (m: any) => m),
}));
jest.mock("@/lib/analytics", () => ({
  trackApiFailure: jest.fn(),
  trackAppError: jest.fn(),
  trackButtonClick: jest.fn(),
  trackEvent: jest.fn(),
  trackFunnelStep: jest.fn(),
  trackMeasuredAsync: jest.fn(),
}));
jest.mock("@/lib/notification-prefs", () => ({
  DEFAULT_NOTIFICATION_PREFS: {},
  readNotificationPrefs: jest.fn(() => Promise.resolve({})),
  shouldDeliverSystemNotification: jest.fn(() => false),
  writeNotificationPrefs: jest.fn(() => Promise.resolve()),
}));
jest.mock("@/lib/catalog-cache", () => ({
  readCatalogCache: jest.fn(() => Promise.resolve([])),
  writeCatalogCache: jest.fn(() => Promise.resolve()),
}));
jest.mock("@/lib/location-permission", () => ({
  requestPreciseLocation: jest.fn(() => Promise.resolve(null)),
}));
jest.mock("@/lib/phone-verification", () => ({
  sendPhoneOtp: jest.fn(() => Promise.resolve({})),
  verifyPhoneOtpCode: jest.fn(() => Promise.resolve({})),
  sendWhatsAppOtp: jest.fn(() => Promise.resolve({})),
  verifyWhatsAppOtpCode: jest.fn(() => Promise.resolve({})),
}));
jest.mock("@/lib/chat-policy", () => ({
  assertChatMessageAllowed: jest.fn(() => ({ allowed: true })),
}));
jest.mock("@/lib/notification-routing", () => ({
  resolveNotificationRoute: jest.fn(() => null),
}));
jest.mock("expo-notifications", () => ({
  setNotificationHandler: jest.fn(),
  getExpoPushTokenAsync: jest.fn(() => Promise.resolve({ data: "token" })),
  getDevicePushTokenAsync: jest.fn(() => Promise.resolve({ data: "device-token" })),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  getPermissionsAsync: jest.fn(() => Promise.resolve({ status: "granted" })),
  requestPermissionsAsync: jest.fn(() => Promise.resolve({ status: "granted" })),
}));

import { AppProvider, useBooksState } from "@/context/AppContext";

const subscribeToChatRealtime = jest.requireMock("@/lib/realtime-chat").subscribeToChatRealtime as jest.Mock;
const getBooks = jest.requireMock("@/lib/supabase-data").getBooks as jest.Mock;

type BooksValue = ReturnType<typeof useBooksState>;

describe("AppProvider — focus-gated realtime catalog", () => {
  let latest: BooksValue | null = null;

  function Harness() {
    latest = useBooksState();
    return null;
  }

  beforeEach(() => {
    latest = null;
    subscribeToChatRealtime.mockClear();
    getBooks.mockClear();
  });

  async function mountLoggedInProvider() {
    render(
      <AppProvider>
        <Harness />
      </AppProvider>
    );
    // Wait until the provider is logged in and has registered its realtime handler.
    await waitFor(() => expect(subscribeToChatRealtime).toHaveBeenCalled());
    // Flush the initial catalog load so refreshBooksPromiseRef is released and we can count only
    // the calls the test itself provokes.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    getBooks.mockClear();
  }

  it("bumps the badge without refetching when inactive, then catches up on refocus", async () => {
    await mountLoggedInProvider();

    const onEvent = subscribeToChatRealtime.mock.calls[0][0].onEvent as (p: unknown) => Promise<void>;

    // No marketplace screen is focused (catalogActiveRef defaults to false).
    await act(async () => {
      await onEvent({ type: "new_book", book: { id: "b1" } });
    });

    // Badge bumped, catalog NOT refetched.
    expect(latest!.browseNewBooksCount).toBe(1);
    expect(getBooks).not.toHaveBeenCalled();

    // Regaining focus triggers exactly one catch-up refresh.
    await act(async () => {
      latest!.setCatalogActive(true);
      await Promise.resolve();
    });

    expect(getBooks).toHaveBeenCalledTimes(1);
  });
});
