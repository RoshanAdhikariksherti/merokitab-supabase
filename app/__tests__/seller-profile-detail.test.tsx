import React from "react";
import { render, waitFor } from "@testing-library/react-native";
import SellerProfileScreen from "../seller/[id]";
import { useBooksState, useChatsState, useSessionState } from "@/context/AppContext";
import { useMUI } from "@/components/MaterialUI";
import { useLocalSearchParams } from "expo-router";
import { getSellerReviews } from "@/lib/supabase-data";

jest.mock("@/context/AppContext", () => ({
  useBooksState: jest.fn(),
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
  useFocusEffect: (callback: () => void) => {
    const React = require("react");
    React.useEffect(() => callback(), [callback]);
  },
}));

jest.mock("@/lib/supabase-data", () => ({
  getSellerReviews: jest.fn().mockResolvedValue({ reviews: [] }),
  submitReport: jest.fn(),
  submitSellerReview: jest.fn(),
}));

jest.mock("@/components/BookCard", () => ({
  BookCard: () => null,
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const colors = {
  primary: "#10B981",
  background: "#041D17",
  border: "rgba(255,255,255,0.2)",
  textPrimary: "#FFFFFF",
  textSecondary: "rgba(255,255,255,0.7)",
  textTertiary: "rgba(255,255,255,0.5)",
  error: "#EF4444",
  card: "#06352A",
  gradient1: "#10B981",
  gradient2: "#059669",
};

describe("Seller profile detail screen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: "missing-seller" });
    (useBooksState as jest.Mock).mockReturnValue({ books: [] });
    (useChatsState as jest.Mock).mockReturnValue({ startChat: jest.fn() });
    (useSessionState as jest.Mock).mockReturnValue({
      colors,
      profile: { id: "u1", userId: "u1", phone: "9800" },
    });
    (useMUI as jest.Mock).mockReturnValue({ showToast: jest.fn(), showAlert: jest.fn() });
  });

  it("shows seller-not-found fallback and triggers review fetch", async () => {
    const { getByText } = render(<SellerProfileScreen />);

    await waitFor(() => {
      expect(getSellerReviews).toHaveBeenCalled();
    });

    expect(getByText("Seller not found")).toBeTruthy();
    expect(getByText("Go Back")).toBeTruthy();
  });
});
