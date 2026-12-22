import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { Switch } from "react-native";
import { useSessionState } from "@/context/AppContext";
import { useMUI } from "@/components/MaterialUI";
import SettingsScreen from "../settings";

jest.mock("@/context/AppContext", () => ({ useSessionState: jest.fn() }));
jest.mock("@/components/MaterialUI", () => ({ useMUI: jest.fn() }));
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

describe("Settings notification switches", () => {
  const setNotificationPref = jest.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    jest.clearAllMocks();
    (useSessionState as jest.Mock).mockReturnValue({
      colors,
      theme: "light-green",
      setTheme: jest.fn(),
      profile: { name: "Test", email: "t@example.com", phone: "9800000000", location: "Kathmandu" },
      logout: jest.fn(),
      notificationPrefs: { all: true, orders: false, chats: true },
      setNotificationPref,
    });
    (useMUI as jest.Mock).mockReturnValue({
      showAlert: jest.fn(),
      showToast: jest.fn(),
      showSuccess: jest.fn(),
      showWarning: jest.fn(),
      showLogoutConfirm: jest.fn(),
    });
  });

  it("renders the persisted values instead of defaults", () => {
    const screen = render(<SettingsScreen />);
    const switches = screen.UNSAFE_getAllByType(Switch);
    expect(switches.length).toBeGreaterThanOrEqual(3);
    expect(switches[0].props.value).toBe(true);
    expect(switches[1].props.value).toBe(false);
    expect(switches[2].props.value).toBe(true);
  });

  it("writes the master switch to persisted preferences", () => {
    const screen = render(<SettingsScreen />);
    const switches = screen.UNSAFE_getAllByType(Switch);
    fireEvent(switches[0], "valueChange", false);
    expect(setNotificationPref).toHaveBeenCalledWith({ all: false });
  });

  it("writes each category switch separately", () => {
    const screen = render(<SettingsScreen />);
    const switches = screen.UNSAFE_getAllByType(Switch);
    fireEvent(switches[1], "valueChange", true);
    fireEvent(switches[2], "valueChange", false);
    expect(setNotificationPref).toHaveBeenNthCalledWith(1, { orders: true });
    expect(setNotificationPref).toHaveBeenNthCalledWith(2, { chats: false });
  });
});
