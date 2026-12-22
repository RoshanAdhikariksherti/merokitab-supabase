# MeroKitab — Supabase Realtime Documentation

## 1. Realtime Infrastructure Overview

MeroKitab uses **Supabase Realtime** over WebSockets to provide instantaneous buyer-seller chat messaging, live typing indicators, listing status updates, and notification broadcasts.

This completely replaces the legacy custom `Socket.io` node server with zero extra backend hosting costs.

---

## 2. Channel Architecture

| Channel Pattern | Subscription Type | Purpose | Security |
|---|---|---|---|
| `chat:{chat_id}` | Postgres Changes (`INSERT` on `messages`) | Delivers new chat messages and offers in real time | Guarded by RLS: user must be chat buyer or seller |
| `typing:{chat_id}` | Realtime Broadcast | Broadcasts ephemeral typing indicators (`{ user_id, is_typing }`) | Scoped to active chat thread |
| `notifications:{user_id}` | Postgres Changes (`INSERT` on `notifications`) | Increments unread badge count and pops in-app toast | Filtered by `user_id=eq.{user_id}` |
| `catalog-updates` | Postgres Changes (`INSERT`/`UPDATE` on `books`) | Live feed refresh when new books are listed nearby | Coalesced on client (8-second debounce) |

---

## 3. Client Implementation (`lib/realtime-chat.ts`)

```typescript
import { supabase } from "@/lib/supabase";
import type { RealtimeChannel } from "@supabase/supabase-js";

export function subscribeToChatMessages(
  chatId: string,
  onNewMessage: (msg: any) => void
): RealtimeChannel {
  return supabase
    .channel(`chat:${chatId}`)
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "messages",
        filter: `chat_id=eq.${chatId}`,
      },
      (payload) => {
        onNewMessage(payload.new);
      }
    )
    .subscribe();
}
```

---

## 4. Performance Optimizations & Coalescing

In mobile networks with fluctuating connectivity, rapid database updates can overwhelm device CPU and trigger infinite re-renders. MeroKitab implements strict realtime guards:

1. **Coalesced Catalog Refetching:**
   - Instead of re-fetching the 100-book catalog on every single book creation event, the app coalesces updates with an 8-second debounce timer (`context/AppContext.tsx`).
   - If the app is sent to background, realtime listeners are paused to preserve battery life and cellular data.
2. **Isolated Typing Animation (`TypingDotsText`):**
   - The typing ticker runs inside a dedicated isolated leaf component. This prevents the parent screen (containing the keyboard, chat input, and message history) from re-rendering every 350ms.
3. **Automatic Reconnection:**
   - Supabase client automatically reconnects WebSocket channels when device switches between Wi-Fi and mobile data.
