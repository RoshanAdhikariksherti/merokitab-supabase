import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { useBooksState, useSessionState } from "@/context/AppContext";
import { useMUI } from "@/components/MaterialUI";
import SellScreen from "../(tabs)/sell";

jest.mock("@/context/AppContext", () => ({
  useBooksState: jest.fn(),
  useSessionState: jest.fn(),
}));
jest.mock("@/components/MaterialUI", () => ({ useMUI: jest.fn() }));
jest.mock("@/lib/location-permission", () => ({
  requestPreciseLocation: jest.fn().mockResolvedValue({ granted: false }),
}));
jest.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));
jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(),
  notificationAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: "light" },
  NotificationFeedbackType: { Success: "success" },
}));
jest.mock("expo-location", () => ({ reverseGeocodeAsync: jest.fn() }));
jest.mock("@/lib/media-optimizer", () => ({
  optimizeImageForUpload: jest.fn(),
  optimizePdfForUpload: jest.fn(),
}));
jest.mock("@/lib/supabase-data", () => ({
  detectBookImage: jest.fn(),
  updateLocation: jest.fn(),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const colors = {
  primary: "#10B981", background: "#041D17", surface: "#052A21", card: "#06352A",
  border: "rgba(255,255,255,0.2)", inputBg: "#052A21", textPrimary: "#FFFFFF",
  textSecondary: "rgba(255,255,255,0.7)", textTertiary: "rgba(255,255,255,0.5)",
  error: "#EF4444", gradient1: "#10B981", gradient2: "#059669",
};

const description = "This book is in very good condition with clean pages and a strong binding it covers the full syllabus and includes practice questions that helped me prepare for my exams";

function renderSell(overrides: { phone?: string; loggedIn?: boolean } = {}) {
  const mocks = {
    showAlert: jest.fn(),
    showWarning: jest.fn(),
    showToast: jest.fn(),
    showSuccess: jest.fn(),
  };
  (useSessionState as jest.Mock).mockReturnValue({
    profile: { name: "User", phone: overrides.phone ?? "9800000000", location: "Kathmandu" },
    colors,
    isLoggedIn: overrides.loggedIn ?? true,
  });
  (useMUI as jest.Mock).mockReturnValue(mocks);
  const screen = render(<SellScreen />);
  return { screen, ...mocks };
}

function fillValidForm(screen: ReturnType<typeof render>) {
  fireEvent.changeText(screen.getByPlaceholderText("e.g. Muna Madan"), "Clean Code");
  fireEvent.changeText(screen.getByPlaceholderText("200"), "500");
  fireEvent.changeText(
    screen.getByPlaceholderText("Describe the book condition, edition, highlights, and selling reason."),
    description,
  );
  fireEvent.press(screen.getByText("Select one or more categories"));
  fireEvent.press(screen.getByText("Technology"));
  fireEvent.press(screen.getByText("Good"));
  // A profile location is already known, so the secondary pickup address is optional here.
}

describe("Sell tab — Add to Listing", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useBooksState as jest.Mock).mockReturnValue({ addBook: jest.fn() });
  });

  it("explains the first missing field instead of ignoring the tap", async () => {
    const { screen, showWarning } = renderSell();
    await waitFor(() => expect(screen.getByText("Add to Listing")).toBeTruthy());

    fireEvent.press(screen.getByText("Add to Listing"));

    expect(showWarning).toHaveBeenCalledWith("Listing not ready", "Add the book title.");
  });

  it("names the description word count when that is what blocks the listing", async () => {
    const { screen, showWarning } = renderSell();
    await waitFor(() => expect(screen.getByText("Add to Listing")).toBeTruthy());

    fireEvent.changeText(screen.getByPlaceholderText("e.g. Muna Madan"), "Clean Code");
    fireEvent.changeText(screen.getByPlaceholderText("200"), "500");
    fireEvent.changeText(
      screen.getByPlaceholderText("Describe the book condition, edition, highlights, and selling reason."),
      "too short",
    );
    fireEvent.press(screen.getByText("Select one or more categories"));
    fireEvent.press(screen.getByText("Technology"));
    fireEvent.press(screen.getByText("Add to Listing"));

    expect(showWarning).toHaveBeenCalledWith(
      "Listing not ready",
      expect.stringContaining("at least 20 words"),
    );
  });

  it("prompts for sign-in when the visitor is not authenticated", async () => {
    const { screen, showWarning } = renderSell({ loggedIn: false });
    await waitFor(() => expect(screen.getByText("Add to Listing")).toBeTruthy());

    fireEvent.press(screen.getByText("Add to Listing"));
    expect(showWarning).toHaveBeenCalledWith("Listing not ready", "Sign in to list a book for sale.");
  });

  it("asks for confirmation once the form is complete", async () => {
    const { screen, showAlert, showWarning } = renderSell();
    await waitFor(() => expect(screen.getByText("Add to Listing")).toBeTruthy());
    fillValidForm(screen);

    fireEvent.press(screen.getByText("Add to Listing"));

    expect(showWarning).not.toHaveBeenCalled();
    expect(showAlert).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Before Uploading", confirmText: "Continue" }),
    );
  });
});

describe("Sell tab — Cancel", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useBooksState as jest.Mock).mockReturnValue({ addBook: jest.fn() });
  });

  it("clears every field and confirms the reset", async () => {
    const { screen, showToast } = renderSell();
    await waitFor(() => expect(screen.getByText("Add to Listing")).toBeTruthy());
    fillValidForm(screen);
    expect(screen.getByDisplayValue("Clean Code")).toBeTruthy();

    fireEvent.press(screen.getByText("Cancel").parent?.parent as any);

    await waitFor(() => expect(screen.queryByDisplayValue("Clean Code")).toBeNull());
    expect(screen.queryByDisplayValue(description)).toBeNull();
    expect(showToast).toHaveBeenCalledWith("Draft cleared", "success", 1800);
  });

  it("tells the user the form was already empty rather than doing nothing", async () => {
    const { screen, showToast } = renderSell();
    await waitFor(() => expect(screen.getByText("Add to Listing")).toBeTruthy());

    fireEvent.press(screen.getByText("Cancel").parent?.parent as any);
    expect(showToast).toHaveBeenCalledWith("Form is already empty", "info", 1800);
  });
});