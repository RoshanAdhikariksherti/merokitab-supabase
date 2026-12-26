import React from "react";
import { render, waitFor } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getRecommendations } from "@/lib/supabase-data";
import {
  useBooksState,
  useCartState,
  useNotificationsState,
  useSessionState,
} from "@/context/AppContext";
import HomeScreen from "../(tabs)/index";

jest.mock("@/context/AppContext", () => ({
  useBooksState: jest.fn(),
  useCartState: jest.fn(),
  useNotificationsState: jest.fn(),
  useSessionState: jest.fn(),
  mapServerBook: (raw: Record<string, unknown>) => ({
    id: String(raw.id || ""),
    title: String(raw.title || ""),
    author: String(raw.author || ""),
    price: Number(raw.price ?? 0),
    originalPrice: Number(raw.original_price ?? raw.originalPrice ?? 0),
    condition: String(raw.condition || "Good"),
    category: String(raw.category || "Fiction"),
    isSold: Boolean(raw.is_sold ?? raw.isSold),
    isSoftcopy: Boolean(raw.is_softcopy ?? raw.isSoftcopy),
    imageUri: String(raw.image_url ?? raw.imageUri ?? ""),
    createdAt: String(raw.created_at ?? raw.createdAt ?? new Date().toISOString()),
    sellerPhone: String(raw.seller_id ?? raw.sellerPhone ?? ""),
    sellerName: String(raw.seller_name ?? raw.sellerName ?? ""),
    sellerLocation: String(raw.seller_location ?? raw.sellerLocation ?? ""),
  }),
}));

jest.mock("@/components/BookCard", () => ({
  BookCard: () => null,
}));

jest.mock("@/components/AdBanner", () => ({
  AdBanner: () => null,
}));

jest.mock("expo-router", () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
  },
  // The screen refreshes its profile-completion nudge on focus.
  useFocusEffect: (callback: () => void) => {
    const React = require("react");
    React.useEffect(() => callback(), [callback]);
  },
  useLocalSearchParams: () => ({}),
}));

jest.mock("@/lib/supabase-data", () => ({
  getRecommendations: jest.fn().mockResolvedValue({ books: [] }),
}));

jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const colors = {
  primary: "#10B981",
  background: "#031A14",
  surface: "#052A21",
  card: "#06352A",
  border: "rgba(255,255,255,0.2)",
  cardShadow: "#000",
  textPrimary: "#FFFFFF",
  textSecondary: "rgba(255,255,255,0.7)",
  textTertiary: "rgba(255,255,255,0.5)",
  error: "#EF4444",
};

describe("Home/Index screen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);

    (useBooksState as jest.Mock).mockReturnValue({
      books: [
        {
          id: "b1",
          title: "Atomic Habits",
          author: "James Clear",
          price: 900,
          condition: "Good",
          category: "Self-Help",
          isSold: false,
          isSoftcopy: false,
          createdAt: new Date().toISOString(),
          sellerPhone: "99999",
          sellerName: "Seller One",
          sellerLocation: "Kathmandu",
        },
      ],
      booksLoading: false,
      refreshBooks: jest.fn().mockResolvedValue([]),
      setCatalogActive: jest.fn(),
    });

    (useCartState as jest.Mock).mockReturnValue({ cartCount: 2 });
    (useNotificationsState as jest.Mock).mockReturnValue({ unreadNotifCount: 3 });
    (useSessionState as jest.Mock).mockReturnValue({
      profile: { id: "me", userId: "me", phone: "9800", name: "Reader", location: "Kathmandu" },
      isLoggedIn: true,
      refreshProfile: jest.fn().mockResolvedValue(undefined),
      colors,
    });
  });

  it("renders shell, badges, and triggers recommendations fetch", async () => {
    const { getByText, getByPlaceholderText } = render(<HomeScreen />);

    await waitFor(() => {
      expect(getRecommendations).toHaveBeenCalled();
    });

    expect(getByText("Browse by Category")).toBeTruthy();
    expect(getByText("Softcopy Category")).toBeTruthy();
    expect(getByPlaceholderText("Search books, authors...")).toBeTruthy();
    expect(getByText("2")).toBeTruthy();
    expect(getByText("3")).toBeTruthy();
  });

  it("shows empty retry state when backend returns no books", async () => {
    const mockRefreshBooks = jest.fn().mockResolvedValue([]);
    (useBooksState as jest.Mock).mockReturnValue({
      books: [],
      booksLoading: false,
      refreshBooks: mockRefreshBooks,
      setCatalogActive: jest.fn(),
    });

    const { getByText } = render(<HomeScreen />);

    await waitFor(() => {
      expect(getByText("Retry")).toBeTruthy();
    });
  });
});
