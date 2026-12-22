import AsyncStorage from "@react-native-async-storage/async-storage";

const WALLET_STORAGE_KEY = "mk_wallet_points_v1";

/**
 * Both mutators do read-modify-write on the same storage key. Two overlapping calls (a rewarded
 * ad finishing while a donation is saving, or a double tap) used to read the same balance and let
 * the last write win — the earlier points or donation silently disappeared. Every mutation is now
 * serialised through one promise chain.
 */
let mutationQueue: Promise<unknown> = Promise.resolve();

function enqueueMutation<T>(operation: () => Promise<T>): Promise<T> {
  const next = mutationQueue.then(operation, operation);
  // Keep the chain alive after a rejection so one failed mutation cannot stall later ones.
  mutationQueue = next.catch(() => undefined);
  return next;
}

export type WalletEarningEntry = {
  id: string;
  createdAt: string;
  points: number;
  source: string;
  note?: string;
};

export type WalletDonationEntry = {
  id: string;
  createdAt: string;
  pointsUsed: number;
  recipient: string;
  note?: string;
};

export type WalletData = {
  totalEarningPoints: number;
  availablePoints: number;
  totalDonatedPoints: number;
  earningHistory: WalletEarningEntry[];
  donationHistory: WalletDonationEntry[];
};

function nowIso() {
  return new Date().toISOString();
}

function uid(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function defaultWalletData(): WalletData {
  return {
    totalEarningPoints: 0,
    availablePoints: 0,
    totalDonatedPoints: 0,
    earningHistory: [],
    donationHistory: [],
  };
}

async function saveWalletData(data: WalletData) {
  await AsyncStorage.setItem(WALLET_STORAGE_KEY, JSON.stringify(data));
}

export async function getWalletData(): Promise<WalletData> {
  try {
    const raw = await AsyncStorage.getItem(WALLET_STORAGE_KEY);
    if (!raw) return defaultWalletData();
    const parsed = JSON.parse(raw) as Partial<WalletData>;
    const next = defaultWalletData();
    return {
      ...next,
      ...parsed,
      earningHistory: Array.isArray(parsed.earningHistory) ? parsed.earningHistory : [],
      donationHistory: Array.isArray(parsed.donationHistory) ? parsed.donationHistory : [],
      totalEarningPoints: Number(parsed.totalEarningPoints || 0),
      availablePoints: Number(parsed.availablePoints || 0),
      totalDonatedPoints: Number(parsed.totalDonatedPoints || 0),
    };
  } catch {
    return defaultWalletData();
  }
}

export async function awardEarningPoints(input: {
  points: number;
  source: string;
  note?: string;
}) {
  const points = Math.floor(Number(input.points || 0));
  if (points <= 0) return null;

  return enqueueMutation(async () => {
    const wallet = await getWalletData();
    const entry: WalletEarningEntry = {
      id: uid("earn"),
      createdAt: nowIso(),
      points,
      source: input.source.trim() || "Rewarded Ad",
      note: input.note?.trim() || undefined,
    };

    const next: WalletData = {
      ...wallet,
      totalEarningPoints: wallet.totalEarningPoints + points,
      availablePoints: wallet.availablePoints + points,
      earningHistory: [entry, ...wallet.earningHistory].slice(0, 300),
    };

    await saveWalletData(next);
    return entry;
  });
}

export async function donatePoints(input: {
  points: number;
  recipient?: string;
  note?: string;
}) {
  const points = Math.floor(Number(input.points || 0));
  if (points <= 0) throw new Error("Enter valid points to donate.");

  return enqueueMutation(async () => {
    const wallet = await getWalletData();
    if (points > wallet.availablePoints) throw new Error("Not enough points.");

    const entry: WalletDonationEntry = {
      id: uid("donate"),
      createdAt: nowIso(),
      pointsUsed: points,
      recipient: (input.recipient || "Book Support Fund").trim(),
      note: input.note?.trim() || undefined,
    };

    const next: WalletData = {
      ...wallet,
      availablePoints: wallet.availablePoints - points,
      totalDonatedPoints: wallet.totalDonatedPoints + points,
      donationHistory: [entry, ...wallet.donationHistory].slice(0, 300),
    };
    await saveWalletData(next);
    return entry;
  });
}
