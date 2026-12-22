import {
  CryptoDigestAlgorithm,
  digest as expoDigest,
  getRandomValues as expoGetRandomValues,
} from "expo-crypto";

const digestAlgorithms: Record<string, CryptoDigestAlgorithm> = {
  "SHA-1": CryptoDigestAlgorithm.SHA1,
  "SHA-256": CryptoDigestAlgorithm.SHA256,
  "SHA-384": CryptoDigestAlgorithm.SHA384,
  "SHA-512": CryptoDigestAlgorithm.SHA512,
};

/**
 * Hermes exposes no Web Crypto, and @supabase/auth-js feature-detects the global directly: with it
 * missing the PKCE verifier comes from `Math.random` and the challenge is sent as `plain`. The two
 * members below are the ones the PKCE flow calls, backed by the expo-crypto native module.
 *
 * Only a completely absent global is replaced — where `crypto` does exist (web, Node), its own
 * `subtle` cannot be patched because the browser declares the property read-only.
 */
export function installWebCrypto() {
  if (typeof globalThis.crypto !== "undefined") return;

  globalThis.crypto = {
    getRandomValues: expoGetRandomValues,
    subtle: {
      digest(algorithm: AlgorithmIdentifier, data: BufferSource): Promise<ArrayBuffer> {
        const name = typeof algorithm === "string" ? algorithm : algorithm.name;
        const expoAlgorithm = digestAlgorithms[name];
        if (!expoAlgorithm) {
          return Promise.reject(new TypeError(`expo-crypto: unsupported digest algorithm ${name}`));
        }
        return expoDigest(expoAlgorithm, data);
      },
    },
  } as unknown as Crypto;
}
