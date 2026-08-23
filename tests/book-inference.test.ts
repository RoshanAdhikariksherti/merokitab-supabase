import test from "node:test";
import assert from "node:assert/strict";
import { boolFromUnknown, toNumber } from "../server/routes/helpers.ts";

test("Book softcopy inference logic", () => {
    const inferIsSoftcopy = (input: { is_softcopy?: any, category?: string, categories?: string, title?: string, hasFile?: boolean }) => {
        const categories = (input.categories || "").split(",").map(c => c.trim()).filter(Boolean);
        if (input.category) categories.push(input.category);
        
        let isSoftcopy = boolFromUnknown(input.is_softcopy) || categories.includes("Softcopy") || !!input.hasFile;
        
        if (!isSoftcopy) {
            const hasSoftcopyHint = /softcopy|soft copy|pdf|digital|ebook/i.test(input.category || "") || /softcopy|soft copy|pdf|digital|ebook/i.test(input.categories || "");
            if (hasSoftcopyHint) isSoftcopy = true;
        }
        
        return isSoftcopy;
    };

    assert.strictEqual(inferIsSoftcopy({ category: "Fiction", title: "PDF Guide", hasFile: true }), true);
    assert.strictEqual(inferIsSoftcopy({ category: "Softcopy" }), true);
    assert.strictEqual(inferIsSoftcopy({ categories: "Drama, PDF" }), true);
    assert.strictEqual(inferIsSoftcopy({ category: "Fiction" }), false);
});

test("Softcopy price validation rules", () => {
    const validateSoftcopyPrice = (price: any) => {
        const p = toNumber(price, 1);
        const finalPrice = p <= 1 ? 1 : p;
        return finalPrice === 1 || (finalPrice >= 9 && finalPrice <= 29);
    };

    assert.strictEqual(validateSoftcopyPrice(1), true, "Free (Rs 1)");
    assert.strictEqual(validateSoftcopyPrice(15), true, "Valid range (9-29)");
    assert.strictEqual(validateSoftcopyPrice(5), false, "Invalid gap (2-8)");
    assert.strictEqual(validateSoftcopyPrice(50), false, "Too expensive for softcopy");
});
