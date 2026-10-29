import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";
import { createChunkedStorage } from "@/lib/session-storage-chunks";

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";

// Native keeps sessions in the Keychain/Keystore. AsyncStorage is only ever used on web and in
// Expo Go, where SecureStore is unavailable - see the same rule in lib/mobile-api.ts:52-63.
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

if (!isSupabaseConfigured()) {
  console.warn(
    "[Supabase] EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY are not set; Supabase-backed features stay disabled.",
  );
}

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
      autoRefreshToken: true,
      detectSessionInUrl: Platform.OS === "web",
    },
    realtime: {
      params: { eventsPerSecond: 10 },
    },
  },
);
