import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Book } from "@/context/types";

/**
 * Discovery ranking used by Home and Browse.
 *
 * Everything here is pure except the interest-profile persistence, so the ordering rules that
 * decide what a user sees are directly unit-testable:
 *   - proximity bands (≤2 km, ≤5 km, ≤10 km, beyond/unknown) so a nearby listing always wins
 *     over a far one, with distance as the tie-breaker inside a band,
 *   - interest matches seeded from the profile form (university / course / interests / hobbies)
 *     and reinforced by real behaviour (views, favourites, searches),
 *   - recency, so a brand-new listing from a far seller still surfaces in "latest",
 *   - top sellers by active listings and freshness.
 */

export const NEAR_BAND_KM = 2;
export const MID_BAND_KM = 5;
export const FAR_BAND_KM = 10;

export type DistanceBand = 1 | 2 | 3 | 4;

export function distanceBand(distanceKm?: number | null): DistanceBand {
  if (typeof distanceKm !== "number" || !Number.isFinite(distanceKm) || distanceKm < 0) return 4;
  if (distanceKm <= NEAR_BAND_KM) return 1;
  if (distanceKm <= MID_BAND_KM) return 2;
  if (distanceKm <= FAR_BAND_KM) return 3;
  return 4;
}

const BAND_SCORE: Record<DistanceBand, number> = { 1: 40, 2: 26, 3: 12, 4: 0 };

export type InterestProfile = {
  categories: Record<string, number>;
  keywords: Record<string, number>;
  updatedAt: number;
};

export const EMPTY_INTEREST_PROFILE: InterestProfile = {
  categories: {},
  keywords: {},
  updatedAt: 0,
};

export const INTEREST_PROFILE_KEY = "mk_interest_profile_v1";
const MAX_CATEGORIES = 20;
const MAX_KEYWORDS = 60;
const MAX_WEIGHT = 25;

const STOP_WORDS = new Set([
  "a", "an", "and", "the", "for", "with", "book", "books", "of", "in", "on", "to", "my", "me",
  "is", "it", "this", "that", "by", "at", "from", "new", "used", "good", "pdf",
]);

export function tokenize(text: string): string[] {
  return String(text || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token))
    .slice(0, 12);
}

function clampWeight(value: number): number {
  return Math.max(1, Math.min(MAX_WEIGHT, Math.round(value)));
}

function bump(map: Record<string, number>, key: string, weight: number) {
  const normalized = key.trim().toLowerCase();
  if (!normalized) return;
  map[normalized] = clampWeight((map[normalized] || 0) + weight);
}

function limitMap(map: Record<string, number>, max: number): Record<string, number> {
  return Object.entries(map)
    .sort((left, right) => right[1] - left[1])
    .slice(0, max)
    .reduce<Record<string, number>>((acc, [key, value]) => {
      acc[key] = value;
      return acc;
    }, {});
}

type Extras = {
  interests?: unknown;
  hobbies?: unknown;
  university?: unknown;
  customUniversity?: unknown;
  school?: unknown;
  course?: unknown;
  faculty?: unknown;
};

function asTextList(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  if (typeof value === "string" && value.trim()) return value.split(",").map((part) => part.trim());
  return [];
}

/** Seeds an interest profile from the profile-form extras (interests, hobbies, university, course). */
export function profileFromExtras(extras: Extras | null | undefined): InterestProfile {
  const profile: InterestProfile = { categories: {}, keywords: {}, updatedAt: Date.now() };
  if (!extras) return profile;

  for (const interest of [...asTextList(extras.interests), ...asTextList(extras.hobbies)]) {
    bump(profile.categories, interest, 4);
    for (const token of tokenize(interest)) bump(profile.keywords, token, 2);
  }
  for (const academic of [
    ...asTextList(extras.course),
    ...asTextList(extras.faculty),
    ...asTextList(extras.university),
    ...asTextList(extras.customUniversity),
    ...asTextList(extras.school),
  ]) {
    for (const token of tokenize(academic)) bump(profile.keywords, token, 3);
  }

  profile.categories = limitMap(profile.categories, MAX_CATEGORIES);
  profile.keywords = limitMap(profile.keywords, MAX_KEYWORDS);
  return profile;
}

export function coerceInterestProfile(raw: unknown): InterestProfile {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const toRecord = (value: unknown): Record<string, number> => {
    if (!value || typeof value !== "object") return {};
    const out: Record<string, number> = {};
    for (const [key, weight] of Object.entries(value as Record<string, unknown>)) {
      const numeric = Number(weight);
      if (typeof key === "string" && key.trim() && Number.isFinite(numeric) && numeric > 0) {
        out[key.trim().toLowerCase()] = clampWeight(numeric);
      }
    }
    return out;
  };
  return {
    categories: limitMap(toRecord(source.categories), MAX_CATEGORIES),
    keywords: limitMap(toRecord(source.keywords), MAX_KEYWORDS),
    updatedAt: Number(source.updatedAt) || 0,
  };
}

export async function readInterestProfile(): Promise<InterestProfile> {
  try {
    const raw = await AsyncStorage.getItem(INTEREST_PROFILE_KEY);
    if (!raw) return { ...EMPTY_INTEREST_PROFILE };
    return coerceInterestProfile(JSON.parse(raw));
  } catch {
    return { ...EMPTY_INTEREST_PROFILE };
  }
}

export type InterestSignal = {
  categories?: string[];
  keywords?: string[];
  weight?: number;
};

/** Merges one behavioural signal into the stored profile (bounded, best effort). */
export async function recordInterestSignal(signal: InterestSignal): Promise<InterestProfile> {
  const current = await readInterestProfile();
  const weight = signal.weight && signal.weight > 0 ? signal.weight : 1;
  const next: InterestProfile = {
    categories: { ...current.categories },
    keywords: { ...current.keywords },
    updatedAt: Date.now(),
  };
  for (const category of signal.categories || []) bump(next.categories, category, weight);
  for (const keyword of signal.keywords || []) {
    for (const token of tokenize(keyword)) bump(next.keywords, token, weight);
  }
  next.categories = limitMap(next.categories, MAX_CATEGORIES);
  next.keywords = limitMap(next.keywords, MAX_KEYWORDS);
  try {
    await AsyncStorage.setItem(INTEREST_PROFILE_KEY, JSON.stringify(next));
  } catch {
    // Best effort: the in-memory value still ranks this session.
  }
  return next;
}

export async function mergeInterestProfiles(
  seed: InterestProfile,
  behaviour: InterestProfile,
): Promise<InterestProfile> {
  const merged: InterestProfile = {
    categories: { ...seed.categories },
    keywords: { ...seed.keywords },
    updatedAt: Math.max(seed.updatedAt, behaviour.updatedAt),
  };
  for (const [category, weight] of Object.entries(behaviour.categories)) {
    bump(merged.categories, category, weight);
  }
  for (const [keyword, weight] of Object.entries(behaviour.keywords)) {
    bump(merged.keywords, keyword, weight);
  }
  return {
    categories: limitMap(merged.categories, MAX_CATEGORIES),
    keywords: limitMap(merged.keywords, MAX_KEYWORDS),
    updatedAt: merged.updatedAt,
  };
}

export type ScoreContext = {
  profile?: InterestProfile | null;
  nowMs?: number;
};

function daysSince(iso: string, nowMs: number): number {
  const parsed = Date.parse(iso || "");
  if (!Number.isFinite(parsed)) return 365;
  return Math.max(0, (nowMs - parsed) / 86_400_000);
}

/** Higher is better. Deterministic for a given book + profile + clock. */
export function scoreBook(book: Book, context: ScoreContext = {}): number {
  const nowMs = context.nowMs ?? Date.now();
  const profile = context.profile ?? EMPTY_INTEREST_PROFILE;
  const band = distanceBand(book.distance);

  let score = BAND_SCORE[band];

  const categories = Array.isArray(book.categories) && book.categories.length
    ? book.categories
    : [book.category];
  for (const category of categories) {
    const weight = profile.categories[String(category || "").toLowerCase()] || 0;
    score += weight * 6;
  }

  const haystack = [book.title, book.author, book.description]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  for (const [keyword, weight] of Object.entries(profile.keywords)) {
    if (keyword && haystack.includes(keyword)) score += weight * 4;
  }

  // Freshness: a listing from today adds up to 20, older than three weeks adds nothing.
  const age = daysSince(book.createdAt, nowMs);
  score += Math.max(0, 20 - age);

  if (book.negotiable) score += 1;
  if (book.sellerAvatar) score += 1;
  return score;
}

export type RankMode = "recommended" | "near" | "latest";

export function rankBooks(
  books: Book[],
  mode: RankMode,
  context: ScoreContext = {},
): Book[] {
  const nowMs = context.nowMs ?? Date.now();
  const decorated = books.map((book, index) => ({
    book,
    index,
    score: mode === "recommended" ? scoreBook(book, { ...context, nowMs }) : 0,
    band: distanceBand(book.distance),
    createdAt: Date.parse(book.createdAt || "") || 0,
  }));

  decorated.sort((left, right) => {
    if (mode === "latest") {
      if (right.createdAt !== left.createdAt) return right.createdAt - left.createdAt;
      return left.index - right.index;
    }
    if (mode === "near") {
      if (left.band !== right.band) return left.band - right.band;
      const dl = left.book.distance ?? Number.POSITIVE_INFINITY;
      const dr = right.book.distance ?? Number.POSITIVE_INFINITY;
      if (dl !== dr) return dl - dr;
      if (right.createdAt !== left.createdAt) return right.createdAt - left.createdAt;
      return left.index - right.index;
    }
    if (right.score !== left.score) return right.score - left.score;
    return left.index - right.index;
  });

  return decorated.map((entry) => entry.book);
}

/**
 * Nearest listings for the "Near You" rail.
 * Prefers ≤5 km; when nobody nearby has listed anything it falls back to the nearest known
 * listings, and when no distances exist at all it returns the newest uploads.
 */
export function pickNearby(books: Book[], limit = 8): { books: Book[]; usedFallback: boolean } {
  if (books.length === 0) return { books: [], usedFallback: false };

  const withDistance = books.filter(
    (book) => typeof book.distance === "number" && Number.isFinite(book.distance) && (book.distance as number) >= 0,
  );
  const near = withDistance.filter((book) => (book.distance as number) <= MID_BAND_KM);
  if (near.length > 0) {
    return { books: rankBooks(near, "near").slice(0, limit), usedFallback: false };
  }
  if (withDistance.length > 0) {
    return { books: rankBooks(withDistance, "near").slice(0, limit), usedFallback: true };
  }
  return { books: rankBooks(books, "latest").slice(0, limit), usedFallback: true };
}

export type SellerSummary = {
  key: string;
  name: string;
  location: string;
  avatar?: string;
  listings: number;
  minDistance?: number;
  band: DistanceBand;
  score: number;
};

/** Aggregates listings per seller and ranks them for the "Top Sellers" rail. */
export function pickTopSellers(
  books: Book[],
  options: { limit?: number; minListings?: number; selfIds?: string[] } = {},
): SellerSummary[] {
  const limit = options.limit ?? 6;
  const minListings = options.minListings ?? 2;
  const selfIds = new Set((options.selfIds || []).map((id) => String(id || "").trim()).filter(Boolean));

  const bySeller = new Map<string, SellerSummary>();
  for (const book of books) {
    const sellerKey = String(book.sellerPhone || "").trim() || String(book.sellerName || "").trim().toLowerCase();
    if (!sellerKey || selfIds.has(sellerKey)) continue;
    const distance = typeof book.distance === "number" && Number.isFinite(book.distance) ? book.distance : undefined;

    const existing = bySeller.get(sellerKey);
    if (!existing) {
      bySeller.set(sellerKey, {
        key: sellerKey,
        name: String(book.sellerName || "Seller").trim() || "Seller",
        location: String(book.sellerLocation || "").trim(),
        avatar: book.sellerAvatar ? String(book.sellerAvatar) : undefined,
        listings: 1,
        minDistance: distance,
        band: distanceBand(distance),
        score: 0,
      });
      continue;
    }
    existing.listings += 1;
    if (distance !== undefined && (existing.minDistance === undefined || distance < existing.minDistance)) {
      existing.minDistance = distance;
      existing.band = distanceBand(distance);
    }
    if (!existing.avatar && book.sellerAvatar) existing.avatar = String(book.sellerAvatar);
    if (!existing.location && book.sellerLocation) existing.location = String(book.sellerLocation);
  }

  const summaries = Array.from(bySeller.values()).filter((seller) => seller.listings >= minListings);
  // Volume dominates (a seller with more live listings is the better "top seller"); proximity is
  // only a tie-breaker-sized bonus, so a 3-listing seller always outranks a 2-listing one.
  const bandBonus: Record<DistanceBand, number> = { 1: 6, 2: 4, 3: 2, 4: 0 };
  for (const seller of summaries) {
    seller.score = seller.listings * 10 + bandBonus[seller.band];
  }
  summaries.sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score;
    if (left.band !== right.band) return left.band - right.band;
    return right.listings - left.listings;
  });
  return summaries.slice(0, limit);
}
