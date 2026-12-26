/**
 * DRAFT — server-backed wallet POINTS. NOT imported anywhere yet.
 *
 * Drop-in replacement for lib/wallet-points.ts once the points-ledger migration
 * (supabase/migrations/20261220000040_points_ledger.sql) is APPLIED. It keeps the exact
 * same exported API (WalletData, getWalletData, awardEarningPoints, donatePoints) so the
 * app code and the existing unit tests (wallet.test.tsx / features.test.tsx mock this
 * module wholesale) need no changes — only the import path in app/wallet.tsx and
 * app/features.tsx is switched from "@/lib/wallet-points" to this file.
 *
 * SECURITY MODEL: the client never writes balances. All mutations are security-definer
 * RPCs that (a) require auth.uid(), (b) debit under an available >= p predicate lock, and
 * (c) append to points_ledger. A tampered client cannot mint or over-spend points.
 *
 * INTEGRATION NOTE: in the real merge, route these calls through the shared helpers in
 * lib/supabase-data.ts (rpc / rpcRead / withTimeout / errorMessage) instead of calling
 * supabase.rpc directly, so timeouts + transient-retry + error mapping stay consistent.
 * This draft uses supabase.rpc directly only to keep it self-contained and reviewable.
 */
import { supabase } from "@/lib/supabase";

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

function defaultWalletData(): WalletData {
  return {
    totalEarningPoints: 0,
    availablePoints: 0,
    totalDonatedPoints: 0,
    earningHistory: [],
    donationHistory: [],
  };
}

// Points are an authenticated, account-scoped feature (like notifications). When there is
// no session there is no server row, so reads return an empty wallet and mutations throw —
// the same "logged-out = no-op / guarded" contract the app already relies on.
async function requireSession(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session?.user?.id) throw new Error("Not signed in");
  return data.session.user.id;
}

export async function getWalletData(): Promise<WalletData> {
  try {
    await requireSession();
  } catch {
    return defaultWalletData();
  }
  const { data, error } = await supabase.rpc("mk_points_snapshot");
  if (error || !data) return defaultWalletData();
  const raw = data as Partial<WalletData>;
  return {
    totalEarningPoints: Number(raw.totalEarningPoints || 0),
    availablePoints: Number(raw.availablePoints || 0),
    totalDonatedPoints: Number(raw.totalDonatedPoints || 0),
    earningHistory: Array.isArray(raw.earningHistory) ? raw.earningHistory : [],
    donationHistory: Array.isArray(raw.donationHistory) ? raw.donationHistory : [],
  };
}

/**
 * Points are NEVER minted directly from client RPCs (mk_award_points is service_role-only).
 * When the server-backed points system goes live, rewarded ads should credit points via an
 * AdMob SSV callback or verified Edge Function that verifies the reward token and calls
 * mk_award_points(p_user_id, p_points, p_source, p_note, p_external_ref) using the service key.
 */
export async function awardEarningPoints(input: {
  points: number;
  source: string;
  note?: string;
  verificationToken?: string;
}): Promise<WalletEarningEntry | null> {
  const points = Math.floor(Number(input.points || 0));
  if (points <= 0) return null;

  await requireSession();
  const { data, error } = await supabase.functions.invoke<WalletEarningEntry>("rewards/award", {
    body: {
      points,
      source: input.source.trim() || "Rewarded Ad",
      note: input.note?.trim() || "",
      verificationToken: input.verificationToken || "",
    },
  });
  if (error) throw new Error(error.message);
  if (!data) return null;
  return data;
}

export async function donatePoints(input: {
  points: number;
  recipient?: string;
  note?: string;
}): Promise<WalletDonationEntry> {
  const points = Math.floor(Number(input.points || 0));
  if (points <= 0) throw new Error("Enter valid points to donate.");

  await requireSession();
  const { data, error } = await supabase.rpc("mk_donate_points", {
    p_points: points,
    p_recipient: (input.recipient || "Book Support Fund").trim(),
    p_note: input.note?.trim() || "",
  });
  if (error) {
    // Surface the server's business errors verbatim so the UI keeps its existing messages.
    if (/not enough points/i.test(error.message)) throw new Error("Not enough points.");
    throw new Error(error.message);
  }
  return data as WalletDonationEntry;
}
