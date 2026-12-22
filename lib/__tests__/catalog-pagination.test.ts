import type { Book } from "@/context/types";
import {
  computeCatalogPageState,
  countNewListings,
  foldCatalogPage,
} from "@/lib/catalog-pagination";

function makeBook(id: string, overrides: Partial<Book> = {}): Book {
  return {
    id,
    title: "Book " + id,
    author: "Author",
    price: 100,
    originalPrice: 150,
    condition: "Good",
    category: "Fiction",
    description: "",
    sellerName: "Seller",
    sellerPhone: "seller-1",
    sellerLocation: "Kathmandu",
    createdAt: "2026-01-01T00:00:00.000Z",
    isSold: false,
    ...overrides,
  };
}

const sameBook = (a: Book, b: Book) =>
  a.id === b.id && a.title === b.title && a.price === b.price;

describe("computeCatalogPageState", () => {
  it("requests more pages while the server reports a larger catalog", () => {
    const state = computeCatalogPageState({
      incomingCount: 100,
      addedCount: 100,
      loadedCount: 0,
      reportedTotal: 250,
      pageSize: 100,
      maxLoaded: 1000,
      reset: true,
    });
    expect(state.loadedAfter).toBe(100);
    expect(state.total).toBe(250);
    expect(state.hasMore).toBe(true);
  });

  it("stops when the last page is short", () => {
    const state = computeCatalogPageState({
      incomingCount: 30,
      addedCount: 30,
      loadedCount: 100,
      reportedTotal: 130,
      pageSize: 100,
      maxLoaded: 1000,
      reset: false,
    });
    expect(state.loadedAfter).toBe(130);
    expect(state.hasMore).toBe(false);
  });

  it("stops at the memory ceiling even if the server has more", () => {
    const state = computeCatalogPageState({
      incomingCount: 100,
      addedCount: 100,
      loadedCount: 900,
      reportedTotal: 5000,
      pageSize: 100,
      maxLoaded: 1000,
      reset: false,
    });
    expect(state.loadedAfter).toBe(1000);
    expect(state.hasMore).toBe(false);
  });

  it("falls back to the loaded count when the server omits the total", () => {
    const state = computeCatalogPageState({
      incomingCount: 2,
      addedCount: 2,
      loadedCount: 0,
      reportedTotal: 0,
      pageSize: 100,
      maxLoaded: 1000,
      reset: true,
    });
    expect(state.total).toBe(2);
    expect(state.hasMore).toBe(false);
  });

  it("does not double-count duplicates in an appended page", () => {
    const state = computeCatalogPageState({
      incomingCount: 100,
      addedCount: 0,
      loadedCount: 100,
      reportedTotal: 100,
      pageSize: 100,
      maxLoaded: 1000,
      reset: false,
    });
    expect(state.loadedAfter).toBe(100);
    expect(state.hasMore).toBe(false);
  });
});

describe("countNewListings", () => {
  it("counts only unseen ids", () => {
    const seen = new Set(["a", "b"]);
    expect(countNewListings(seen, [makeBook("a"), makeBook("c"), makeBook("c")])).toBe(2);
  });
});

describe("foldCatalogPage", () => {
  it("keeps the previous array identity when a refresh returns identical data", () => {
    const previous = [makeBook("a"), makeBook("b")];
    const incoming = [makeBook("a"), makeBook("b")];
    expect(foldCatalogPage(previous, incoming, true, sameBook)).toBe(previous);
  });

  it("replaces only the rows that actually changed", () => {
    const a = makeBook("a");
    const b = makeBook("b");
    const previous = [a, b];
    const incoming = [makeBook("a"), makeBook("b", { title: "new title" })];
    const next = foldCatalogPage(previous, incoming, true, sameBook);
    expect(next).not.toBe(previous);
    expect(next[0]).toBe(a);
    expect(next[1].title).toBe("new title");
  });

  it("appends new rows after the loaded ones", () => {
    const a = makeBook("a");
    const previous = [a];
    const next = foldCatalogPage(previous, [makeBook("b")], false, sameBook);
    expect(next.map((book) => book.id)).toEqual(["a", "b"]);
    expect(next[0]).toBe(a);
  });

  it("ignores an appended page that is already loaded", () => {
    const previous = [makeBook("a")];
    expect(foldCatalogPage(previous, [makeBook("a")], false, sameBook)).toBe(previous);
  });
});
