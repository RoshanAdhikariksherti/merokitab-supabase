import test from "node:test";
import assert from "node:assert/strict";

// Extracted from AppContext.tsx
function composePreciseLocation(place: {
    name?: string | null;
    street?: string | null;
    streetNumber?: string | null;
    city?: string | null;
    district?: string | null;
    subregion?: string | null;
    region?: string | null;
} | null | undefined): string {
  if (!place) return "";

  const rawParts = [
    place.name,
    place.street,
    place.streetNumber,
    place.city,
    place.district,
    place.subregion,
    place.region,
  ]
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean)
    .filter((part) => !/^nepal$/i.test(part));

  const unique: string[] = [];
  for (const part of rawParts) {
    const exists = unique.some((added) => added.toLowerCase() === part.toLowerCase());
    if (!exists) unique.push(part);
  }

  return unique.slice(0, 3).join(", ");
}

test("composePreciseLocation with full address", () => {
    const place = {
        name: "Mero Kitab HQ",
        street: "Baneshwor Street",
        streetNumber: "123",
        city: "Kathmandu",
        region: "Bagmati"
    };

    const result = composePreciseLocation(place);
    assert.strictEqual(result, "Mero Kitab HQ, Baneshwor Street, 123");
});

test("composePreciseLocation with duplicates and empty fields", () => {
    const place = {
        name: "Kathmandu",
        city: "Kathmandu",
        region: "Nepal"
    };

    const result = composePreciseLocation(place);
    assert.strictEqual(result, "Kathmandu");
});

test("composePreciseLocation with null/undefined", () => {
    assert.strictEqual(composePreciseLocation(null), "");
    assert.strictEqual(composePreciseLocation(undefined), "");
});

test("composePreciseLocation with region and subregion", () => {
    const place = {
        city: "Pokhara",
        region: "Gandaki",
        district: "Kaski"
    };
    const result = composePreciseLocation(place);
    assert.strictEqual(result, "Pokhara, Kaski, Gandaki");
});
