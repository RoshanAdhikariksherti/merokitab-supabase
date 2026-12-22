import AsyncStorage from "@react-native-async-storage/async-storage";
import { awardEarningPoints, donatePoints, getWalletData } from "@/lib/wallet-points";

describe("wallet points mutation serialisation", () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it("does not lose points when two awards run concurrently", async () => {
    await Promise.all([
      awardEarningPoints({ points: 10, source: "Ad A" }),
      awardEarningPoints({ points: 20, source: "Ad B" }),
    ]);

    const wallet = await getWalletData();
    expect(wallet.availablePoints).toBe(30);
    expect(wallet.totalEarningPoints).toBe(30);
    expect(wallet.earningHistory).toHaveLength(2);
  });

  it("keeps awards and donations consistent when they overlap", async () => {
    await awardEarningPoints({ points: 10, source: "Ad" });
    await Promise.all([
      awardEarningPoints({ points: 5, source: "Ad 2" }),
      donatePoints({ points: 4, recipient: "Fund" }),
    ]);

    const wallet = await getWalletData();
    expect(wallet.availablePoints).toBe(11);
    expect(wallet.totalDonatedPoints).toBe(4);
    expect(wallet.donationHistory).toHaveLength(1);
  });

  it("rejects a donation larger than the balance without corrupting the ledger", async () => {
    await awardEarningPoints({ points: 10, source: "Ad" });
    await expect(donatePoints({ points: 50, recipient: "Fund" })).rejects.toThrow("Not enough points.");

    const wallet = await getWalletData();
    expect(wallet.availablePoints).toBe(10);
    expect(wallet.donationHistory).toHaveLength(0);
  });

  it("ignores a non-positive award", async () => {
    await expect(awardEarningPoints({ points: 0, source: "none" })).resolves.toBeNull();
    const wallet = await getWalletData();
    expect(wallet.availablePoints).toBe(0);
  });
});
