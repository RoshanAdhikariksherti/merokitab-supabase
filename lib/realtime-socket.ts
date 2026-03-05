import { io, type Socket } from "socket.io-client";
import { getApiUrl } from "@/lib/query-client";

export type RealtimePayload = {
  type?: string;
  [key: string]: unknown;
};

export function createRealtimeSocket(options: {
  token: string;
  onEvent: (payload: RealtimePayload) => void;
  onConnect?: () => void;
  onDisconnect?: (reason: string) => void;
}) {
  const socket = io(getApiUrl(), {
    path: "/socket.io",
    transports: ["websocket", "polling"],
    autoConnect: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    withCredentials: true,
    auth: { token: options.token },
    query: { token: options.token },
  });

  socket.on("connect", () => {
    options.onConnect?.();
  });

  socket.on("disconnect", (reason) => {
    options.onDisconnect?.(String(reason || ""));
  });

  socket.on("realtime_event", (payload: RealtimePayload) => {
    options.onEvent(payload || {});
  });

  return socket as Socket;
}
