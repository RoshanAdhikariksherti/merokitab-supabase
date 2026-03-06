const OAUTH_QUERY_KEYS = new Set([
  "code",
  "id_token",
  "access_token",
  "state",
  "error",
  "error_description",
]);

function hasOauthParams(searchParams: URLSearchParams) {
  for (const key of OAUTH_QUERY_KEYS) {
    if (searchParams.has(key)) return true;
  }
  return false;
}

function normalizePathname(pathname: string) {
  const decoded = (() => {
    try {
      return decodeURIComponent(pathname);
    } catch {
      return pathname;
    }
  })();

  const withoutExpoGoPrefix = decoded
    .replace(/^\/--(?:\/|$)/, "/")
    .replace(/^--(?:\/|$)/, "/");
  const collapsed = withoutExpoGoPrefix.replace(/\/{2,}/g, "/");
  const withLeadingSlash = collapsed.startsWith("/") ? collapsed : `/${collapsed}`;
  if (withLeadingSlash.length > 1 && withLeadingSlash.endsWith("/")) {
    return withLeadingSlash.slice(0, -1);
  }
  return withLeadingSlash || "/";
}

function normalizeFromParts(pathname: string, queryString: string, hashString = "") {
  const normalizedPath = normalizePathname(pathname || "/");
  const normalizedPathLower = normalizedPath.toLowerCase();
  const query = queryString.replace(/^\?/, "");
  const hash = hashString.replace(/^#/, "");
  const mergedParams = new URLSearchParams(query);

  // Some OAuth providers return tokens in the hash fragment.
  // Merge hash params so callback detection and routing still work.
  if (hash && hash.includes("=")) {
    const hashParams = new URLSearchParams(hash);
    hashParams.forEach((value, key) => {
      if (!mergedParams.has(key)) mergedParams.set(key, value);
    });
  }

  const mergedQuery = mergedParams.toString();
  const search = mergedQuery ? `?${mergedQuery}` : "";
  const params = mergedParams;
  const oauthCallbackPath =
    normalizedPath === "/" ||
    normalizedPath === "/expo-auth-session" ||
    normalizedPath === "/+expo-auth-session" ||
    /^\/@[^/]+\/[^/]+$/.test(normalizedPath);
  const likelyOAuthPath =
    oauthCallbackPath ||
    normalizedPathLower.includes("oauth") ||
    normalizedPathLower.includes("auth-session");

  if (likelyOAuthPath && hasOauthParams(params)) {
    return `/oauthredirect${search}`;
  }

  // Avoid landing on the generic not-found page for callback base paths.
  // If callback params were stripped by the provider/browser, send user home.
  if (likelyOAuthPath) {
    return "/";
  }

  return `${normalizedPath}${search}`;
}

export function redirectSystemPath({
  path,
  initial,
}: { path: string; initial: boolean }) {
  if (!path) return "/";

  // `initial` is currently unused but kept for Expo Router API compatibility.
  void initial;

  try {
    if (path.includes("://")) {
      const parsed = new URL(path);
      if (parsed.hostname.toLowerCase() === "auth.expo.io" && parsed.searchParams.has("returnUrl")) {
        return redirectSystemPath({
          path: parsed.searchParams.get("returnUrl") || "",
          initial,
        });
      }
      return normalizeFromParts(parsed.pathname || "/", parsed.search || "", parsed.hash || "");
    }
  } catch {
    // Fall through to non-URL normalization.
  }

  const [rawPathAndQuery = "/", rawHash = ""] = path.split("#");
  const [rawPath = "/", rawQuery = ""] = rawPathAndQuery.split("?");
  return normalizeFromParts(rawPath, rawQuery, rawHash);
}
