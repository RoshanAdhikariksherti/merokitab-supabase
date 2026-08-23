import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeInput, escapeHtml, unescapeHtml } from "../server/utils/sanitize.ts";

test("escapeHtml escapes dangerous characters", () => {
  const input = '<script>alert("xss")</script> & "quote"';
  const expected = '&lt;script&gt;alert(&quot;xss&quot;)&lt;&#x2F;script&gt; &amp; &quot;quote&quot;';
  assert.equal(escapeHtml(input), expected);
});

test("unescapeHtml restores original characters", () => {
  const input = '&lt;b&gt;bold&lt;/b&gt; &amp; &quot;test&quot;';
  const expected = '<b>bold</b> & "test"';
  assert.equal(unescapeHtml(input), expected);
});

test("sanitizeInput trims strings and removes null bytes", () => {
  const input = "  hello \0 world  ";
  assert.equal(sanitizeInput(input), "hello  world");
});

test("sanitizeInput protects against prototype pollution", () => {
  const input = JSON.parse('{"__proto__": {"polluted": true}, "normal": "value"}');
  const sanitized: any = sanitizeInput(input);
  
  assert.equal(sanitized.normal, "value");
  assert.equal(sanitized.__proto__, undefined);
  assert.equal(({} as any).polluted, undefined);
});

test("sanitizeInput recurses into arrays and objects", () => {
  const input = {
    nested: {
      tag: "<b>text</b>"
    },
    list: ["<i>item</i>", 123]
  };
  
  const expected = {
    nested: {
      tag: "&lt;b&gt;text&lt;&#x2F;b&gt;"
    },
    list: ["&lt;i&gt;item&lt;&#x2F;i&gt;", 123]
  };
  
  const sanitized = sanitizeInput(input);
  assert.deepEqual(JSON.parse(JSON.stringify(sanitized)), expected);
});
