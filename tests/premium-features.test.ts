import test from "node:test";
import assert from "node:assert/strict";

/**
 * Mocking AsyncStorage for Node.js environment
 */
const mockStorage: Record<string, string> = {};
const AsyncStorage = {
  getItem: async (key: string) => mockStorage[key] || null,
  setItem: async (key: string, value: string) => { mockStorage[key] = value; },
  removeItem: async (key: string) => { delete mockStorage[key]; }
};

/**
 * Logic extracted from lib/premium-features.ts
 */

const PREMIUM_UNLOCKS_KEY = "mk_premium_feature_unlocks_v1";

async function loadUnlocks(): Promise<any> {
  try {
    const raw = await AsyncStorage.getItem(PREMIUM_UNLOCKS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed || {};
  } catch {
    return {};
  }
}

async function saveUnlocks(data: any) {
  await AsyncStorage.setItem(PREMIUM_UNLOCKS_KEY, JSON.stringify(data));
}

async function getPremiumUnlocks() {
  const unlocks = await loadUnlocks();
  const now = Date.now();
  const active: any = {};
  let changed = false;

  for (const [key, until] of Object.entries(unlocks)) {
    if (Number(until) > now) {
      active[key] = until;
    } else {
      changed = true;
    }
  }

  if (changed) await saveUnlocks(active);
  return active;
}

async function isPremiumFeatureActive(feature: string) {
  const unlocks = await getPremiumUnlocks();
  return Number(unlocks[feature] || 0) > Date.now();
}

async function unlockPremiumFeature(feature: string, durationMs: number) {
  const unlocks = await getPremiumUnlocks();
  const until = Date.now() + durationMs;
  unlocks[feature] = until;
  await saveUnlocks(unlocks);
  return until;
}

// Tests

test("unlockPremiumFeature & isPremiumFeatureActive", async () => {
    mockStorage[PREMIUM_UNLOCKS_KEY] = "";
    
    const feature = "edit_media_unlock";
    const duration = 1000 * 60; // 1 minute
    
    assert.ok(!(await isPremiumFeatureActive(feature)));
    
    await unlockPremiumFeature(feature, duration);
    assert.ok(await isPremiumFeatureActive(feature));
});

test("getPremiumUnlocks - expiration cleanup", async () => {
    const now = Date.now();
    const expired = now - 1000;
    const active = now + 10000;
    
    mockStorage[PREMIUM_UNLOCKS_KEY] = JSON.stringify({
        "expired_feat": expired,
        "active_feat": active
    });
    
    const unlocks = await getPremiumUnlocks();
    assert.ok(unlocks.active_feat);
    assert.ok(!unlocks.expired_feat);
    
    // Verify it was saved back to storage without the expired feature
    const saved = JSON.parse(mockStorage[PREMIUM_UNLOCKS_KEY]);
    assert.ok(!saved.expired_feat);
});
