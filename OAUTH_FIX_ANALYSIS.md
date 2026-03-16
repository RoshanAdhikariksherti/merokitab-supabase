# OAuth 400: redirect_uri_mismatch - Complete Analysis & Fixes

## Problem Analysis

Your app is experiencing an **OAuth 400: redirect_uri_mismatch** error because the redirect URI used during the authentication flow doesn't match the one registered in Google Cloud Console.

### Current Issues:

#### 1. **Primary Issue: Redirect URI Mismatch**
- **Error**: `redirect_uri=http://localhost:8081/oauthredirect`
- **Root Cause**: Your different platforms (Expo Go, Web, Native) use different redirect URIs, but they're not all configured in Google Cloud Console

#### 2. **Secondary Issues**:
- **SecureStore Fallback**: Running in Expo Go → SecureStore doesn't work, falls back to AsyncStorage (expected)
- **Remote Update Error**: `java.ioexception: failed to download remote update` → Network or OTA update misconfiguration
- **Expo Go Not Working**: Cannot authenticate because redirect URIs not registered for Expo

---

## Redirect URI Analysis by Platform

Your code (AppContext.tsx, lines 1000-1040) generates different redirect URIs:

| Platform | Redirect URI | Status |
|----------|------------|--------|
| **Web** | `http://localhost:8081/oauthredirect` ❌ | NOT in Google Cloud |
| **Expo Go (Android)** | `exp://localhost:19000/--/oauthredirect` ❌ | NOT in Google Cloud |
| **Expo Go (iOS)** | `exp://localhost:19000/--/oauthredirect` ❌ | NOT in Google Cloud |
| **Native Android** | `merokitab:/oauthredirect` ⚠️ | Needs proper deep link |
| **Native iOS** | `merokitab:/oauthredirect` ⚠️ | Needs proper deep link |
| **Production Web** | `https://merokitab.com/oauthredirect` ⚠️ | Should be configured |

---

## SOLUTION: Google Cloud Console Configuration

### Step 1: Get Your Correct Redirect URIs

Add these redirect URIs to your Google Cloud Console OAuth 2.0 credentials:

```
http://localhost:8081/oauthredirect
http://localhost:3000/oauthredirect
exp://localhost:19000/--/oauthredirect
merokitab:/
merokitab://oauthredirect
https://merokitab.com/oauthredirect
https://merokitab.com/api/auth/callback
```

### Step 2: Google Cloud Console Steps

1. Go to [Google Cloud Console](https://console.cloud.google.com)
2. Select your project
3. Navigate to: **APIs & Services** → **Credentials**
4. Click on your OAuth 2.0 Client ID (for web)
5. Under "Authorized redirect URIs", add ALL of the above URIs
6. Also create Android and iOS client IDs with proper package names:
   - **Android**: Package name `com.merokitab` 
   - **iOS**: Bundle ID `com.merokitab`

### Step 3: Verify Your app.json OAuth Configuration

Your [app.json](app.json) has:
```json
"ios": {
  "bundleIdentifier": "com.merokitab",
  "infoPlist": {
    "CFBundleURLTypes": [{
      "CFBundleURLSchemes": [
        "com.googleusercontent.apps.662441050610-ndkq46jfh3t9evcreid88r6hf5qaps17",
        "merokitab"
      ]
    }]
  }
}
```

This is correct but ensure the Google Client ID matches your console.

---

## Environment Variables Setup

### For Development (Web):

Check your `.env.local` or environment variables:

```bash
# Web Client
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=662441050610-abc123...apps.googleusercontent.com

# Android Client
EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID=662441050610-xyz789...apps.googleusercontent.com

# iOS Client
EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=662441050610-def456...apps.googleusercontent.com

# Fallback (used if above not set)
EXPO_PUBLIC_GOOGLE_CLIENT_ID=662441050610-abc123...apps.googleusercontent.com
```


### ⚠️ SECURITY WARNING
**Never put Google client secrets in EXPO_PUBLIC_* variables.**

If you see any code or config like this:
```typescript
const GOOGLE_PUBLIC_SECRET = process.env.EXPO_PUBLIC_GOOGLE_CLIENT_SECRET?.trim();
```
Remove all such usage from your frontend. Only use public client IDs in Expo/React Native. Secrets must be set on the backend/server only.

**DO NOT put secrets in `EXPO_PUBLIC_*` variables!** These are public and expose your credentials.

---

## Code Issues & Fixes

### Issue 1: Direct Browser Auth Not Properly Configured

In [AppContext.tsx](context/AppContext.tsx) around line 1976, verify:

```typescript
// Current code uses direct browser auth for Android/Expo Go
if (useDirectBrowserAuth) {
  const redirectUri = getRuntimeGoogleRedirectUri();
  const googleAuthUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  googleAuthUrl.searchParams.set("client_id", googleEffectiveClientId || "");
  googleAuthUrl.searchParams.set("redirect_uri", redirectUri); // ← This must be registered
  // ...
}
```

**You are using the CORRECT approach**, but the redirect URI isn't registered.

### Issue 2: Secure Store Warning

Your [mobile-api.ts](lib/mobile-api.ts) shows:
```typescript
SecureStore unavailable, falling back to AsyncStorage for auth token
```

This is **expected in Expo Go** because Secure Store is a native module. It's fine for development.

### Issue 3: Remote Update Download Error

Your [app.json](app.json) has:
```json
"updates": {
  "url": "https://u.expo.dev/15580890-47e0-45b7-8825-2ff24d743d80"
}
```

The `java.ioexception: failed to download remote update` suggests:
- ⚠️ Expo servers might be unreachable
- ⚠️ Your project might not have published updates
- ⚠️ Updates might be disabled in development

**For development, disable OTA updates in Expo Go**:
Add to app.json:
```json
"updates": {
  "enabled": false
}
```

Or keep them enabled only for production builds.

---

## Complete Fix Checklist

### Phase 1: Google Cloud Console
- [ ] Add web redirect URI: `http://localhost:8081/oauthredirect`
- [ ] Add Expo Go redirect URI: `exp://localhost:19000/--/oauthredirect`
- [ ] Add custom scheme: `merokitab://`
- [ ] Create Android OAuth Client ID with package `com.merokitab`
- [ ] Create iOS OAuth Client ID with bundle ID `com.merokitab`
- [ ] Copy all Client IDs to environment variables

### Phase 2: Environment Variables
- [ ] Set `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`
- [ ] Set `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID`
- [ ] Set `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`
- [ ] **Ensure NO client secrets in EXPO_PUBLIC_ variables**
- [ ] Restart development server after updating env vars

### Phase 3: App Configuration
- [ ] Verify `app.json` has correct bundle IDs
- [ ] Verify deep link schemes are correct
- [ ] For development, consider disabling OTA updates

### Phase 4: Testing
- [ ] Test Google login on **Web** (localhost:8081)
- [ ] Test Google login on **Android Expo Go**
- [ ] Test Google login on **iOS Simulator/Expo Go**
- [ ] Verify tokens are stored (will see SecureStore fallback warning)

---

## Testing the OAuth Flow

### Web (http://localhost:8081)
```bash
npm run web
# Click "Sign in with Google"
# Should redirect to Google, then back to http://localhost:8081/oauthredirect
```

### Expo Go (Android)
```bash
npx expo start --android
# Scan QR code with Expo Go
# Click "Sign in with Google"  
# Should redirect to exp://localhost:19000/--/oauthredirect
```

### Native Build
```bash
eas build --platform android
# or
eas build --platform ios
# Should use merokitab:// scheme
```

---

## Error Messages Explained

| Error | Cause | Fix |
|-------|-------|-----|
| `redirect_uri_mismatch` | Redirect URI not in Google Cloud | Add URI to console |
| `SecureStore unavailable` | Native module in Expo Go | Expected - uses AsyncStorage |
| `java.ioexception: failed to download remote update` | OTA updates misconfigured | Disable for dev or fix network |
| `ExpoSecureStore.getValueWithKeyAsync is not a function` | Secure Store not available | Code already handles it |

---

## Production Deployment Notes

When deploying to production:

1. Add `https://merokitab.com/oauthredirect` to Google Cloud Console
2. Set environment variable for production:
   ```bash
   EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=<production-client-id>
   ```
3. Build with EAS:
   ```bash
   eas build --platform all
   ```
4. Ensure your domain is verified in Google Search Console
5. Store client secrets in server-side environment only

---

## References

- [Expo Authentication Docs](https://docs.expo.dev/guides/authentication/#google-login)
- [Google OAuth Redirect URI Policy](https://support.google.com/cloud/answer/6158849)
- [Expo Updates Configuration](https://docs.expo.dev/eas-update/getting-started/)
