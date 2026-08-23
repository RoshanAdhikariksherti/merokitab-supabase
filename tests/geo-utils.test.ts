import test from "node:test";
import assert from "node:assert/strict";
import { getDistance, hasValidCoordinates } from "../server/routes/helpers.ts";

test("getDistance calculation", () => {
    // Kathmandu (27.7172, 85.3240) to Lalitpur (27.6644, 85.3188)
    const lat1 = 27.7172, lon1 = 85.3240;
    const lat2 = 27.6644, lon2 = 85.3188;
    const dist = getDistance(lat1, lon1, lat2, lon2);
    
    // Roughly 5.9km
    assert.ok(dist >= 5.5 && dist <= 6.5, `Distance should be around 5.9km, got ${dist}`);
});

test("getDistance same point", () => {
    assert.equal(getDistance(27.7, 85.3, 27.7, 85.3), 0);
});

test("hasValidCoordinates boundaries", () => {
    assert.equal(hasValidCoordinates(27, 85), true);
    assert.equal(hasValidCoordinates(0, 0), false, "0,0 should be invalid as it's likely a default");
    assert.equal(hasValidCoordinates(91, 181), false);
    assert.equal(hasValidCoordinates(-91, -181), false);
    assert.equal(hasValidCoordinates(NaN, 85), false);
});
