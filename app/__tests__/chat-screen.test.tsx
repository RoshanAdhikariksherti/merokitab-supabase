import React from "react";
import { render } from "@testing-library/react-native";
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
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
  },
  useLocalSearchParams: jest.fn(),
}));

jest.mock("expo-blur", () => ({
  BlurView: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

jest.mock("expo-clipboard", () => ({
  setStringAsync: jest.fn(),
}));

jest.mock("@/lib/media-optimizer", () => ({
  optimizeImageForUpload: jest.fn(),
}));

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

describe("Chat screen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: "chat-1" });
    (useChatTyping as jest.Mock).mockReturnValue("");
    (useSessionState as jest.Mock).mockReturnValue({
      colors,
      theme: "light-green",
      profile: { id: "u1" },
    });
    (useChatsState as jest.Mock).mockReturnValue({
      chats: [
        {
          id: "chat-1",
          otherUserName: "Seller One",
          otherUserAvatar: "https://img.test/a.jpg",
          otherUserOnline: true,
          messages: [
            { id: "m1", senderId: "other", text: "Hi", timestamp: "2026-03-10T10:00:00.000Z" },
          ],
        },
      ],
      sendMessage: jest.fn(),
      sendImageMessage: jest.fn(),
      editMessage: jest.fn(),
      deleteMessage: jest.fn(),
      reactToMessage: jest.fn(),
      forwardMessage: jest.fn(),
      markChatAsRead: jest.fn().mockResolvedValue({}),
      setChatTyping: jest.fn(),
    });
    (useMUI as jest.Mock).mockReturnValue({ showToast: jest.fn() });
  });

  it("renders active thread title and message input", () => {
    const { getByText, getByPlaceholderText } = render(<ChatDetailScreen />);

    expect(getByText("Seller One")).toBeTruthy();
    expect(getByPlaceholderText("Type your message...")).toBeTruthy();
  });
});
