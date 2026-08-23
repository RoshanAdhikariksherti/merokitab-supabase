import test from "node:test";
import assert from "node:assert/strict";

/** 
 * Logic extracted from AppContext.tsx for unit testing
 */

function asString(value: unknown, fallback = "") {
  return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeUploadPath(input: string) {
  const cleaned = input.replace(/\\/g, "/").trim();
  if (!cleaned) return "";

  if (/^null$/i.test(cleaned) || /^undefined$/i.test(cleaned)) return "";

  const uploadMatch = cleaned.match(/\/uploads\/[^?#]*/i);
  if (uploadMatch?.[0]) {
    return uploadMatch[0]
      .replace(/^\/api\/uploads\//i, "/uploads/")
      .replace(/\/{2,}/g, "/");
  }

  if (/^uploads\//i.test(cleaned)) {
    return `/${cleaned}`.replace(/^\/api\/uploads\//i, "/uploads/").replace(/\/{2,}/g, "/");
  }

  return cleaned.startsWith("/") ? cleaned.replace(/\/{2,}/g, "/") : `/${cleaned.replace(/\/{2,}/g, "/")}`;
}

const BOOK_CONDITIONS = ["Like New", "Good", "Fair", "Used"];
const BOOK_CATEGORIES = [
  "Fiction", "Science", "Education", "Technology", "Literature", 
  "Children", "History", "Self-Help", "Softcopy"
];

function normalizeCondition(value: unknown): string {
  const raw = asString(value, "Good");
  if (BOOK_CONDITIONS.includes(raw)) return raw;
  if (/new/i.test(raw)) return "Like New";
  if (/fair/i.test(raw)) return "Fair";
  if (/used/i.test(raw)) return "Used";
  return "Good";
}

function normalizeCategory(value: unknown): string {
  const raw = asString(value, "Fiction");
  if (BOOK_CATEGORIES.includes(raw)) return raw;
  if (/academic|entrance|school/i.test(raw)) return "Education";
  if (/technology|tech/i.test(raw)) return "Technology";
  if (/history/i.test(raw)) return "History";
  if (/science/i.test(raw)) return "Science";
  if (/children|kids/i.test(raw)) return "Children";
  if (/self|habit|mindset/i.test(raw)) return "Self-Help";
  if (/soft|digital|pdf/i.test(raw)) return "Softcopy";
  return "Fiction";
}

function parseBookCategories(rawCategories: unknown, fallbackCategory: unknown): string[] {
  const parsed = new Set<string>();

  const addCategory = (value: unknown) => {
    if (typeof value !== "string" || !value.trim()) return;
    parsed.add(normalizeCategory(value));
  };

  if (Array.isArray(rawCategories)) {
    rawCategories.forEach(addCategory);
  } else if (typeof rawCategories === "string" && rawCategories.trim()) {
    const text = rawCategories.trim();
    try {
      const maybeJson = JSON.parse(text);
      if (Array.isArray(maybeJson)) maybeJson.forEach(addCategory);
      else text.split(",").forEach(addCategory);
    } catch {
      text.split(",").forEach(addCategory);
    }
  }

  addCategory(fallbackCategory);
  if (parsed.size === 0) parsed.add("Fiction");
  return Array.from(parsed);
}

function composePreciseLocation(place: any): string {
  if (!place) return "";
  const rawParts = [
    place.name, place.street, place.streetNumber, 
    place.city, place.district, place.subregion, place.region
  ].map(part => typeof part === "string" ? part.trim() : "").filter(Boolean).filter(part => !/^nepal$/i.test(part));

  const unique: string[] = [];
  for (const part of rawParts) {
    if (!unique.some(added => added.toLowerCase() === part.toLowerCase())) {
        unique.push(part);
    }
  }
  return unique.slice(0, 3).join(", ");
}

function isAuthError(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error || "");
  return /invalid token|not authenticated|jwt|401|user not found|403|forbidden/i.test(text);
}

function isTransientNetworkError(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error || "");
  return /failed to fetch api endpoint|network request failed|failed to fetch|timed out|timeout|load failed|cannot reach server/i.test(text);
}

// Tests

test("normalizeUploadPath - variations", () => {
    assert.strictEqual(normalizeUploadPath("C:\\temp\\uploads\\img.png"), "/uploads/img.png");
    assert.strictEqual(normalizeUploadPath("/api/uploads/test.jpg"), "/uploads/test.jpg");
    assert.strictEqual(normalizeUploadPath("uploads/nested/file.pdf"), "/uploads/nested/file.pdf");
    assert.strictEqual(normalizeUploadPath("null"), "");
    assert.strictEqual(normalizeUploadPath("  "), "");
});

test("normalizeCondition - fuzzy matching", () => {
    assert.strictEqual(normalizeCondition("Brand New"), "Like New");
    assert.strictEqual(normalizeCondition("Slightly Used"), "Used");
    assert.strictEqual(normalizeCondition("Bad Condition"), "Good", "Should fallback to Good");
    assert.strictEqual(normalizeCondition("Fairly Ok"), "Fair");
});

test("normalizeCategory - fuzzy matching", () => {
    assert.strictEqual(normalizeCategory("Tech Stuff"), "Technology");
    assert.strictEqual(normalizeCategory("School Book"), "Education");
    assert.strictEqual(normalizeCategory("History Of Nepal"), "History");
    assert.strictEqual(normalizeCategory("Digital PDF"), "Softcopy");
    assert.strictEqual(normalizeCategory("Unknown"), "Fiction");
});

test("parseBookCategories - array and string formats", () => {
    assert.deepStrictEqual(parseBookCategories(["Science", "Tech"], "Fiction"), ["Science", "Technology", "Fiction"]);
    assert.deepStrictEqual(parseBookCategories("Science,Education", "Fiction"), ["Science", "Education", "Fiction"]);
    assert.deepStrictEqual(parseBookCategories('["Children"]', "Fiction"), ["Children", "Fiction"]);
    assert.deepStrictEqual(parseBookCategories("", "Science"), ["Science"]);
});

test("composePreciseLocation - formatting", () => {
    const mockAddr = {
        name: "Home",
        street: "Baneshwor",
        city: "Kathmandu",
        region: "Bagmati",
        country: "Nepal"
    };
    assert.strictEqual(composePreciseLocation(mockAddr), "Home, Baneshwor, Kathmandu");
    assert.strictEqual(composePreciseLocation({ city: "Pokhara", country: "Nepal" }), "Pokhara");
    assert.strictEqual(composePreciseLocation(null), "");
});

test("isAuthError & isTransientNetworkError", () => {
    assert.ok(isAuthError(new Error("JWT Expired")));
    assert.ok(isAuthError("Unauthorized 401"));
    assert.ok(!isAuthError("Server crashed"));

    assert.ok(isTransientNetworkError(new Error("Network request failed")));
    assert.ok(isTransientNetworkError("failed to fetch api endpoint"));
    assert.ok(!isTransientNetworkError("Internal Server Error"));
});
