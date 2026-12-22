import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { FlatList } from "react-native";
import { useBooksState, useSessionState } from "@/context/AppContext";
import { useLocalSearchParams } from "expo-router";
import BrowseScreen from "../(tabs)/browse";

jest.mock("@/context/AppContext", () => ({
  useBooksState: jest.fn(),
  useSessionState: jest.fn(),
}));

jest.mock("@/components/BookCard", () => ({ BookCard: () => null }));
// The floating chat is its own subsystem with its own tests; Browse only mounts it.
jest.mock("@/components/QuickChat", () => ({ QuickChat: () => null }));
jest.mock("@/components/AdBanner", () => ({ AdBanner: () => null }));

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: jest.fn(),
  useFocusEffect: (callback: () => void) => {
    const React = require("react");
    React.useEffect(() => callback(), [callback]);
  },
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const colors = {
  primary: "#10B981",
  accent: "#F59E0B",
  background: "#041D17",
  card: "#06352A",
  surface: "#052A21",
  border: "rgba(255,255,255,0.2)",
  tag: "#0A2F25",
  textPrimary: "#FFFFFF",
  textSecondary: "rgba(255,255,255,0.7)",
  textTertiary: "rgba(255,255,255,0.5)",
};

function books(n: number) {
  return Array.from({ length: n }, (_, index) => ({
    id: "book-" + index,
    title: "Book " + index,
    author: "Author",
    category: "Technology",
    categories: ["Technology"],
    condition: "Good",
    price: 100 + index,
    isSoftcopy: false,
    isSold: false,
    sellerPhone: "seller-" + index,
    createdAt: "2026-03-10T00:00:00.000Z",
  }));
}

describe("BrowseScreen catalog pagination", () => {
  const loadMoreBooks = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    loadMoreBooks.mockResolvedValue(undefined);
    (useLocalSearchParams as jest.Mock).mockReturnValue({});
    (useSessionState as jest.Mock).mockReturnValue({
      colors,
      profile: { id: "u1", userId: "u1", phone: "9800" },
    });
  });

  it("asks the provider for the next page when the list end is reached", () => {
    (useBooksState as jest.Mock).mockReturnValue({
      books: books(4),
      markBrowseSeen: jest.fn(),
      loadMoreBooks,
      booksHasMore: true,
      booksLoadingMore: false,
    });

    const screen = render(<BrowseScreen />);
    const list = screen.UNSAFE_getByType(FlatList);
    fireEvent(list, "endReached");
    expect(loadMoreBooks).toHaveBeenCalledTimes(1);
  });

  it("stops requesting pages when the provider reports the catalog is exhausted", () => {
    (useBooksState as jest.Mock).mockReturnValue({
      books: books(4),
      markBrowseSeen: jest.fn(),
      loadMoreBooks,
      booksHasMore: false,
      booksLoadingMore: false,
    });

    const screen = render(<BrowseScreen />);
    fireEvent(screen.UNSAFE_getByType(FlatList), "endReached");
    expect(loadMoreBooks).not.toHaveBeenCalled();
  });

  it("does not stack page requests while one is already in flight", () => {
    (useBooksState as jest.Mock).mockReturnValue({
      books: books(4),
      markBrowseSeen: jest.fn(),
      loadMoreBooks,
      booksHasMore: true,
      booksLoadingMore: true,
    });

    const screen = render(<BrowseScreen />);
    fireEvent(screen.UNSAFE_getByType(FlatList), "endReached");
    expect(loadMoreBooks).not.toHaveBeenCalled();
  });

  it("still renders the locally filtered catalog when pagination fields are absent", () => {
    (useBooksState as jest.Mock).mockReturnValue({
      books: books(3),
      markBrowseSeen: jest.fn(),
    });

    const screen = render(<BrowseScreen />);
    expect(screen.getByText("3 items")).toBeTruthy();
    fireEvent(screen.UNSAFE_getByType(FlatList), "endReached");
    expect(loadMoreBooks).not.toHaveBeenCalled();
  });
});