# MeroKitab — Notification System Documentation

## 1. Multi-Tier Notification Architecture

MeroKitab uses a dual-tier notification pipeline combining **Firebase Cloud Messaging (FCM)** for background push notifications and **Supabase Realtime** for instant in-app alerts.

```
                    Database Event (New Message / Order Status Update)
                                            │
                    +-----------------------+-----------------------+
                    │                                               │
                    ▼                                               ▼
          In-App Realtime Stream                        Supabase Webhook Trigger
                    │                                               │
                    ▼                                               ▼
          [Supabase Realtime]                            [Edge Function / FCM]
                    │                                               │
                    ▼                                               ▼
         AppContext Unread Counter                     Apple APNs / Google FCM Push
                    │                                               │
                    ▼                                               ▼
        In-App Toast & Badges                         Device Lock Screen Banner
```

---

## 2. Notification Types & Priority

| Category | Type Key | Trigger | Deep Link Route |
|---|---|---|---|
| **Orders** | `order_update` | Order placed, confirmed, dispatched, or delivered | `/transactions?id={order_id}` |
| **Messages** | `chat_message` | Incoming buyer/seller chat message | `/chat/{chat_id}` |
| **Listing** | `price_drop` | Saved/favorited book drops in price | `/book/{book_id}` |
| **System** | `system_announcement` | System promotions, festival discounts | `/notifications` |

---

## 3. Device Token Registration (`lib/notification-routing.ts`)

```typescript
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { supabase } from "@/lib/supabase";

export async function registerForPushNotificationsAsync(userId: string) {
  if (Platform.OS === "web") return null;

  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;

  if (existingStatus !== "granted") {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }

  if (finalStatus !== "granted") return null;

  const tokenData = await Notifications.getExpoPushTokenAsync();
  const token = tokenData.data;

  // Save device push token to user profile
  await supabase
    .from("profiles")
    .update({ push_token: token, updated_at: new Date().toISOString() })
    .eq("id", userId);

  return token;
}
```

---

## 4. User Notification Preferences (`lib/notification-prefs.ts`)

Users can customize notification frequency in `app/settings.tsx`:
- `all`: Master toggle.
- `orders`: Order delivery updates.
- `chats`: Direct message alerts.

Preferences are persisted locally in `AsyncStorage` and synced with the backend profile, ensuring settings survive app reinstalls and updates.
