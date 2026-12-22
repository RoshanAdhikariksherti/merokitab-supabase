import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { useBooksState, useChatsState, useSessionState } from "@/context/AppContext";
import { useMUI } from "@/components/MaterialUI";
import { useLocalSearchParams } from "expo-router";
import { getSellerReviews, submitSellerReview } from "@/lib/supabase-data";
import SellerProfileScreen from "../seller/[id]";

jest.mock("@/context/AppContext", () => ({
  useBooksState: jest.fn(),
  useChatsState: jest.fn(),
  useSessionState: jest.fn(),
}));

jest.mock("@/components/MaterialUI", () => ({ useMUI: jest.fn() }));
jest.mock("@/components/BookCard", () => ({ BookCard: () => null }));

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

jest.mock("@/lib/supabase-data", () => ({
  getSellerReviews: jest.fn(),
  submitSellerReview: jest.fn(),
  submitReport: jest.fn(),
}));

const colors = {
  primary: "#10B981",
  background: "#041D17",
  card: "#06352A",
  surface: "#052A21",
  textPrimary: "#FFFFFF",
  textSecondary: "rgba(255,255,255,0.7)",
  textTertiary: "rgba(255,255,255,0.5)",
  border: "rgba(255,255,255,0.2)",
  inputBg: "#052A21",
  gradient1: "#10B981",
  gradient2: "#059669",
  error: "#EF4444",
};

describe("seller feedback rating", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: "seller-1" });
    (getSellerReviews as jest.Mock).mockResolvedValue({ reviews: [] });
    (submitSellerReview as jest.Mock).mockResolvedValue({ message: "ok" });
    (useSessionState as jest.Mock).mockReturnValue({
      colors,
      profile: { id: "me-1", userId: "me-1", phone: "9800" },
    });
    (useChatsState as jest.Mock).mockReturnValue({ startChat: jest.fn() });
    (useBooksState as jest.Mock).mockReturnValue({
      books: [
        {
          id: "book-1",
          title: "Clean Code",
          sellerName: "Seller One",
          sellerPhone: "seller-1",
          sellerLocation: "Kathmandu",
          price: 500,
          isSold: false,
          category: "Technology",
          condition: "Good",
          description: "",
          createdAt: "2026-03-10T00:00:00.000Z",
        },
      ],
    });
    (useMUI as jest.Mock).mockReturnValue({
      showToast: jest.fn(),
      showAlert: jest.fn(),
    });
  });

  it("submits the rating the user actually selected", async () => {
    const screen = render(<SellerProfileScreen />);

    fireEvent.press(screen.getByText("Give Feedback"));
    fireEvent.press(screen.getByLabelText("Rate 3 out of 5"));
    fireEvent.press(screen.getByText("Submit"));

    await waitFor(() =>
      expect(submitSellerReview).toHaveBeenCalledWith(
        expect.objectContaining({ userId: "seller-1", rating: 3 }),
      ),
    );
  });

  it("defaults to 5 stars and shows the selected value in the star row", async () => {
    const screen = render(<SellerProfileScreen />);

    fireEvent.press(screen.getByText("Give Feedback"));
    // All five stars are filled by default.
    expect(screen.getByLabelText("Rate 5 out of 5").props.accessibilityState.selected).toBe(true);
    fireEvent.press(screen.getByLabelText("Rate 4 out of 5"));
    expect(screen.getByLabelText("Rate 4 out of 5").props.accessibilityState.selected).toBe(true);
    expect(screen.getByLabelText("Rate 5 out of 5").props.accessibilityState.selected).toBe(false);
  });

  it("no longer claims that only 5-star feedback is accepted", () => {
    const screen = render(<SellerProfileScreen />);
    fireEvent.press(screen.getByText("Give Feedback"));
    expect(screen.queryByText("Only 5-star feedback is accepted.")).toBeNull();
    expect(screen.getByText("Tap a star to rate this seller.")).toBeTruthy();
  });
});
