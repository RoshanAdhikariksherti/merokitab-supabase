import React from "react";
import { render, waitFor, fireEvent } from "@testing-library/react-native";
import { useBooksState, useCartState, useChatsState, useSessionState } from "@/context/AppContext";
import { useMUI } from "@/components/MaterialUI";
import { useLocalSearchParams, router } from "expo-router";
import { getSimilarBooks } from "@/lib/supabase-data";
import BookDetailScreen from "../book/[id]";

jest.mock("@/context/AppContext", () => ({
  useBooksState: jest.fn(),
  useCartState: jest.fn(),
  useChatsState: jest.fn(),
  useSessionState: jest.fn(),
}));

jest.mock("@/components/MaterialUI", () => ({
  useMUI: jest.fn(),
}));

jest.mock("expo-router", () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
  },
  useLocalSearchParams: jest.fn(),
}));

jest.mock("@/lib/supabase-data", () => ({
  getSimilarBooks: jest.fn().mockResolvedValue({ books: [] }),
  getSoftcopyDownloadUrl: jest.fn(),
}));

jest.mock("@/components/BookCard", () => ({
  BookCard: () => null,
}));

jest.mock("@/lib/ads-util", () => ({
  runRewardedAd: jest.fn().mockResolvedValue(false),
}));

jest.mock("@/lib/media-optimizer", () => ({
  optimizeImageForUpload: jest.fn(),
  optimizePdfForUpload: jest.fn(),
}));

jest.mock("expo-haptics", () => ({
  notificationAsync: jest.fn(),
  NotificationFeedbackType: { Success: "success" },
}));

jest.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: jest.fn().mockResolvedValue({ status: "granted" }),
  launchImageLibraryAsync: jest.fn().mockResolvedValue({ canceled: true }),
}));

jest.mock("expo-document-picker", () => ({
  getDocumentAsync: jest.fn().mockResolvedValue({ canceled: true }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const colors = {
  primary: "#10B981",
  background: "#041D17",
  surface: "#052A21",
  card: "#06352A",
  border: "rgba(255,255,255,0.2)",
  cardShadow: "#000",
  inputBg: "#052A21",
  chatBubble: "#0A5B44",
  chatBubbleOther: "#06352A",
  gradientLight: "rgba(16,185,129,0.15)",
  textPrimary: "#FFFFFF",
  textSecondary: "rgba(255,255,255,0.7)",
  textTertiary: "rgba(255,255,255,0.5)",
  error: "#EF4444",
  warning: "#F59E0B",
  success: "#22C55E",
  tag: "rgba(255,255,255,0.1)",
};

describe("Book detail screen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: "book-1" });

    (useCartState as jest.Mock).mockReturnValue({
      cart: [],
      addToCart: jest.fn(),
    });

    (useChatsState as jest.Mock).mockReturnValue({
      chats: [],
      startChat: jest.fn().mockResolvedValue({ id: "chat-1" }),
      sendMessage: jest.fn(),
    });

    (useSessionState as jest.Mock).mockReturnValue({
      colors,
      profile: { id: "u1", userId: "u1", phone: "9800" },
    });

    (useMUI as jest.Mock).mockReturnValue({
      showWarning: jest.fn(),
      showSuccess: jest.fn(),
      showToast: jest.fn(),
    });
  });

  it("shows not-found fallback when listing id does not exist", () => {
    (useBooksState as jest.Mock).mockReturnValue({
      books: [],
      updateBook: jest.fn(),
      toggleFavorite: jest.fn(),
      isFavorite: jest.fn().mockReturnValue(false),
    });

    const { getByText } = render(<BookDetailScreen />);
    expect(getByText("Book not found")).toBeTruthy();
    expect(getByText("Go Back")).toBeTruthy();
  });

  it("renders core listing details and buy actions for available books", async () => {
    (useBooksState as jest.Mock).mockReturnValue({
      books: [
        {
          id: "book-1",
          title: "Atomic Habits",
          author: "James Clear",
          sellerName: "Seller One",
          sellerPhone: "9801",
          sellerLocation: "Kathmandu",
          sellerAvatar: "",
          description: "Practical habits guide.",
          condition: "Good",
          category: "Self-Help",
          isSold: false,
          isSoftcopy: false,
          negotiable: false,
          price: 900,
          originalPrice: 1200,
          pickupLocation: "Baneshwor",
          imageUri: "",
          pdfUri: "",
        },
      ],
      updateBook: jest.fn(),
      toggleFavorite: jest.fn(),
      isFavorite: jest.fn().mockReturnValue(false),
    });

    const { getByText } = render(<BookDetailScreen />);

    await waitFor(() => {
      expect(getSimilarBooks).toHaveBeenCalledWith("book-1", 8);
    });

    expect(getByText("Atomic Habits")).toBeTruthy();
    expect(getByText("by Seller One")).toBeTruthy();
    expect(getByText("Description")).toBeTruthy();
    expect(getByText("Seller Info")).toBeTruthy();
    expect(getByText("Add to Cart")).toBeTruthy();
    expect(getByText("Buy Now")).toBeTruthy();
  });

  it("routes a logged-out user to /login when tapping 'View Seller Profile'", () => {
    (useSessionState as jest.Mock).mockReturnValue({
      colors,
      profile: { id: "u1", userId: "u1", phone: "9800" },
      isLoggedIn: false,
    });
    (useBooksState as jest.Mock).mockReturnValue({
      books: [
        {
          id: "book-1",
          title: "Atomic Habits",
          author: "James Clear",
          sellerName: "Seller One",
          // Logged-out payloads withhold the seller id, so sellerPhone resolves empty.
          sellerPhone: "",
          sellerLocation: "Sign in to view pickup location",
          sellerAvatar: "",
          description: "Practical habits guide.",
          condition: "Good",
          category: "Self-Help",
          isSold: false,
          isSoftcopy: false,
          negotiable: false,
          price: 900,
          originalPrice: 1200,
          pickupLocation: "",
          imageUri: "",
          pdfUri: "",
        },
      ],
      updateBook: jest.fn(),
      toggleFavorite: jest.fn(),
      isFavorite: jest.fn().mockReturnValue(false),
    });

    const { getByTestId } = render(<BookDetailScreen />);
    fireEvent.press(getByTestId("view-seller-profile-btn"));

    expect(router.push).toHaveBeenCalledWith("/login");
  });

  it("shows an unavailable toast for a logged-in user when the seller id is empty", () => {
    const showToast = jest.fn();
    (useMUI as jest.Mock).mockReturnValue({ showWarning: jest.fn(), showSuccess: jest.fn(), showToast });
    (useSessionState as jest.Mock).mockReturnValue({
      colors,
      profile: { id: "u1", userId: "u1", phone: "9800" },
      isLoggedIn: true,
    });
    (useBooksState as jest.Mock).mockReturnValue({
      books: [
        {
          id: "book-1",
          title: "Atomic Habits",
          author: "James Clear",
          sellerName: "Seller One",
          sellerPhone: "",
          sellerLocation: "Kathmandu",
          sellerAvatar: "",
          description: "Practical habits guide.",
          condition: "Good",
          category: "Self-Help",
          isSold: false,
          isSoftcopy: false,
          negotiable: false,
          price: 900,
          originalPrice: 1200,
          pickupLocation: "Baneshwor",
          imageUri: "",
          pdfUri: "",
        },
      ],
      updateBook: jest.fn(),
      toggleFavorite: jest.fn(),
      isFavorite: jest.fn().mockReturnValue(false),
    });

    const { getByTestId } = render(<BookDetailScreen />);
    fireEvent.press(getByTestId("view-seller-profile-btn"));

    expect(showToast).toHaveBeenCalledWith("Seller profile is unavailable for this listing.", "warning");
    expect(router.push).not.toHaveBeenCalled();
  });

  it("routes to the seller profile for a logged-in user with a valid seller id", () => {
    const showToast = jest.fn();
    (useMUI as jest.Mock).mockReturnValue({ showWarning: jest.fn(), showSuccess: jest.fn(), showToast });
    (useSessionState as jest.Mock).mockReturnValue({
      colors,
      profile: { id: "u1", userId: "u1", phone: "9800" },
      isLoggedIn: true,
    });
    (useBooksState as jest.Mock).mockReturnValue({
      books: [
        {
          id: "book-1",
          title: "Atomic Habits",
          author: "James Clear",
          sellerName: "Seller One",
          sellerPhone: "seller-xyz",
          sellerLocation: "Kathmandu",
          sellerAvatar: "",
          description: "Practical habits guide.",
          condition: "Good",
          category: "Self-Help",
          isSold: false,
          isSoftcopy: false,
          negotiable: false,
          price: 900,
          originalPrice: 1200,
          pickupLocation: "Baneshwor",
          imageUri: "",
          pdfUri: "",
        },
      ],
      updateBook: jest.fn(),
      toggleFavorite: jest.fn(),
      isFavorite: jest.fn().mockReturnValue(false),
    });

    const { getByTestId } = render(<BookDetailScreen />);
    fireEvent.press(getByTestId("view-seller-profile-btn"));

    expect(router.push).toHaveBeenCalledWith({ pathname: "/seller/[id]", params: { id: "seller-xyz" } });
    expect(showToast).not.toHaveBeenCalled();
  });
});
