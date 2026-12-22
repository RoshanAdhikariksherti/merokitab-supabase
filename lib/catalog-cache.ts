import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Book } from "@/context/types";

/**
 * Small write-through cache of the first catalog page.
 *
 * Cold starts and flaky mobile networks are the two cases where the shop grid used to stay
 * empty until the first RPC succeeded. The cached page is real server data (never seeded
 * demo rows) and is only used to paint instantly; the next successful fetch replaces it.
 */
const CACHE_KEY = "mk_catalog_cache_v1";
const CACHE_LIMIT = 100;
const CACHE_MAX_AGE_MS = 12 * 60 * 60 * 1000;

type CachePayload = {
  savedAt: number;
  books: Book[];
};

function isBookLike(value: unknown): value is Book {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === "string" && row.id.length > 0 && typeof row.title === "string";
}

export async function readCatalogCache(now = Date.now()): Promise<Book[]> {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CachePayload;
    if (!parsed || !Array.isArray(parsed.books)) return [];
    if (typeof parsed.savedAt !== "number" || now - parsed.savedAt > CACHE_MAX_AGE_MS) return [];
    return parsed.books.filter(isBookLike).slice(0, CACHE_LIMIT);
  } catch {
    // A corrupt or unreadable cache must never block startup.
    return [];
  }
}

export async function writeCatalogCache(books: Book[]): Promise<void> {
  try {
    const payload: CachePayload = {
      savedAt: Date.now(),
      books: books.filter((book) => !book.isSold).slice(0, CACHE_LIMIT),
    };
    await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Best effort only.
  }
}

export async function clearCatalogCache(): Promise<void> {
  try {
    await AsyncStorage.removeItem(CACHE_KEY);
  } catch {
    // Best effort only.
  }
}
