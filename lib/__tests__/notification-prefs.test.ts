import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  DEFAULT_NOTIFICATION_PREFS,
  NOTIFICATION_PREFS_KEY,
  coerceNotificationPrefs,
  readNotificationPrefs,
  shouldDeliverSystemNotification,
  writeNotificationPrefs,
} from "@/lib/notification-prefs";

describe("notification preferences", () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it("defaults to everything enabled when nothing is stored", async () => {
    await expect(readNotificationPrefs()).resolves.toEqual(DEFAULT_NOTIFICATION_PREFS);
  });

  it("persists a toggle and reads it back", async () => {
    await writeNotificationPrefs({ chats: false });
    const stored = JSON.parse((await AsyncStorage.getItem(NOTIFICATION_PREFS_KEY)) as string);
    expect(stored.chats).toBe(false);
    await expect(readNotificationPrefs()).resolves.toEqual({ ...DEFAULT_NOTIFICATION_PREFS, chats: false });
  });

  it("keeps other values when one is patched", async () => {
    await writeNotificationPrefs({ orders: false });
    const next = await writeNotificationPrefs({ chats: false });
    expect(next).toEqual({ all: true, orders: false, chats: false });
  });

  it("recovers from corrupt storage", async () => {
    await AsyncStorage.setItem(NOTIFICATION_PREFS_KEY, "{oops");
    await expect(readNotificationPrefs()).resolves.toEqual(DEFAULT_NOTIFICATION_PREFS);
  });

  it("ignores non-boolean values", () => {
    expect(coerceNotificationPrefs({ all: "no", orders: 0, chats: null })).toEqual(DEFAULT_NOTIFICATION_PREFS);
  });

  it("suppresses only the kinds the user turned off", () => {
    const prefs = { all: true, orders: false, chats: true };
    expect(shouldDeliverSystemNotification(prefs, "order")).toBe(false);
    expect(shouldDeliverSystemNotification(prefs, "chat")).toBe(true);
    expect(shouldDeliverSystemNotification(prefs, "promo")).toBe(true);
  });

  it("suppresses everything when the master switch is off", () => {
    const prefs = { all: false, orders: true, chats: true };
    for (const kind of ["order", "chat", "promo", "system"] as const) {
      expect(shouldDeliverSystemNotification(prefs, kind)).toBe(false);
    }
  });

  it("treats missing preferences as enabled", () => {
    expect(shouldDeliverSystemNotification(null, "chat")).toBe(true);
  });
});
