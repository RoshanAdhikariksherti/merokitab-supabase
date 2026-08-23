import test from "node:test";
import assert from "node:assert/strict";
import { boolFromUnknown, toNumber, asBooleanDbFlag } from "../server/routes/helpers.ts";

test("boolFromUnknown conversions", () => {
  assert.equal(boolFromUnknown(true), true);
  assert.equal(boolFromUnknown(false), false);
  assert.equal(boolFromUnknown(1), true);
  assert.equal(boolFromUnknown(0), false);
  assert.equal(boolFromUnknown("true"), true);
  assert.equal(boolFromUnknown("TRUE"), true);
  assert.equal(boolFromUnknown("1"), true);
  assert.equal(boolFromUnknown("false"), false);
  assert.equal(boolFromUnknown(null), false);
  assert.equal(boolFromUnknown({}), false);
});

test("toNumber with fallbacks", () => {
  assert.equal(toNumber(123), 123);
  assert.equal(toNumber("123.5"), 123.5);
  assert.equal(toNumber("abc", 50), 50);
  assert.equal(toNumber(null, 10), 0); // Number(null) is 0 in JS
  assert.equal(toNumber(undefined, 0), 0);
  assert.equal(toNumber(Infinity, 0), 0);
});

test("asBooleanDbFlag legacy support", () => {
  assert.equal(asBooleanDbFlag(1), true);
  assert.equal(asBooleanDbFlag("t"), true);
  assert.equal(asBooleanDbFlag("true"), true);
  assert.equal(asBooleanDbFlag(0), false);
  assert.equal(asBooleanDbFlag("f"), false);
});
