import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Notification preferences.
 *
 * The three switches in Settings used to be component state only: they never persisted and no
 * delivery path read them, so turning notifications off changed nothing. They now round-trip
 * through storage and gate system-notification scheduling in AppContext.
 */
export const NOTIFICATION_PREFS_KEY = "mk_notification_prefs_v1";

export type NotificationPrefs = {
  /** Master switch for system notifications. */
  all: boolean;
  /** Order/payment notifications. */
  orders: boolean;
  /** Chat/message notifications. */
  chats: boolean;
};

export type NotificationKind = "order" | "chat" | "promo" | "system";

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  all: true,
  orders: true,
  chats: true,
};

export function coerceNotificationPrefs(raw: unknown): NotificationPrefs {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    all: typeof source.all === "boolean" ? source.all : DEFAULT_NOTIFICATION_PREFS.all,
    orders: typeof source.orders === "boolean" ? source.orders : DEFAULT_NOTIFICATION_PREFS.orders,
    chats: typeof source.chats === "boolean" ? source.chats : DEFAULT_NOTIFICATION_PREFS.chats,
  };
}

export async function readNotificationPrefs(): Promise<NotificationPrefs> {
  try {
    const raw = await AsyncStorage.getItem(NOTIFICATION_PREFS_KEY);
    if (!raw) return { ...DEFAULT_NOTIFICATION_PREFS };
    return coerceNotificationPrefs(JSON.parse(raw));
  } catch {
    // Corrupt storage must never block the app or mute notifications silently.
    return { ...DEFAULT_NOTIFICATION_PREFS };
  }
}

export async function writeNotificationPrefs(
  prefs: Partial<NotificationPrefs>,
): Promise<NotificationPrefs> {
  const current = await readNotificationPrefs();
  const next = coerceNotificationPrefs({ ...current, ...prefs });
  try {
    await AsyncStorage.setItem(NOTIFICATION_PREFS_KEY, JSON.stringify(next));
  } catch {
    // Best effort: the in-memory value still drives this session.
  }
  return next;
}

/**
 * Whether a system notification of this kind should be raised. The in-app notification list is
 * always updated so nothing is lost; only the OS-level banner/sound is suppressed.
 */
export function shouldDeliverSystemNotification(
  prefs: NotificationPrefs | null | undefined,
  kind: NotificationKind,
): boolean {
  const resolved = coerceNotificationPrefs(prefs ?? DEFAULT_NOTIFICATION_PREFS);
  if (!resolved.all) return false;
  if (kind === "order") return resolved.orders;
  if (kind === "chat") return resolved.chats;
  return true;
}
