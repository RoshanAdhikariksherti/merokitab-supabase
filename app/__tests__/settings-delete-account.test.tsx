import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { useSessionState } from "@/context/AppContext";
import { useMUI } from "@/components/MaterialUI";
import { deleteAccount } from "@/lib/supabase-data";
import { supabase } from "@/lib/supabase";
import SettingsScreen from "../settings";

jest.mock("@/context/AppContext", () => ({ useSessionState: jest.fn() }));
jest.mock("@/components/MaterialUI", () => ({ useMUI: jest.fn() }));
jest.mock("@/lib/supabase-data", () => ({ deleteAccount: jest.fn() }));
jest.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: jest.fn().mockResolvedValue({ data: { session: null } }),
    },
  },
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/lib/ads-util", () => ({ runRewardedAd: jest.fn() }));
jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(),
  ImpactFeedbackStyle: { Medium: "medium" },
}));
jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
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

describe("Settings — delete account", () => {
  const logout = jest.fn().mockResolvedValue(undefined);
  const showToast = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: null } });
    (useSessionState as jest.Mock).mockReturnValue({
      colors,
      theme: "light-green",
      setTheme: jest.fn(),
      profile: { name: "Test", email: "t@example.com", phone: "9800000000", location: "Kathmandu" },
      logout,
      notificationPrefs: { all: true, orders: true, chats: true },
      setNotificationPref: jest.fn(),
    });
    (useMUI as jest.Mock).mockReturnValue({
      showAlert: jest.fn(),
      showToast,
      showSuccess: jest.fn(),
      showWarning: jest.fn(),
      showLogoutConfirm: jest.fn(),
    });
  });

  it("exposes a Delete Account action in the account section", () => {
    const screen = render(<SettingsScreen />);
    expect(screen.getByText("Delete Account")).toBeTruthy();
  });

  it("refuses to delete without a password", async () => {
    const screen = render(<SettingsScreen />);
    fireEvent.press(screen.getByText("Delete Account"));
    fireEvent.press(screen.getByText("Delete"));

    await waitFor(() => expect(screen.getByText("Enter your password to continue.")).toBeTruthy());
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it("deletes the account and logs out after the password is confirmed", async () => {
    (deleteAccount as jest.Mock).mockResolvedValueOnce({ message: "Your data has been removed." });
    const screen = render(<SettingsScreen />);

    fireEvent.press(screen.getByText("Delete Account"));
    fireEvent.changeText(screen.getByPlaceholderText("Enter your password to confirm"), "secret123");
    fireEvent.press(screen.getByText("Delete"));

    await waitFor(() => expect(deleteAccount).toHaveBeenCalledWith("secret123"));
    await waitFor(() => expect(logout).toHaveBeenCalled());
    expect(showToast).toHaveBeenCalledWith(
      expect.stringContaining("deleted"),
      "success",
      expect.any(Number),
      "Account Deleted",
    );
  });

  it("surfaces the server reason and keeps the user signed in on failure", async () => {
    (deleteAccount as jest.Mock).mockRejectedValueOnce(new Error("Password is incorrect"));
    const screen = render(<SettingsScreen />);

    fireEvent.press(screen.getByText("Delete Account"));
    fireEvent.changeText(screen.getByPlaceholderText("Enter your password to confirm"), "wrong");
    fireEvent.press(screen.getByText("Delete"));

    await waitFor(() => expect(screen.getByText("Password is incorrect")).toBeTruthy());
    expect(logout).not.toHaveBeenCalled();
  });

  it("allows Google OAuth-only users to delete with typed DELETE confirmation", async () => {
    (supabase.auth.getSession as jest.Mock).mockResolvedValueOnce({
      data: {
        session: {
          user: {
            id: "oauth-user-1",
            email: "google@example.com",
            app_metadata: { provider: "google", providers: ["google"] },
            identities: [{ provider: "google" }],
          },
        },
      },
    });
    (deleteAccount as jest.Mock).mockResolvedValueOnce({ message: "Your data has been removed." });
    const screen = render(<SettingsScreen />);

    fireEvent.press(screen.getByText("Delete Account"));
    const input = await screen.findByPlaceholderText("Type DELETE to confirm");
    fireEvent.changeText(input, "delete");
    fireEvent.press(screen.getByText("Delete"));

    await waitFor(() => expect(deleteAccount).toHaveBeenCalledWith({ confirmation: "DELETE" }));
    await waitFor(() => expect(logout).toHaveBeenCalled());
  });
});
