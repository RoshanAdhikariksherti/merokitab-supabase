import React from "react";
import { act, render } from "@testing-library/react-native";
import { useChatsState, useSessionState, useChatTyping } from "@/context/AppContext";
import { useMUI } from "@/components/MaterialUI";
import { useLocalSearchParams } from "expo-router";
import ChatDetailScreen from "../chat/[id]";

jest.mock("@/context/AppContext", () => ({
  useChatsState: jest.fn(),
  useSessionState: jest.fn(),
  useChatTyping: jest.fn(),
}));

jest.mock("@/components/MaterialUI", () => ({
  useMUI: jest.fn(),
}));

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: jest.fn(),
}));

jest.mock("expo-blur", () => ({
  BlurView: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn() }));

jest.mock("@/lib/media-optimizer", () => ({ optimizeImageForUpload: jest.fn() }));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const colors = {
  primary: "#10B981",
  primaryLight: "#34D399",
  primaryDark: "#059669",
  background: "#041D17",
  surface: "#052A21",
  border: "rgba(255,255,255,0.2)",
  cardShadow: "#000000",
  chatBubble: "#0A5B44",
  chatBubbleOther: "#06352A",
  textPrimary: "#FFFFFF",
  textSecondary: "rgba(255,255,255,0.7)",
  success: "#22C55E",
  gradientLight: "rgba(16,185,129,0.15)",
};

function mockChatState() {
  (useChatsState as jest.Mock).mockReturnValue({
    chats: [
      {
        id: "chat-1",
        otherUserName: "Seller One",
        otherUserAvatar: "https://img.test/a.jpg",
        otherUserOnline: true,
        messages: [
          { id: "m1", senderId: "other", text: "First message", timestamp: "2026-03-10T10:00:00.000Z" },
          { id: "m2", senderId: "me", text: "Second message", timestamp: "2026-03-10T10:01:00.000Z" },
        ],
      },
    ],
    sendMessage: jest.fn(),
    sendImageMessage: jest.fn(),
    editMessage: jest.fn(),
    deleteMessage: jest.fn(),
    reactToMessage: jest.fn(),
    forwardMessage: jest.fn(),
    markChatAsRead: jest.fn().mockResolvedValue({ hasMore: false, loadedCount: 2 }),
    setChatTyping: jest.fn(),
  });
}

describe("ChatDetailScreen typing performance contract", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: "chat-1" });
    (useSessionState as jest.Mock).mockReturnValue({ colors, theme: "light-green", profile: { id: "u1" } });
    (useMUI as jest.Mock).mockReturnValue({
      showToast: jest.fn(),
      showAlert: jest.fn(),
      showSuccess: jest.fn(),
      showWarning: jest.fn(),
    });
    mockChatState();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("does not re-format or re-render message rows while the typing indicator animates", () => {
    (useChatTyping as jest.Mock).mockReturnValue("Seller One");
    const clock = jest.spyOn(Date.prototype, "toLocaleTimeString");

    const screen = render(<ChatDetailScreen />);
    expect(clock).toHaveBeenCalled();
    const callsAfterMount = clock.mock.calls.length;

    // Five 350 ms ticks of the "typing..." animation used to re-render the whole screen,
    // re-running timestamp formatting for every visible message.
    act(() => {
      jest.advanceTimersByTime(350 * 5);
    });

    expect(clock.mock.calls.length).toBe(callsAfterMount);
    expect(screen.getByText("First message")).toBeTruthy();
    clock.mockRestore();
  });

  it("keeps the animated dots running without a screen-level state update", () => {
    (useChatTyping as jest.Mock).mockReturnValue("Seller One");
    const screen = render(<ChatDetailScreen />);

    const before = screen.queryAllByText(/^typing\.+$/).map((node) => node.props.children).join("|");
    act(() => {
      jest.advanceTimersByTime(350);
    });
    const after = screen.queryAllByText(/^typing\.+$/).map((node) => node.props.children).join("|");

    // The label still animates, it just does so inside its own component.
    expect(before.length).toBeGreaterThan(0);
    expect(after).not.toBe(before);
  });

  it("renders no typing indicator when the peer is not typing", () => {
    (useChatTyping as jest.Mock).mockReturnValue("");
    const screen = render(<ChatDetailScreen />);
    expect(screen.queryAllByText(/^typing\.+$/)).toHaveLength(0);
    expect(screen.getByText("Online")).toBeTruthy();
  });
});
