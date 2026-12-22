import { installWebCrypto } from '@/lib/webcrypto-polyfill';
import { supabase } from '@/lib/supabase';

// Jest runs on Node, which does expose Web Crypto — it is captured here because the test deletes
// the global to reproduce Hermes. expo-crypto is a native module with no Jest implementation, so
// the polyfill is exercised against real SHA-256.
const realSubtle = globalThis.crypto.subtle;

const mockDigest = jest.fn((algorithm: string, data: Uint8Array<ArrayBuffer>) =>
  realSubtle.digest(algorithm, data),
);

jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: {
    SHA1: 'SHA-1',
    SHA256: 'SHA-256',
    SHA384: 'SHA-384',
    SHA512: 'SHA-512',
  },
  getRandomValues: (typedArray: Uint32Array) => {
    for (let index = 0; index < typedArray.length; index += 1) {
      typedArray[index] = Math.floor(Math.random() * 0x100000000);
    }
    return typedArray;
  },
  digest: (...args: [string, Uint8Array<ArrayBuffer>]) => mockDigest(...args),
}));

const WEB_CRYPTO_WARNING = 'WebCrypto API is not supported';

function toBase64Url(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

describe('PKCE code challenge on Hermes', () => {
  const realCrypto = globalThis.crypto;

  afterEach(() => {
    globalThis.crypto = realCrypto;
    mockDigest.mockClear();
    jest.restoreAllMocks();
  });

  it('sends S256 and stops warning about Web Crypto', async () => {
    delete (globalThis as { crypto?: Crypto }).crypto;
    installWebCrypto();

    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { skipBrowserRedirect: true, redirectTo: 'merokitab://oauthredirect' },
    });

    expect(error).toBeNull();
    const authorizeUrl = data?.url;
    if (!authorizeUrl) throw new Error('signInWithOAuth returned no authorize URL');
    const url = new URL(authorizeUrl);
    expect(url.searchParams.get('code_challenge_method')).toBe('s256');
    expect(warn.mock.calls.flat().join(' ')).not.toContain(WEB_CRYPTO_WARNING);
    expect(mockDigest).toHaveBeenCalledTimes(1);
    expect(mockDigest.mock.calls[0][0]).toBe('SHA-256');

    const verifier = new TextDecoder().decode(mockDigest.mock.calls[0][1]);
    const expected = toBase64Url(
      await realSubtle.digest('SHA-256', new TextEncoder().encode(verifier)),
    );
    expect(url.searchParams.get('code_challenge')).toBe(expected);
  });
});
