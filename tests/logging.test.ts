import test from "node:test";
import assert from "node:assert/strict";
import logger from "../server/utils/logger.ts";

test("logger exposes standard logging methods", () => {
  assert.equal(typeof logger.info, "function");
  assert.equal(typeof logger.warn, "function");
  assert.equal(typeof logger.error, "function");
  assert.equal(typeof logger.debug, "function");
});

test("logger has at least one transport configured", () => {
  assert.ok(Array.isArray(logger.transports));
  assert.ok(logger.transports.length >= 1);
});

test("logger uses JSON formatter pipeline", () => {
  assert.ok(logger.format);
  assert.equal(typeof logger.format.transform, "function");
});
