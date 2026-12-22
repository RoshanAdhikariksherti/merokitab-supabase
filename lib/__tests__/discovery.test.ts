import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Book } from "@/context/types";
import {
  distanceBand,
  pickNearby,
  pickTopSellers,
  profileFromExtras,
  rankBooks,
  readInterestProfile,
  recordInterestSignal,
  scoreBook,
  tokenize,
  EMPTY_INTEREST_PROFILE,
  INTEREST_PROFILE_KEY,
} from "@/lib/discovery";

const NOW = Date.parse("2026-03-20T12:00:00.000Z");

function book(overrides: Partial<Book> & { id: string }): Book {
  return {
    title: "Book " + overrides.id,
    author: "Author",
    price: 300,
    originalPrice: 400,
    condition: "Good",
    category: "Fiction",
    description: "A story",
    sellerName: "Seller A",
    sellerPhone: "seller-a",
    sellerLocation: "Kathmandu",
    createdAt: "2026-03-19T12:00:00.000Z",
    isSold: false,
    ...overrides,
  };
}

describe("distance bands", () => {
  it("classifies 2 km, 5 km and 10 km boundaries", () => {
    expect(distanceBand(0.4)).toBe(1);
    expect(distanceBand(2)).toBe(1);
    expect(distanceBand(2.01)).toBe(2);
    expect(distanceBand(5)).toBe(2);
    expect(distanceBand(5.1)).toBe(3);
    expect(distanceBand(10)).toBe(3);
    expect(distanceBand(10.1)).toBe(4);
  });

  it("treats unknown or invalid distances as the far band", () => {
    expect(distanceBand(undefined)).toBe(4);
    expect(distanceBand(null)).toBe(4);
    expect(distanceBand(Number.NaN)).toBe(4);
    expect(distanceBand(-1)).toBe(4);
  });
});

describe("proximity ranking", () => {
  it("always ranks a closer listing above a farther one", () => {
    const near = book({ id: "near", distance: 1.2 });
    const mid = book({ id: "mid", distance: 4 });
    const far = book({ id: "far", distance: 40 });
    const ranked = rankBooks([far, mid, near], "near", { nowMs: NOW });
    expect(ranked.map((item) => item.id)).toEqual(["near", "mid", "far"]);
  });

  it("uses recency to break ties inside the same band", () => {
    const older = book({ id: "older", distance: 1.0, createdAt: "2026-03-01T00:00:00.000Z" });
    const newer = book({ id: "newer", distance: 1.9, createdAt: "2026-03-19T00:00:00.000Z" });
    const ranked = rankBooks([older, newer], "near", { nowMs: NOW });
    expect(ranked.map((item) => item.id)).toEqual(["older", "newer"]); // 1.0 km still wins
    const sameDistance = rankBooks(
      [
        book({ id: "old", distance: 1.5, createdAt: "2026-03-01T00:00:00.000Z" }),
        book({ id: "fresh", distance: 1.5, createdAt: "2026-03-19T00:00:00.000Z" }),
      ],
      "near",
      { nowMs: NOW },
    );
    expect(sameDistance[0].id).toBe("fresh");
  });
});

describe("interest scoring", () => {
  it("prefers a matching category over a non-matching one at the same distance", () => {
    const profile = profileFromExtras({ interests: ["Technology"] });
    const tech = book({ id: "tech", category: "Technology", distance: 3 });
    const fiction = book({ id: "fiction", category: "Fiction", distance: 3 });
    expect(scoreBook(tech, { profile, nowMs: NOW })).toBeGreaterThan(
      scoreBook(fiction, { profile, nowMs: NOW }),
    );
  });

  it("boosts a keyword match from the university or course field", () => {
    const profile = profileFromExtras({ course: "Computer Engineering" });
    const matching = book({ id: "eng", title: "Computer Organization", distance: 8 });
    const other = book({ id: "other", title: "Muna Madan", distance: 8 });
    const ranked = rankBooks([other, matching], "recommended", { profile, nowMs: NOW });
    expect(ranked[0].id).toBe("eng");
  });

  it("still lets a very close listing beat a far interest match", () => {
    const profile = profileFromExtras({ interests: ["Technology"] });
    const near = book({ id: "near", category: "Fiction", distance: 0.5 });
    const far = book({ id: "far", category: "Technology", distance: 30 });
    expect(scoreBook(near, { profile, nowMs: NOW })).toBeGreaterThan(
      scoreBook(far, { profile, nowMs: NOW }),
    );
  });

  it("ignores stop words when tokenising", () => {
    expect(tokenize("The book of a new story")).not.toContain("the");
    expect(tokenize("Computer Engineering")).toEqual(["computer", "engineering"]);
  });
});

describe("nearby selection with fallback", () => {
  it("shows listings within 5 km when they exist", () => {
    const { books, usedFallback } = pickNearby([
      book({ id: "a", distance: 1 }),
      book({ id: "b", distance: 4 }),
      book({ id: "c", distance: 30 }),
    ]);
    expect(books.map((item) => item.id).sort()).toEqual(["a", "b"]);
    expect(usedFallback).toBe(false);
  });

  it("falls back to the nearest listings when nothing is within 5 km", () => {
    const { books, usedFallback } = pickNearby([
      book({ id: "far", distance: 30 }),
      book({ id: "closer", distance: 12 }),
    ]);
    expect(books[0].id).toBe("closer");
    expect(usedFallback).toBe(true);
  });

  it("falls back to newest uploads when no distances are known", () => {
    const { books, usedFallback } = pickNearby([
      book({ id: "oldest", createdAt: "2026-01-01T00:00:00.000Z" }),
      book({ id: "newest", createdAt: "2026-03-19T00:00:00.000Z" }),
    ]);
    expect(books[0].id).toBe("newest");
    expect(usedFallback).toBe(true);
  });

  it("returns nothing when there is nothing to show", () => {
    expect(pickNearby([])).toEqual({ books: [], usedFallback: false });
  });
});

describe("top sellers", () => {
  it("ranks sellers by active listings and hides single-listing sellers", () => {
    const sellers = pickTopSellers([
      book({ id: "a1", sellerPhone: "s1", sellerName: "Big Seller" }),
      book({ id: "a2", sellerPhone: "s1", sellerName: "Big Seller" }),
      book({ id: "a3", sellerPhone: "s1", sellerName: "Big Seller" }),
      book({ id: "b1", sellerPhone: "s2", sellerName: "Small Seller", distance: 0.5 }),
      book({ id: "b2", sellerPhone: "s2", sellerName: "Small Seller", distance: 0.5 }),
      book({ id: "c1", sellerPhone: "s3", sellerName: "One Book" }),
    ]);
    expect(sellers.map((seller) => seller.name)).toEqual(["Big Seller", "Small Seller"]);
    expect(sellers[0].listings).toBe(3);
  });

  it("excludes the current user's own listings", () => {
    const sellers = pickTopSellers(
      [
        book({ id: "m1", sellerPhone: "me" }),
        book({ id: "m2", sellerPhone: "me" }),
        book({ id: "x1", sellerPhone: "s2" }),
        book({ id: "x2", sellerPhone: "s2" }),
      ],
      { selfIds: ["me"] },
    );
    expect(sellers.map((seller) => seller.key)).toEqual(["s2"]);
  });

  it("exports a usable empty profile", () => {
    expect(EMPTY_INTEREST_PROFILE.categories).toEqual({});
  });
});

describe("interest profile persistence", () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it("starts empty and records behavioural signals", async () => {
    await expect(readInterestProfile()).resolves.toMatchObject({ categories: {}, keywords: {} });
    await recordInterestSignal({ categories: ["Technology"], keywords: ["Clean Code"], weight: 2 });
    const profile = await readInterestProfile();
    expect(profile.categories.technology).toBe(2);
    expect(profile.keywords.clean).toBe(2);
    expect(profile.keywords.code).toBe(2);
  });

  it("accumulates and caps weights", async () => {
    for (let i = 0; i < 40; i += 1) {
      await recordInterestSignal({ categories: ["Fiction"], weight: 2 });
    }
    const profile = await readInterestProfile();
    expect(profile.categories.fiction).toBeLessThanOrEqual(25);
  });

  it("ignores corrupt storage", async () => {
    await AsyncStorage.setItem(INTEREST_PROFILE_KEY, "not json");
    await expect(readInterestProfile()).resolves.toMatchObject({ categories: {}, keywords: {} });
  });
});
