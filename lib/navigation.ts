import { router } from "expo-router";

type Href = Parameters<typeof router.replace>[0];

/**
 * Go back safely across the whole app.
 *
 * A bare `router.back()` on a screen that has no history to pop — a deep link, a web refresh, or a
 * route opened as the first/only entry — does nothing and logs:
 *   "The action 'GO_BACK' was not handled by any navigator".
 * This helper only pops when there is something to pop, otherwise it replaces to a sensible
 * fallback route so the user always lands somewhere valid.
 *
 * @param fallback route to use when there is no history (defaults to the app home "/").
 */
export function safeBack(fallback: Href = "/"): void {
  if (router.canGoBack()) {
    router.back();
    return;
  }
  if (__DEV__) {
    console.warn(`[Navigation] No history to go back — falling back to ${JSON.stringify(fallback)}`);
  }
  router.replace(fallback);
}
