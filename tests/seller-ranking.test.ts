import test from "node:test";
import assert from "node:assert/strict";
import { getSellerLevel } from "../server/routes/helpers.ts";

test("getSellerLevel tiers", () => {
    assert.deepEqual(getSellerLevel(0), { level: 1, name: "Seed", icon: "\u{1F331}", nextName: "Sapling", nextTarget: 8 }, "0 sales should be Seed");
    assert.deepEqual(getSellerLevel(7), { level: 1, name: "Seed", icon: "\u{1F331}", nextName: "Sapling", nextTarget: 8 }, "7 sales should still be Seed");
    assert.deepEqual(getSellerLevel(8), { level: 2, name: "Sapling", icon: "\u{1F33F}", nextName: "Tree", nextTarget: 25 }, "8 sales should be Sapling");
    assert.deepEqual(getSellerLevel(24), { level: 2, name: "Sapling", icon: "\u{1F33F}", nextName: "Tree", nextTarget: 25 }, "24 sales should still be Sapling");
    assert.deepEqual(getSellerLevel(25), { level: 3, name: "Tree", icon: "\u{1F332}", nextName: "Forest", nextTarget: 60 }, "25 sales should be Tree");
    assert.deepEqual(getSellerLevel(59), { level: 3, name: "Tree", icon: "\u{1F332}", nextName: "Forest", nextTarget: 60 }, "59 sales should still be Tree");
    assert.deepEqual(getSellerLevel(60), { level: 4, name: "Forest", icon: "\u{1F333}", nextName: "Camp", nextTarget: 120 }, "60 sales should be Forest");
    assert.deepEqual(getSellerLevel(119), { level: 4, name: "Forest", icon: "\u{1F333}", nextName: "Camp", nextTarget: 120 }, "119 sales should still be Forest");
    assert.deepEqual(getSellerLevel(120), { level: 5, name: "Camp", icon: "\u{1F3D5}\uFE0F", nextName: "Hotel", nextTarget: 250 }, "120 sales should be Camp");
    assert.deepEqual(getSellerLevel(249), { level: 5, name: "Camp", icon: "\u{1F3D5}\uFE0F", nextName: "Hotel", nextTarget: 250 }, "249 sales should still be Camp");
    assert.deepEqual(getSellerLevel(250), { level: 6, name: "Hotel", icon: "\u{1F3E8}", nextName: "Max", nextTarget: 999 }, "250 sales should be Hotel");
    assert.deepEqual(getSellerLevel(10000), { level: 6, name: "Hotel", icon: "\u{1F3E8}", nextName: "Max", nextTarget: 999 }, "Super seller should be Hotel");
});
