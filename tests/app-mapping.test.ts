import test from "node:test";
import assert from "node:assert/strict";

// Extracted mapping helpers from AppContext.tsx
function asString(value: unknown, fallback = "") {
  return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeCondition(value: unknown): string {
  const raw = asString(value, "Good");
  const BOOK_CONDITIONS = ["Like New", "Good", "Fair", "Used"];
  if (BOOK_CONDITIONS.includes(raw)) return raw;
  if (/new/i.test(raw)) return "Like New";
  if (/fair/i.test(raw)) return "Fair";
  if (/used/i.test(raw)) return "Used";
  return "Good";
}

function mapServerBook(raw: Record<string, unknown>) {
  const rawAuthor = asString(raw.author, "").trim();
  const normalizedAuthor = rawAuthor && !/^unknown(\s+author)?$/i.test(rawAuthor) ? rawAuthor : "";
  const rawDistance = raw.distance === undefined || raw.distance === null ? undefined : asNumber(raw.distance);
  const normalizedDistance = rawDistance !== undefined && Number.isFinite(rawDistance) && rawDistance >= 0 && rawDistance <= 200 ? rawDistance : undefined;

  return {
    id: asString(raw.id),
    title: asString(raw.title, "Untitled"),
    author: normalizedAuthor,
    price: asNumber(raw.price),
    condition: normalizeCondition(raw.condition),
    distance: normalizedDistance,
    isSold: asString(raw.status) === "sold",
  };
}

test("mapServerBook mapping logic", () => {
    const raw = {
        id: "b1",
        title: "Test Book",
        author: "Unknown Author",
        price: "500",
        condition: "very new",
        distance: 5.5,
        status: "active"
    };

    const mapped = mapServerBook(raw);
    assert.strictEqual(mapped.title, "Test Book");
    assert.strictEqual(mapped.author, "", "Should normalize 'Unknown Author' to empty");
    assert.strictEqual(mapped.price, 500);
    assert.strictEqual(mapped.condition, "Like New", "Should map 'very new' to 'Like New'");
    assert.strictEqual(mapped.distance, 5.5);
});

test("mapServerBook distance clamping", () => {
    assert.strictEqual(mapServerBook({ distance: -5 }).distance, undefined);
    assert.strictEqual(mapServerBook({ distance: 1000 }).distance, undefined);
    assert.strictEqual(mapServerBook({ distance: 150 }).distance, 150);
});

function normalizeNotificationType(raw: unknown) {
  const value = asString(raw).toLowerCase();
  if (value === "order") return "order";
  if (value === "chat") return "chat";
  if (value === "promo" || value === "offer") return "promo";
  return "system";
}

test("Notification type normalization", () => {
    assert.strictEqual(normalizeNotificationType("ORDER"), "order");
    assert.strictEqual(normalizeNotificationType("OFFER"), "promo");
    assert.strictEqual(normalizeNotificationType("unknown"), "system");
});
