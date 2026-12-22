import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Book } from "@/context/types";
import { readCatalogCache, writeCatalogCache, clearCatalogCache } from "@/lib/catalog-cache";

const CACHE_KEY = "mk_catalog_cache_v1";

function makeBook(id: string, isSold = false): Book {
  return {
    id,
    title: "Cached " + id,
    author: "Author",
    price: 120,
    originalPrice: 200,
    condition: "Good",
    category: "Fiction",
    description: "",
    sellerName: "Seller",
    sellerPhone: "seller-1",
    sellerLocation: "Pokhara",
    createdAt: "2026-01-01T00:00:00.000Z",
    isSold,
  };
}

describe("catalog cache", () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.restoreAllMocks();
  });

  it("stores only active listings and reads them back", async () => {
    await writeCatalogCache([makeBook("a"), makeBook("b", true)]);
    const cached = await readCatalogCache();
    expect(cached.map((book) => book.id)).toEqual(["a"]);
  });

  it("returns an empty list when nothing was cached", async () => {
    await expect(readCatalogCache()).resolves.toEqual([]);
  });

  it("survives a corrupt payload instead of throwing", async () => {
    await AsyncStorage.setItem(CACHE_KEY, "{not json");
    await expect(readCatalogCache()).resolves.toEqual([]);
  });

  it("drops entries that are not book-shaped", async () => {
    await AsyncStorage.setItem(
      CACHE_KEY,
      JSON.stringify({ savedAt: Date.now(), books: [{ id: "a", title: "ok" }, { nope: true }, null] }),
    );
    const cached = await readCatalogCache();
    expect(cached).toHaveLength(1);
    expect(cached[0].id).toBe("a");
  });

  it("ignores a cache older than the TTL", async () => {
    const savedAt = Date.now() - 13 * 60 * 60 * 1000;
    await AsyncStorage.setItem(CACHE_KEY, JSON.stringify({ savedAt, books: [makeBook("old")] }));
    await expect(readCatalogCache()).resolves.toEqual([]);
  });

  it("clears the cache", async () => {
    await writeCatalogCache([makeBook("a")]);
    await clearCatalogCache();
    await expect(readCatalogCache()).resolves.toEqual([]);
  });

  it("does not throw when storage writes fail", async () => {
    jest.spyOn(AsyncStorage, "setItem").mockRejectedValueOnce(new Error("disk full"));
    await expect(writeCatalogCache([makeBook("a")])).resolves.toBeUndefined();
  });
});
