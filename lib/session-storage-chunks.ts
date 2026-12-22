// Chunking for session storage, kept free of React Native imports so it can be unit tested.
// expo-secure-store caps an item at roughly 2KB on Android, and a Supabase session carrying a
// Google id_token regularly exceeds that, so the session is written as numbered fragments.

export const CHUNK_SIZE = 1800;

export type KeyValueStore = {
  get: (key: string) => string | null | Promise<string | null>;
  set: (key: string, value: string) => void | Promise<void>;
  del: (key: string) => void | Promise<void>;
};

function chunkKey(key: string, index: number) {
  return `${key}__${index}`;
}

function countKey(key: string) {
  return `${key}__count`;
}

export function createChunkedStorage(store: KeyValueStore) {
  return {
    async getItem(key: string): Promise<string | null> {
      const rawCount = await store.get(countKey(key));
      // A value written before chunking existed still lives under the bare key.
      if (!rawCount) return store.get(key);

      const total = Number(rawCount);
      const parts: string[] = [];
      for (let index = 0; index < total; index += 1) {
        const part = await store.get(chunkKey(key, index));
        if (part === null) return null;
        parts.push(part);
      }
      return parts.join("");
    },

    async setItem(key: string, value: string): Promise<void> {
      const total = Math.max(1, Math.ceil(value.length / CHUNK_SIZE));
      const previous = Number((await store.get(countKey(key))) ?? "0");

      for (let index = 0; index < total; index += 1) {
        await store.set(
          chunkKey(key, index),
          value.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE),
        );
      }
      // A shorter replacement session must not leave fragments of the old one on the device.
      for (let index = total; index < previous; index += 1) {
        await store.del(chunkKey(key, index));
      }

      await store.set(countKey(key), String(total));
      await store.del(key);
    },

    async removeItem(key: string): Promise<void> {
      const rawCount = await store.get(countKey(key));
      if (rawCount) {
        const total = Number(rawCount);
        await Promise.all(
          Array.from({ length: total }, (_, index) => 
            store.del(chunkKey(key, index))
          )
        );
        await store.del(countKey(key));
      }
      await store.del(key);
    },
  };
}
