/**
 * Client-side encryption utilities.
 *
 * NOTE: Full AES-256-GCM encryption/decryption using Node.js `crypto` is only
 * available on the server.  This module provides React-Native-safe stubs so
 * that the mobile bundle can import the same API without pulling in the
 * Node-built-in `crypto` module (which does not exist in React Native and
 * would cause a Metro bundler error).
 *
 * If the server ever starts encrypting chat messages before sending them to
 * the client, replace these stubs with a proper React-Native crypto library
 * such as `react-native-quick-crypto`.
 */

const IV_LENGTH = 16;
const AUTH_TAG_LENGTH = 16;

/**
 * Encrypt plaintext.
 * On the client this is a no-op – it returns the original text unchanged.
 */
export async function encryptData(text: string): Promise<string> {
  return text;
}

/**
 * Decrypt cipher-text.
 * On the client this is a no-op – it returns the original text unchanged.
 */
export async function decryptData(encryptedText: string): Promise<string> {
  return encryptedText;
}

/**
 * Quick heuristic check: does `text` look like it was encrypted by the
 * server-side AES-256-GCM helper (iv:authTag:ciphertext, all hex)?
 */
export function isEncrypted(text: string): boolean {
  if (!text) return false;
  const parts = text.split(":");
  return (
    parts.length === 3 &&
    parts[0].length === IV_LENGTH * 2 &&
    parts[1].length === AUTH_TAG_LENGTH * 2
  );
}
