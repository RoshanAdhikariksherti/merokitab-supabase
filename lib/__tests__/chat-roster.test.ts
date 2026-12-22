import type { Book, ChatThread } from "@/context/types";
import { buildChatRoster, rosterPreview } from "@/lib/chat-roster";

function book(overrides: Partial<Book> & { id: string }): Book {
  return {
    title: "Book",
    author: "Author",
    price: 200,
    originalPrice: 300,
    condition: "Good",
    category: "Fiction",
    description: "",
    sellerName: "Seller",
    sellerPhone: "seller-1",
    sellerLocation: "Kathmandu",
    createdAt: "2026-03-01T00:00:00.000Z",
    isSold: false,
    ...overrides,
  };
}

function chat(overrides: Partial<ChatThread> & { id: string }): ChatThread {
  return {
    bookId: "book-1",
    bookTitle: "Book",
    otherUserId: "seller-1",
    otherUserName: "Seller",
    messages: [],
    unreadCount: 0,
    ...overrides,
  };
}

describe("buildChatRoster", () => {
  it("lists connected conversations, unread first then newest", () => {
    const roster = buildChatRoster({
      chats: [
        chat({ id: "c1", otherUserName: "Asha", lastMessageTime: "2026-03-10T10:00:00.000Z" }),
        chat({ id: "c2", otherUserName: "Bikash", unreadCount: 2, lastMessageTime: "2026-03-09T10:00:00.000Z" }),
      ],
      books: [book({ id: "b1" })],
    });
    expect(roster.map((entry) => entry.name)).toEqual(["Bikash", "Asha"]);
    expect(roster.every((entry) => entry.kind === "connected")).toBe(true);
    expect(roster[0].unread).toBe(2);
  });

  it("falls back to the nearest sellers when there are no conversations", () => {
    const roster = buildChatRoster({
      chats: [],
      books: [
        book({ id: "far", sellerPhone: "s-far", sellerName: "Far", distance: 30 }),
        book({ id: "near", sellerPhone: "s-near", sellerName: "Near", distance: 1.2 }),
      ],
    });
    expect(roster[0].name).toBe("Near");
    expect(roster[0].kind).toBe("nearby");
    expect(roster[0].distanceKm).toBe(1.2);
  });

  it("excludes the current user and de-duplicates sellers", () => {
    const roster = buildChatRoster({
      chats: [],
      books: [
        book({ id: "a", sellerPhone: "me", sellerName: "Me" }),
        book({ id: "b", sellerPhone: "s1", sellerName: "One" }),
        book({ id: "c", sellerPhone: "s1", sellerName: "One" }),
      ],
      profile: { id: "me", userId: "me", phone: "me" },
    });
    expect(roster).toHaveLength(1);
    expect(roster[0].name).toBe("One");
  });

  it("masks a seller name that is actually a phone number", () => {
    const roster = buildChatRoster({
      chats: [chat({ id: "c1", otherUserName: "9800011122" })],
      books: [],
    });
    expect(roster[0].name).toBe("Seller");
  });

  it("caps the roster size", () => {
    const books = Array.from({ length: 40 }, (_, index) =>
      book({ id: "b" + index, sellerPhone: "s" + index, sellerName: "S" + index, distance: index }),
    );
    expect(buildChatRoster({ chats: [], books, max: 5 })).toHaveLength(5);
  });
});

describe("rosterPreview", () => {
  it("describes a nearby seller with distance", () => {
    expect(
      rosterPreview({ key: "k", kind: "nearby", name: "S", online: false, unread: 0, distanceKm: 1.2 }),
    ).toContain("1.2 km");
  });

  it("falls back when a connected chat has no messages", () => {
    expect(rosterPreview({ key: "k", kind: "connected", name: "S", online: false, unread: 0 })).toBe(
      "No messages yet",
    );
  });
});
