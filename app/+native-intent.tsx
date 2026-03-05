export function redirectSystemPath({
  path,
  initial,
}: { path: string; initial: boolean }) {
  if (!path) return "/";

  // Preserve deep links like merokitab://reset-password?token=123456
  try {
    if (path.includes("://")) {
      const parsed = new URL(path);
      const normalizedPath = parsed.pathname?.startsWith("/--/")
        ? parsed.pathname.replace("/--", "")
        : parsed.pathname || "/";
      return `${normalizedPath}${parsed.search || ""}`;
    }
  } catch {
    // Fall back to plain path normalization.
  }

  const cleaned = path.startsWith("/--/") ? path.replace("/--", "") : path;
  if (cleaned.startsWith("/")) return cleaned;
  return `/${cleaned}`;
}
