import type { Book, ChatThread, UserProfile } from "@/context/types";
import { redactSensitiveText, safeDisplayName } from "@/lib/redact";

/**
 * Roster for the floating chat.
 *
 * 1. Connected conversations come first, newest activity first, unread before read.
 * 2. When the user has no conversations yet, the nearest sellers (by distance band) are offered
 *    so the sheet is never empty.
 * 3. Profile data never leaves this module: only a display name and an avatar are returned.
 */
export type RosterKind = "connected" | "nearby";

export type RosterEntry = {
  key: string;
  kind: RosterKind;
  chatId?: string;
  bookId?: string;
  sellerId?: string;
  name: string;
  avatar?: string;
  online: boolean;
  unread: number;
  distanceKm?: number;
  lastMessage?: string;
  lastMessageTime?: string;
};

function distanceOf(book: Book): number | undefined {
  const value = Number(book.distance);
  return Number.isFinite(value) && value >= 0 ? value : undefined;
}

/** Maps one connected thread to a roster row. Exported so the sheet can keep a thread open. */
export function rosterEntryForChat(chat: ChatThread): RosterEntry {
  return {
    key: "chat:" + chat.id,
    kind: "connected",
    chatId: chat.id,
    bookId: chat.bookId,
    sellerId: chat.otherUserId,
    name: safeDisplayName(chat.otherUserName, "Seller"),
    avatar: chat.otherUserAvatar || undefined,
    online: Boolean(chat.otherUserOnline),
    unread: Math.max(0, Number(chat.unreadCount) || 0),
    lastMessage: chat.lastMessage ? String(chat.lastMessage) : undefined,
    lastMessageTime: chat.lastMessageTime || undefined,
  };
}

export function buildChatRoster(params: {
  chats: ChatThread[];
  books: Book[];
  profile?: Partial<UserProfile> | null;
  max?: number;
}): RosterEntry[] {
  const max = params.max && params.max > 0 ? params.max : 24;
  const selfIds = new Set(
    [params.profile?.id, params.profile?.userId, params.profile?.phone]
      .map((value) => String(value || "").trim())
      .filter(Boolean),
  );

  const connected: RosterEntry[] = (params.chats || [])
    .filter((chat) => Boolean(chat?.id))
    .map(rosterEntryForChat)
    .sort((left, right) => {
      if (left.unread !== right.unread) return right.unread - left.unread;
      const leftTime = Date.parse(left.lastMessageTime || "") || 0;
      const rightTime = Date.parse(right.lastMessageTime || "") || 0;
      return rightTime - leftTime;
    });

  if (connected.length > 0) return connected.slice(0, max);

  // No conversations yet: offer the closest sellers so the user can start one.
  const seen = new Set<string>();
  const nearby: RosterEntry[] = [];
  const sortedBooks = [...(params.books || [])].sort((left, right) => {
    const dl = distanceOf(left) ?? Number.POSITIVE_INFINITY;
    const dr = distanceOf(right) ?? Number.POSITIVE_INFINITY;
    if (dl !== dr) return dl - dr;
    return (Date.parse(right.createdAt || "") || 0) - (Date.parse(left.createdAt || "") || 0);
  });

  for (const book of sortedBooks) {
    const sellerId = String(book.sellerPhone || "").trim();
    if (!sellerId || selfIds.has(sellerId) || seen.has(sellerId)) continue;
    seen.add(sellerId);
    nearby.push({
      key: "seller:" + sellerId,
      kind: "nearby",
      bookId: book.id,
      sellerId,
      name: safeDisplayName(book.sellerName, "Seller"),
      avatar: book.sellerAvatar || undefined,
      online: false,
      unread: 0,
      distanceKm: distanceOf(book),
    });
    if (nearby.length >= max) break;
  }

  return nearby;
}

/** One-line preview under a name: masked, truncated, and never empty. */
export function rosterPreview(entry: RosterEntry): string {
  if (entry.kind === "nearby") {
    if (typeof entry.distanceKm === "number") {
      const km = entry.distanceKm < 10 ? entry.distanceKm.toFixed(1) : Math.round(entry.distanceKm).toString();
      return "Nearby seller · " + km + " km away · Say hello";
    }
    return "Nearby seller · Say hello";
  }
  return redactSensitiveText(entry.lastMessage || "No messages yet") || "No messages yet";
}
