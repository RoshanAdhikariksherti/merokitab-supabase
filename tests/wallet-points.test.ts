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
 * Logic extracted from lib/wallet-points.ts
 */

const WALLET_STORAGE_KEY = "mk_wallet_points_v1";

function defaultWalletData() {
  return {
    totalEarningPoints: 0,
    availablePoints: 0,
    totalDonatedPoints: 0,
    earningHistory: [],
    donationHistory: [],
  };
}

async function getWalletData() {
  try {
    const raw = await AsyncStorage.getItem(WALLET_STORAGE_KEY);
    if (!raw) return defaultWalletData();
    const parsed = JSON.parse(raw);
    return { ...defaultWalletData(), ...parsed };
  } catch {
    return defaultWalletData();
  }
}

async function saveWalletData(data: any) {
  await AsyncStorage.setItem(WALLET_STORAGE_KEY, JSON.stringify(data));
}

async function awardEarningPoints(input: { points: number; source: string }) {
  const points = Math.floor(Number(input.points || 0));
  if (points <= 0) return null;

  const wallet = await getWalletData();
  const entry = {
    id: `earn-${Date.now()}`,
    createdAt: new Date().toISOString(),
    points,
    source: input.source || "Rewarded Ad",
  };

  const next = {
    ...wallet,
    totalEarningPoints: wallet.totalEarningPoints + points,
    availablePoints: wallet.availablePoints + points,
    earningHistory: [entry, ...wallet.earningHistory].slice(0, 300),
  };

  await saveWalletData(next);
  return entry;
}

async function donatePoints(input: { points: number; recipient?: string }) {
  const points = Math.floor(Number(input.points || 0));
  if (points <= 0) throw new Error("Enter valid points to donate.");

  const wallet = await getWalletData();
  if (points > wallet.availablePoints) throw new Error("Not enough points.");

  const entry = {
    id: `donate-${Date.now()}`,
    createdAt: new Date().toISOString(),
    pointsUsed: points,
    recipient: input.recipient || "Book Support Fund",
  };

  const next = {
    ...wallet,
    availablePoints: wallet.availablePoints - points,
    totalDonatedPoints: wallet.totalDonatedPoints + points,
    donationHistory: [entry, ...wallet.donationHistory].slice(0, 300),
  };
  await saveWalletData(next);
  return entry;
}

// Tests

test("awardEarningPoints - basic awarding", async () => {
    // Reset storage
    mockStorage[WALLET_STORAGE_KEY] = "";
    
    await awardEarningPoints({ points: 500, source: "App Install" });
    const wallet = await getWalletData();
    
    assert.strictEqual(wallet.availablePoints, 500);
    assert.strictEqual(wallet.totalEarningPoints, 500);
    assert.strictEqual(wallet.earningHistory.length, 1);
    assert.strictEqual(wallet.earningHistory[0].points, 500);
});

test("awardEarningPoints - accumulation", async () => {
    await awardEarningPoints({ points: 250, source: "Ad" });
    const wallet = await getWalletData();
    assert.strictEqual(wallet.availablePoints, 750);
});

test("donatePoints - successful donation", async () => {
    await donatePoints({ points: 300, recipient: "Charity" });
    const wallet = await getWalletData();
    assert.strictEqual(wallet.availablePoints, 450);
    assert.strictEqual(wallet.totalDonatedPoints, 300);
    assert.strictEqual(wallet.donationHistory.length, 1);
});

test("donatePoints - insufficient funds", async () => {
    try {
        await donatePoints({ points: 1000 });
        assert.fail("Should have thrown error");
    } catch (e: any) {
        assert.strictEqual(e.message, "Not enough points.");
    }
});
