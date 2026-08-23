import test from "node:test";
import assert from "node:assert/strict";

/**
 * Logic extracted from server/routes/helpers.ts
 */

function boolFromUnknown(value: unknown) {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value === 1;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return normalized === "true" || normalized === "1";
  }
  return false;
}

function toNumber(value: unknown, fallback: number = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function asBooleanDbFlag(value: any): boolean {
  if (value === true || value === 1) return true;
  const normalized = String(value || "").trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "t";
}

function parseReactionJson(value: unknown): Record<string, string> {
  if (typeof value !== "string" || !value.trim()) return {};
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const output: Record<string, string> = {};
    for (const [key, reaction] of Object.entries(parsed)) {
      if (!key || typeof reaction !== "string") continue;
      const trimmed = reaction.trim();
      if (!trimmed) continue;
      output[key] = trimmed;
    }
    return output;
  } catch {
    return {};
  }
}

function buildReactionSummary(reactionByUser: Record<string, string>): { emoji: string; count: number }[] {
  const counts: Record<string, number> = {};
  for (const emoji of Object.values(reactionByUser || {})) {
    if (!emoji) continue;
    counts[emoji] = (counts[emoji] || 0) + 1;
  }
  return Object.entries(counts).map(([emoji, count]) => ({ emoji, count }));
}

function getDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

function hasValidCoordinates(lat: number, lon: number): boolean {
  const parsedLat = Number(lat);
  const parsedLon = Number(lon);
  if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLon)) return false;
  if (parsedLat < -90 || parsedLat > 90) return false;
  if (parsedLon < -180 || parsedLon > 180) return false;
  if (Math.abs(parsedLat) < 1e-6 && Math.abs(parsedLon) < 1e-6) return false;
  return true;
}

function getSellerLevel(totalSold: number) {
  const levels = [
    { min: 0, name: "Seed" },
    { min: 8, name: "Sapling" },
    { min: 25, name: "Tree" },
    { min: 60, name: "Forest" },
    { min: 120, name: "Camp" },
    { min: 250, name: "Hotel" },
  ];
  let current = levels[0];
  for (const lvl of levels) {
    if (totalSold >= lvl.min) current = lvl;
  }
  return current.name;
}

function detectPdfFormat(buffer: Buffer): boolean {
  if (buffer.length < 8) return false;
  const header = buffer.subarray(0, 8).toString("utf8");
  if (!header.startsWith("%PDF-")) return false;
  const version = header.substring(5);
  return /^\d\.\d/.test(version);
}

// Tests

test("boolFromUnknown & asBooleanDbFlag", () => {
    assert.strictEqual(boolFromUnknown("true"), true);
    assert.strictEqual(boolFromUnknown("1"), true);
    assert.strictEqual(boolFromUnknown(1), true);
    assert.strictEqual(boolFromUnknown("false"), false);

    assert.strictEqual(asBooleanDbFlag("t"), true);
    assert.strictEqual(asBooleanDbFlag(1), true);
    assert.strictEqual(asBooleanDbFlag("true"), true);
});

test("parseReactionJson & buildReactionSummary", () => {
    const raw = '{"u1": "👍", "u2": "❤️", "u3": "👍"}';
    const parsed = parseReactionJson(raw);
    assert.strictEqual(parsed.u1, "👍");
    assert.strictEqual(parsed.u3, "👍");

    const summary = buildReactionSummary(parsed);
    const thumb = summary.find(s => s.emoji === "👍");
    const heart = summary.find(s => s.emoji === "❤️");
    assert.strictEqual(thumb?.count, 2);
    assert.strictEqual(heart?.count, 1);
});

test("Geo-location helpers", () => {
    // Distance between two points in Kathmandu
    const d = getDistance(27.7172, 85.3240, 27.6850, 85.3370);
    assert.ok(d > 3 && d < 4, `Distance ${d} should be around 3.7km`);

    assert.ok(hasValidCoordinates(27, 85));
    assert.ok(!hasValidCoordinates(100, 200));
    assert.ok(!hasValidCoordinates(0, 0));
});

test("Seller levels", () => {
    assert.strictEqual(getSellerLevel(0), "Seed");
    assert.strictEqual(getSellerLevel(10), "Sapling");
    assert.strictEqual(getSellerLevel(100), "Forest");
    assert.strictEqual(getSellerLevel(500), "Hotel");
});

test("detectPdfFormat header validation", () => {
    const validPdf = Buffer.from("%PDF-1.4\n...");
    const invalidPdf = Buffer.from("Not a PDF");
    assert.ok(detectPdfFormat(validPdf));
    assert.ok(!detectPdfFormat(invalidPdf));
});
