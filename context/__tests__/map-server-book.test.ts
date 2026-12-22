import { mapServerBook } from "@/context/AppContext";

// mapServerBook maps a raw catalog row (from mk_search_books / mk_book_detail) into a Book.
// The anon-hardening migration (20261220000020) returns empty location fields for logged-out
// callers, so the mapper must show a "sign in" hint instead of a real location.

function rawRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "book-1",
    title: "Clean Code",
    author: "Robert C. Martin",
    price: 500,
    category: "Technology",
    categories: "Technology",
    ...overrides,
  };
}

describe("mapServerBook sellerLocation", () => {
  it("shows the sign-in hint for a logged-out user when location is hidden", () => {
    // Anon payload: migration returns seller_location / location_name as empty strings.
    const book = mapServerBook(rawRow({ seller_location: "", location_name: "" }), false);
    expect(book.sellerLocation).toBe("Sign in to view pickup location");
  });

  it("shows the real location for a logged-in user", () => {
    const book = mapServerBook(rawRow({ seller_location: "Baneshwor, Kathmandu" }), true);
    expect(book.sellerLocation).toBe("Baneshwor, Kathmandu");
  });

  it("falls back to location_name for a logged-in user when seller_location is empty", () => {
    const book = mapServerBook(rawRow({ seller_location: "", location_name: "Pokhara" }), true);
    expect(book.sellerLocation).toBe("Pokhara");
  });

  it("shows 'Location not set' for a logged-in user with no location at all", () => {
    const book = mapServerBook(rawRow({ seller_location: "", location_name: "" }), true);
    expect(book.sellerLocation).toBe("Location not set");
  });

  it("defaults to logged-in behavior when isLoggedIn is omitted", () => {
    const book = mapServerBook(rawRow({ seller_location: "Lalitpur" }));
    expect(book.sellerLocation).toBe("Lalitpur");
  });
});
