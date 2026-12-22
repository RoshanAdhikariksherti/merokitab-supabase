import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";
import { installWebCrypto } from "@/lib/webcrypto-polyfill";
import { createChunkedStorage } from "@/lib/session-storage-chunks";

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";

// Native keeps sessions in the Keychain/Keystore. AsyncStorage is only ever used on web and in
// Expo Go, where SecureStore is unavailable.
const keyValueStore = {
  async get(key: string) {
    try {
      return await SecureStore.getItemAsync(key);
    } catch (error) {
      if (Platform.OS === "web") return await AsyncStorage.getItem(key);
      throw error;
    }
  },

  async set(key: string, value: string) {
    try {
      await SecureStore.setItemAsync(key, value);
    } catch (error) {
      if (Platform.OS === "web") {
        await AsyncStorage.setItem(key, value);
        return;
      }
      console.error(
        "[SupabaseAuth] SecureStore write failed — not falling back to insecure storage",
        error,
      );
      throw error;
    }
  },

  async del(key: string) {
    try {
      await SecureStore.deleteItemAsync(key);
    } catch {
      if (Platform.OS === "web") await AsyncStorage.removeItem(key);
    }
  },
};

export const sessionStorage = createChunkedStorage(keyValueStore);

export function isSupabaseConfigured() {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

/** Project URL used to build Storage public URLs and Edge Function endpoints. */
export function getSupabaseProjectUrl() {
  return SUPABASE_URL.replace(/\/+$/, "");
}

/** Publishable (anon) key — safe to ship in the client bundle. */
export function getSupabaseAnonKey() {
  return SUPABASE_ANON_KEY;
}

if (!isSupabaseConfigured()) {
  console.warn(
    "[Supabase] EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY are not set; Supabase-backed features stay disabled.",
  );
}

installWebCrypto();

export const supabase = createClient(
  SUPABASE_URL || "http://localhost:54321",
  SUPABASE_ANON_KEY || "anon-key-placeholder",
  {
    auth: {
      storage: sessionStorage,
      // PKCE is what Supabase Auth expects for the OAuth code exchange on Expo; the implicit
      // flow the legacy Google login used is not available here.
      flowType: "pkce",
      persistSession: true,
      // Auto-refresh is disabled on purpose: supabase-js would fire a background
      // POST /auth/v1/token?grant_type=refresh_token during client init, and a genuinely dead
      // session makes that request return 401 — the "Failed to load resource: 401" seen on boot.
      // Token renewal is instead driven manually by refreshSessionProactively() in AppContext,
      // which only calls the network while the access token is still valid (so it returns 200) and
      // clears an already-expired session locally without any request.
      autoRefreshToken: false,
      detectSessionInUrl: Platform.OS === "web",
    },
    realtime: {
      params: { eventsPerSecond: 10 },
    },
  },
);

// Auth-free client for anon telemetry inserts. It NEVER persists or refreshes a session, so it can
// never fire the boot refresh_token 401. It uses a UNIQUE auth.storageKey so its GoTrueClient
// instance does not collide with the main `supabase` client's default key — that collision is what
// previously logged "Multiple GoTrueClient instances detected in the same browser context" on boot.
//
// IMPORTANT: routing logged-out events through this client is gated OFF by default (see
// anonTelemetryEnabled() in lib/supabase-data.ts). Only flip EXPO_PUBLIC_TELEMETRY_ANON_ENABLED=true
// AFTER applying 20261220000021_grant_telemetry_insert.sql (GRANT INSERT ... TO anon). Without that
// grant the server returns 401/42501 for an anon insert, which is exactly the boot noise we removed.
const projectRef = (SUPABASE_URL.match(/https?:\/\/([^.]+)\./i)?.[1] || "default").toLowerCase();
export const telemetryClient = createClient(
  SUPABASE_URL || "http://localhost:54321",
  SUPABASE_ANON_KEY || "anon-key-placeholder",
  {
    auth: {
      storageKey: `sb-${projectRef}-telemetry`,
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      flowType: "pkce",
    },
  },
);


