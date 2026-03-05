/**
 * Client-side chat encryption is disabled.
 * We send and receive plain text to avoid runtime crypto module issues.
 */
export async function encryptData(text: string): Promise<string> {
    return text || "";
}

/**
 * Chat content is already plain text; keep passthrough for compatibility.
 */
export async function decryptData(content: string): Promise<string> {
    return content || "";
}

/**
 * Encryption is disabled, so messages should be treated as plain text.
 */
export function isEncrypted(_text: string): boolean {
    return false;
}
