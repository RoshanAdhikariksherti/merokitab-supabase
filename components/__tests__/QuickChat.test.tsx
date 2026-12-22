import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import * as ImagePicker from "expo-image-picker";
import { useBooksState, useChatsState, useSessionState } from "@/context/AppContext";
import { useMUI } from "@/components/MaterialUI";
import { QuickChat } from "@/components/QuickChat";
import { optimizeImageForUpload } from "@/lib/media-optimizer";
import { CHAT_POLICY_MESSAGE } from "@/lib/chat-policy";

jest.mock("@/context/AppContext", () => ({
  useBooksState: jest.fn(),
  useChatsState: jest.fn(),
  useSessionState: jest.fn(),
}));
jest.mock("@/components/MaterialUI", () => ({ useMUI: jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-router", () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
}));
jest.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: jest.fn().mockResolvedValue({ status: "granted" }),
  launchImageLibraryAsync: jest.fn(),
}));
jest.mock("@/lib/media-optimizer", () => ({
  optimizeImageForUpload: jest.fn().mockResolvedValue({
    uri: "file:///optimized.jpg", name: "optimized.jpg", originalSize: 200000, compressedSize: 90000,
  }),
}));

const colors = {
  primary: "#10B981", primaryLight: "#34D399", primaryDark: "#059669",
  background: "#041D17", surface: "#052A21", card: "#06352A", border: "rgba(255,255,255,0.2)",
  inputBg: "#052A21", textPrimary: "#FFFFFF", textSecondary: "rgba(255,255,255,0.7)",
  textTertiary: "rgba(255,255,255,0.5)", error: "#EF4444",
};

const sendMessage = jest.fn().mockResolvedValue(undefined);
const sendImageMessage = jest.fn().mockResolvedValue(undefined);
const startChat = jest.fn();
const markChatAsRead = jest.fn().mockResolvedValue({ hasMore: false, loadedCount: 2 });

function setup(overrides: {
  chats?: any[]; books?: any[]; loggedIn?: boolean;
} = {}) {
  const showToast = jest.fn();
  (useSessionState as jest.Mock).mockReturnValue({
    colors,
    isLoggedIn: overrides.loggedIn ?? true,
    profile: { id: "me", userId: "me", phone: "9800000000", name: "Me" },
  });
  (useBooksState as jest.Mock).mockReturnValue({ books: overrides.books ?? [] });
  (useChatsState as jest.Mock).mockReturnValue({
    chats: overrides.chats ?? [],
    startChat,
    sendMessage,
    sendImageMessage,
    markChatAsRead,
  });
  (useMUI as jest.Mock).mockReturnValue({ showToast });
  return { screen: render(<QuickChat />), showToast };
}

const connectedChat = {
  id: "chat-1",
  bookId: "book-1",
  otherUserId: "seller-1",
  otherUserName: "Asha Tamang",
  otherUserOnline: true,
  unreadCount: 2,
  lastMessage: "call me on 9800011122",
  lastMessageTime: "2026-03-10T10:00:00.000Z",
  messages: [
    { id: "m1", senderId: "seller", text: "Is the book still available? my email is asha@example.com", timestamp: "2026-03-10T09:59:00.000Z" },
    { id: "m2", senderId: "me", text: "Yes, Rs. 500", timestamp: "2026-03-10T10:00:00.000Z" },
  ],
};

describe("QuickChat", () => {
  beforeEach(() => jest.clearAllMocks());

  it("renders nothing for a signed-out visitor", () => {
    const { screen } = setup({ loggedIn: false });
    expect(screen.queryByTestId("quick-chat-fab")).toBeNull();
  });

  it("shows a floating button with the unread count", () => {
    const { screen } = setup({ chats: [connectedChat] });
    expect(screen.getByTestId("quick-chat-fab")).toBeTruthy();
    expect(screen.getByText("2")).toBeTruthy();
  });

  it("lists connected conversations and masks contact details in the preview", () => {
    const { screen } = setup({ chats: [connectedChat] });
    fireEvent.press(screen.getByTestId("quick-chat-fab"));

    expect(screen.getByText("Asha Tamang")).toBeTruthy();
    expect(screen.queryByText(/9800011122/)).toBeNull();
  });

  it("falls back to nearby sellers when there are no conversations", () => {
    const { screen } = setup({
      chats: [],
      books: [
        { id: "b1", title: "Clean Code", sellerName: "Ram", sellerPhone: "s1", sellerLocation: "KTM", price: 300, isSold: false, distance: 1.2, category: "Technology", condition: "Good", createdAt: "2026-03-01T00:00:00.000Z" },
      ],
    });
    fireEvent.press(screen.getByTestId("quick-chat-fab"));
    expect(screen.getByText("Sellers near you")).toBeTruthy();
    expect(screen.getByTestId("quick-chat-row-seller:s1")).toBeTruthy();
    expect(screen.getAllByText("Ram").length).toBeGreaterThan(0);
    expect(screen.queryByText(/9800000000/)).toBeNull();
  });

  it("opens a thread and masks emails inside messages", async () => {
    const { screen } = setup({ chats: [connectedChat] });
    fireEvent.press(screen.getByTestId("quick-chat-fab"));
    fireEvent.press(screen.getByTestId("quick-chat-row-chat:chat-1"));

    await waitFor(() => expect(markChatAsRead).toHaveBeenCalledWith("chat-1", { limit: 30 }));
    await waitFor(() => expect(screen.getByTestId("quick-chat-input").props.editable).toBe(true));
    expect(screen.queryByText(/asha@example.com/)).toBeNull();
    expect(screen.getByText(/Rs. 500/)).toBeTruthy();
  });

  it("sends a typed message", async () => {
    const { screen } = setup({ chats: [connectedChat] });
    fireEvent.press(screen.getByTestId("quick-chat-fab"));
    fireEvent.press(screen.getByTestId("quick-chat-row-chat:chat-1"));
    fireEvent.changeText(screen.getByTestId("quick-chat-input"), "Still interested?");
    fireEvent.press(screen.getByTestId("quick-chat-send"));

    await waitFor(() => expect(sendMessage).toHaveBeenCalledWith("chat-1", "Still interested?"));
  });

  it("downscales a picked image before uploading it", async () => {
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [{ uri: "file:///photo.jpg", fileName: "photo.jpg", fileSize: 5 * 1024 * 1024 }],
    });
    const { screen } = setup({ chats: [connectedChat] });
    fireEvent.press(screen.getByTestId("quick-chat-fab"));
    fireEvent.press(screen.getByTestId("quick-chat-row-chat:chat-1"));
    fireEvent.press(screen.getByTestId("quick-chat-image"));

    await waitFor(() =>
      expect(optimizeImageForUpload).toHaveBeenCalledWith(
        expect.objectContaining({ maxWidth: 1280, maxHeight: 1280, compress: 0.62 }),
      ),
    );
    await waitFor(() =>
      expect(sendImageMessage).toHaveBeenCalledWith(
        "chat-1",
        expect.objectContaining({ uri: "file:///optimized.jpg", type: "image/jpeg" }),
      ),
    );
  });

  it("keeps the thread open after starting one with a nearby seller", async () => {
    startChat.mockResolvedValue({
      id: "new-chat",
      bookId: "b1",
      otherUserId: "s1",
      otherUserName: "Ram",
      messages: [],
      unreadCount: 0,
    });
    const { screen } = setup({
      chats: [],
      books: [
        { id: "b1", title: "Clean Code", sellerName: "Ram", sellerPhone: "s1", sellerLocation: "KTM", price: 300, isSold: false, distance: 1.2, category: "Technology", condition: "Good", createdAt: "2026-03-01T00:00:00.000Z" },
      ],
    });
    fireEvent.press(screen.getByTestId("quick-chat-fab"));
    fireEvent.press(screen.getByTestId("quick-chat-row-seller:s1"));

    await waitFor(() => expect(startChat).toHaveBeenCalledWith("b1", "s1", "Ram"));
    await waitFor(() => expect(markChatAsRead).toHaveBeenCalledWith("new-chat", { limit: 30 }));
    expect(screen.getByTestId("quick-chat-thread")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("quick-chat-input").props.editable).toBe(true));
  });

  it("hides an address typed in a message", async () => {
    const chatWithAddress = {
      ...connectedChat,
      messages: [
        { id: "m3", senderId: "seller", text: "my address is Imadol, Gwarko, Lalitpur", timestamp: "2026-03-10T10:01:00.000Z" },
      ],
    };
    const { screen } = setup({ chats: [chatWithAddress] });
    fireEvent.press(screen.getByTestId("quick-chat-fab"));
    fireEvent.press(screen.getByTestId("quick-chat-row-chat:chat-1"));

    await waitFor(() => expect(markChatAsRead).toHaveBeenCalledWith("chat-1", { limit: 30 }));
    await waitFor(() => expect(screen.getByTestId("quick-chat-input").props.editable).toBe(true));
    expect(screen.queryByText(/Imadol/)).toBeNull();
    expect(screen.queryByText(/Lalitpur/)).toBeNull();
  });

  it("blocks links, spam and OTP codes before calling the server", async () => {
    const { screen, showToast } = setup({ chats: [connectedChat] });
    fireEvent.press(screen.getByTestId("quick-chat-fab"));
    fireEvent.press(screen.getByTestId("quick-chat-row-chat:chat-1"));
    await waitFor(() => expect(screen.getByTestId("quick-chat-input").props.editable).toBe(true));

    for (const blocked of ["https://example.com", "123456", "CLICK HERE"]) {
      showToast.mockClear();
      fireEvent.changeText(screen.getByTestId("quick-chat-input"), blocked);
      fireEvent.press(screen.getByTestId("quick-chat-send"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith(CHAT_POLICY_MESSAGE, "error", 3800));
    }
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("has no calling controls anywhere in the sheet", () => {
    const { screen } = setup({ chats: [connectedChat] });
    fireEvent.press(screen.getByTestId("quick-chat-fab"));
    expect(screen.queryByText(/audio call|video call|call now/i)).toBeNull();
    expect(screen.queryByTestId("quick-chat-call")).toBeNull();
  });
});