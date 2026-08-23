import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeResponse } from "../server/utils/response.ts";

test("sanitizeResponse HTML escaping", () => {
    assert.strictEqual(sanitizeResponse("<script>alert(1)</script>"), "&lt;script&gt;alert(1)&lt;&#x2F;script&gt;");
    assert.strictEqual(sanitizeResponse("Safe string"), "Safe string");
});

test("sanitizeResponse recursive objects", () => {
    const input = {
        user: { name: "<b>Admin</b>" },
        items: [
            { title: "<i>Book</i>", price: 500 }
        ]
    };
    const expected = {
        user: { name: "&lt;b&gt;Admin&lt;&#x2F;b&gt;" },
        items: [
            { title: "&lt;i&gt;Book&lt;&#x2F;i&gt;", price: 500 }
        ]
    };
    assert.deepEqual(sanitizeResponse(input), expected);
});

test("sanitizeResponse handles null/undefined", () => {
    assert.strictEqual(sanitizeResponse(null), null);
    assert.strictEqual(sanitizeResponse(undefined), undefined);
});
