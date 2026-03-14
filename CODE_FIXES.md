# Code Fixes for OAuth & Mobile Issues

## Issue 1: Disable OTA Updates for Development

**File**: [app.json](app.json)  
**Problem**: Remote update download failing → disables OAuth testing  
**Fix**: Disable updates in development environment

### Current (app.json, lines 42-45):
```json
"updates": {
  "url": "https://u.expo.dev/15580890-47e0-45b7-8825-2ff24d743d80"
}
```

### Proposed Fix - Add enabled flag:
```json
"updates": {
  "url": "https://u.expo.dev/15580890-47e0-45b7-8825-2ff24d743d80",
  "enabled": true,
  "fallbackToCacheTimeout": 30000,
  "checkOnLaunch": "wifi-only"
}
```

Or for development-only, use environment-specific configs:
```json
"updates": {
  "enabled": false
}
```

---

## Issue 2: Add Debug Logging for OAuth Flow

**File**: [context/AppContext.tsx](context/AppContext.tsx)  
**Problem**: Hard to debug OAuth issues  
**Fix**: Add console logs at critical points

### Around line 1976 (direct browser auth), add:

```typescript
if (useDirectBrowserAuth) {
  const nonce = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const redirectUri = getRuntimeGoogleRedirectUri();
  const googleAuthUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  googleAuthUrl.searchParams.set("client_id", googleEffectiveClientId || "");
  googleAuthUrl.searchParams.set("redirect_uri", redirectUri);
  googleAuthUrl.searchParams.set("response_type", "id_token");
  googleAuthUrl.searchParams.set("scope", "openid profile email");
  googleAuthUrl.searchParams.set("nonce", nonce);
  const state = Math.random().toString(36).slice(2, 12);
  googleAuthUrl.searchParams.set("state", state);

  // ✅ Enhanced Debug Logging
  console.log("[OAuth-Direct-Browser]", {
    redirectUri,
    clientId: googleEffectiveClientId,
    authUrl: googleAuthUrl.toString(),
    platform: Platform.OS,
    isExpoGo,
    timestamp: new Date().toISOString(),
  });

  if (shouldLogGoogleAuthDebug) {
    console.log("[GoogleAuthDebug] direct-browser-auth", {
      authUrl: googleAuthUrl.toString(),
      redirectUri,
      clientId: googleEffectiveClientId,
    });
  }

  const browserResult = await WebBrowser.openAuthSessionAsync(
    googleAuthUrl.toString(),
    redirectUri,
  );
```

---

## Issue 3: Handle Secure Store Errors More Gracefully

**File**: [lib/mobile-api.ts](lib/mobile-api.ts)  
**Problem**: SecureStore fallback warning is not informative  
**Fix**: Add better error handling and detection

### Current (lines 5-14):
```typescript
let secureStoreWarningShown = false;

function logSecureStoreFallback(error: unknown) {
  if (secureStoreWarningShown) return;
  secureStoreWarningShown = true;
  const message = error instanceof Error ? error.message : String(error);
  console.warn(`SecureStore unavailable, falling back to AsyncStorage for auth token: ${message}`);
}
```

### Proposed Enhanced Version:
```typescript
let secureStoreWarningShown = false;

function logSecureStoreFallback(error: unknown) {
  if (secureStoreWarningShown) return;
  secureStoreWarningShown = true;
  const message = error instanceof Error ? error.message : String(error);
  
  // Determine if it's expected (Expo Go) or actual error
  const isExpoGo = message.includes("is not a function") || 
                   message.includes("ExpoSecureStore");
  
  if (isExpoGo) {
    console.info(
      "[AuthToken] Running in Expo Go - SecureStore unavailable, using AsyncStorage (expected)"
    );
  } else {
    console.warn(
      `[AuthToken] SecureStore error, falling back to AsyncStorage: ${message}`
    );
  }
}

/**
 * Enhanced auth token retrieval with fallback chain:
 * 1. Secure Store (native - most secure)
 * 2. AsyncStorage (fallback - still reasonably secure)
 */
async function getAuthToken() {
  try {
    return await SecureStore.getItemAsync(AUTH_TOKEN_KEY);
  } catch (error) {
    logSecureStoreFallback(error);
    try {
      return await AsyncStorage.getItem(AUTH_TOKEN_KEY);
    } catch (asyncError) {
      console.error("[AuthToken] Both SecureStore and AsyncStorage failed", asyncError);
      return null;
    }
  }
}
```

---

## Issue 4: Improve OAuth Error Handling

**File**: [app/oauthredirect.tsx](app/oauthredirect.tsx)  
**Problem**: Generic error messages don't help debugging  
**Fix**: Add specific error detection

### Add error type detection (around line 49):

```typescript
void (async () => {
  try {
    // Check for redirect_uri_mismatch error
    if (payload.error === "redirect_uri_mismatch") {
      const errorMsg = 
        `OAuth Configuration Error: redirect_uri_mismatch\n\n` +
        `Request redirect_uri: ${payload.errorDescription}\n\n` +
        `This redirect URI is not configured in Google Cloud Console.\n` +
        `Fix: Add this URI to your Google OAuth credentials.\n\n` +
        `See OAUTH_FIX_ANALYSIS.md for detailed instructions.`;
      console.error("[OAuthRedirect]", errorMsg);
      setError(errorMsg);
      return;
    }

    // Check for invalid_client error (wrong client ID)
    if (payload.error === "invalid_client") {
      const errorMsg =
        `OAuth Configuration Error: invalid_client\n\n` +
        `Your Google Client ID may be incorrect or not configured.\n` +
        `Fix: Verify EXPO_PUBLIC_GOOGLE_*_CLIENT_ID environment variables.\n\n` +
        `See ENV_TEMPLATE.md for setup instructions.`;
      console.error("[OAuthRedirect]", errorMsg);
      setError(errorMsg);
      return;
    }

    // Check for access_denied (user cancelled)
    if (payload.error === "access_denied") {
      setError("Sign in was cancelled. Please try again.");
      return;
    }

    const ok = await completeGoogleOAuthCallback(payload);
    if (!ok) {
      setError("Sign in failed. Please check your credentials and try again.");
    }
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    console.error("[OAuthRedirect] Exception:", errorMessage);
    setError(`Sign in error: ${errorMessage}`);
  }
})();
```

---

## Issue 5: Better Development Environment Detection

**File**: [context/AppContext.tsx](context/AppContext.tsx)  
**Problem**: Inconsistent handling of dev vs production  
**Fix**: Add explicit environment detection

### Add at top of component (after imports):

```typescript
// Environment detection
const isDevelopment = __DEV__; // Expo's built-in development flag
const isLocalhost = process.env.EXPO_PUBLIC_API_URL?.includes("localhost") ?? false;
const isExpoPublish = process.env.EXPO_PUBLIC_APP_ENV === "expo-publish";

const developmentLog = (message: string, data?: Record<string, unknown>) => {
  if (shouldLogGoogleAuthDebug || isDevelopment) {
    console.log(`[${Platform.OS}:${isDevelopment ? "DEV" : "PROD"}]`, message, data || "");
  }
};
```

---

## Issue 6: Add Validation for OAuth Configuration

**File**: [server/services/social-auth.ts](server/services/social-auth.ts)  
**Problem**: Silent failures if environment not configured  
**Fix**: Add startup validation

### Add at top of file (after imports):

```typescript
/**
 * Validates OAuth configuration on startup
 */
function validateOAuthConfig() {
  const clientIds = process.env.GOOGLE_OAUTH_CLIENT_IDS?.split(",")
    .filter(Boolean) || [];
  
  if (clientIds.length === 0) {
    console.warn(
      "[OAuth] Warning: GOOGLE_OAUTH_CLIENT_IDS not configured. " +
      "Social login will not work. See ENV_TEMPLATE.md for setup."
    );
  }

  // Check for exposed secrets
  if (process.env.GOOGLE_OAUTH_CLIENT_SECRET?.startsWith("EXPO_PUBLIC")) {
    console.warn(
      "[OAuth] ⚠️  SECURITY WARNING: Client secret found in EXPO_PUBLIC_* variable. " +
      "This exposes your credentials! Move to server-side .env only."
    );
  }
}

// Call on module load
validateOAuthConfig();
```

---

## Step-by-Step Implementation

1. **Create/Update `.env.local`** with correct client IDs (see `ENV_TEMPLATE.md`)
2. **Update `app.json`** to disable OTA updates for development
3. **Add debug logging** to AppContext.tsx
4. **Enhance error handling** in oauthredirect.tsx
5. **Add validation** to social-auth.ts
6. **Restart dev server** with `npx expo start --clear`
7. **Test OAuth flow** on each platform

---

## Testing Commands

```bash
# Clear cache and restart with debugging
npx expo start --clear
EXPO_PUBLIC_DEBUG_GOOGLE_AUTH=true npx expo start --clear

# Check environment variables loaded
npx expo env --dump

# Android Expo Go
npx expo start --android

# iOS Simulator
npx expo start --ios

# Web
npx expo start --web
```

---

## Related Files

- [OAUTH_FIX_ANALYSIS.md](OAUTH_FIX_ANALYSIS.md) - Complete analysis
- [ENV_TEMPLATE.md](ENV_TEMPLATE.md) - Environment setup guide
- [app.json](app.json) - App configuration
- [context/AppContext.tsx](context/AppContext.tsx) - OAuth implementation
- [app/oauthredirect.tsx](app/oauthredirect.tsx) - Redirect handler
- [server/services/social-auth.ts](server/services/social-auth.ts) - Backend auth
