import type { Book } from "@/context/types";

/**
 * Pure catalog paging helpers.
 *
 * Kept free of React and Supabase so the merge rules — the part that decides whether a scroll
 * triggers a re-render and whether another page may be fetched — are unit tested directly.
 */

export type CatalogPageState = {
  /** How many listings are loaded once this page is folded in. */
  loadedAfter: number;
  /** Total listings reported by the server, or the loaded count when the server omits it. */
  total: number;
  /** Whether another page can still be fetched. */
  hasMore: boolean;
};

export function computeCatalogPageState(options: {
  incomingCount: number;
  addedCount: number;
  loadedCount: number;
  reportedTotal: number;
  pageSize: number;
  maxLoaded: number;
  reset: boolean;
}): CatalogPageState {
  const { incomingCount, addedCount, loadedCount, reportedTotal, pageSize, maxLoaded, reset } = options;
  const baseLoaded = reset ? 0 : loadedCount;
  const loadedAfter = baseLoaded + addedCount;
  const total = Number.isFinite(reportedTotal) && reportedTotal > 0 ? reportedTotal : loadedAfter;
  const hasMore =
    incomingCount >= pageSize &&
    loadedAfter < maxLoaded &&
    loadedAfter < total;
  return { loadedAfter, total, hasMore };
}

/** How many listings in a page are not already loaded. */
export function countNewListings(existingIds: Set<string>, incoming: Book[]): number {
  let added = 0;
  for (const book of incoming) {
    if (!existingIds.has(book.id)) added += 1;
  }
  return added;
}

/**
 * Folds a page into the current list.
 * Reset keeps the identity of unchanged rows so memoized cards do not re-render; append only
 * adds listings that are not already present.
 */
export function foldCatalogPage(
  previous: Book[],
  incoming: Book[],
  reset: boolean,
  isSameBook: (left: Book, right: Book) => boolean,
): Book[] {
  if (reset) {
    const previousById = new Map(previous.map((book) => [book.id, book]));
    let changed = previous.length !== incoming.length;
    const next = incoming.map((book, index) => {
      if (previous[index]?.id !== book.id) changed = true;
      const existing = previousById.get(book.id);
      if (!existing) {
        changed = true;
        return book;
      }
      if (isSameBook(existing, book)) return existing;
      changed = true;
      return book;
    });
    return changed ? next : previous;
  }

  const present = new Set(previous.map((book) => book.id));
  const additions = incoming.filter((book) => !present.has(book.id));
  return additions.length > 0 ? [...previous, ...additions] : previous;
}
