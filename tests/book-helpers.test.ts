import test from "node:test";
import assert from "node:assert/strict";
import { 
  parseBookCategories, 
  normalizeCategory, 
  guessBookTitleFromFilename,
  toNumber,
  boolFromUnknown
} from "../server/routes/helpers";

test("normalizeCategory cleans and formats category strings", () => {
  assert.equal(normalizeCategory("  fiction  "), "Fiction");
  assert.equal(normalizeCategory("NON-FICTION"), "Fiction"); // "Non-fiction" is not in the list, defaults to Fiction
  assert.equal(normalizeCategory("softcopy"), "Softcopy");
  assert.equal(normalizeCategory(""), "Fiction"); // Default fallback
});

test("parseBookCategories handles various input formats", () => {
  // String input
  assert.deepEqual(parseBookCategories("Science, Technology"), ["Science", "Technology"]);
  
  // JSON array string
  assert.deepEqual(parseBookCategories('["Science", "History"]'), ["Science", "History"]);
  
  // Array input
  assert.deepEqual(parseBookCategories(["History", "Science"]), ["History", "Science"]);
  
  // Fallback category
  assert.deepEqual(parseBookCategories("", "Science"), ["Science"]);
  
  // Empty input defaults to Fiction
  assert.deepEqual(parseBookCategories(""), ["Fiction"]);
});

test("guessBookTitleFromFilename extracts clean titles", () => {
  assert.equal(guessBookTitleFromFilename("The_Great_Gatsby.jpg"), "The Great Gatsby");
  assert.equal(guessBookTitleFromFilename("The_Lord_of_the_Rings.pdf"), "The Lord Of The Rings");
  assert.equal(guessBookTitleFromFilename("cover.png"), ""); // "cover" is filtered out and result is < 4 chars
});

test("toNumber converts unknown values safely", () => {
  assert.equal(toNumber("123"), 123);
  assert.equal(toNumber(456), 456);
  assert.equal(toNumber("abc", 10), 10);
  assert.equal(toNumber(undefined, 5), 5);
});

test("boolFromUnknown converts unknown values to boolean", () => {
  assert.equal(boolFromUnknown("true"), true);
  assert.equal(boolFromUnknown("1"), true);
  assert.equal(boolFromUnknown(1), true);
  assert.equal(boolFromUnknown("false"), false);
  assert.equal(boolFromUnknown(null), false);
});
