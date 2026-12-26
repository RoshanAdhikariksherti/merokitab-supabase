export type ProfileTab = "listings" | "favorites" | "orders" | "messages";

export type ProfileRefreshFns = {
  refreshProfile: () => Promise<unknown>;
  refreshBooks: () => Promise<unknown>;
  refreshMyBooks?: () => Promise<unknown>;
  refreshFavorites: () => Promise<unknown>;
  refreshOrders: () => Promise<unknown>;
  refreshChats: () => Promise<unknown>;
};

/**
 * Reload whatever the given profile tab shows (plus the header when signed in). Shared by
 * pull-to-refresh and focus-refresh, so both paths dispatch to the same per-tab loaders.
 * Each refresh fn is expected to swallow its own errors; refreshProfile is additionally guarded
 * because it throws when there is no session.
 */
export async function refreshForActiveTab(
  tab: ProfileTab,
  isLoggedIn: boolean,
  fns: ProfileRefreshFns,
): Promise<void> {
  const tasks: Promise<unknown>[] = [];
  if (isLoggedIn) tasks.push(Promise.resolve(fns.refreshProfile()).catch(() => {}));
  if (tab === "listings") {
    tasks.push(fns.refreshBooks());
    if (fns.refreshMyBooks) tasks.push(fns.refreshMyBooks());
  } else if (tab === "favorites") tasks.push(Promise.allSettled([fns.refreshFavorites(), fns.refreshBooks()]));
  else if (tab === "orders") tasks.push(fns.refreshOrders());
  else if (tab === "messages") tasks.push(fns.refreshChats());
  await Promise.allSettled(tasks);
}
