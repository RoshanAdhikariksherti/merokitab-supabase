# Environment Variables Template

Create a `.env.local` file in your project root with these variables:

## Google OAuth Configuration

```bash
# Web Client ID (from Google Cloud Console)
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=662441050610-YOUR_WEB_CLIENT_ID.apps.googleusercontent.com

# Android Client ID (from Google Cloud Console)
EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID=662441050610-YOUR_ANDROID_CLIENT_ID.apps.googleusercontent.com

# iOS Client ID (from Google Cloud Console)
EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=662441050610-YOUR_IOS_CLIENT_ID.apps.googleusercontent.com

# Fallback Client ID (used if platform-specific ID not available)
EXPO_PUBLIC_GOOGLE_CLIENT_ID=662441050610-YOUR_FALLBACK_CLIENT_ID.apps.googleusercontent.com

# ⚠️ IMPORTANT: Only for server-side use (NOT in EXPO_PUBLIC_*)
# Never expose this in the mobile app or web frontend
GOOGLE_OAUTH_CLIENT_SECRET=your-secret-here-DO-NOT-EXPOSE

# Optional: Debug Google Auth Flow
EXPO_PUBLIC_DEBUG_GOOGLE_AUTH=false

# Mobile analytics toggle (default true)
EXPO_PUBLIC_ANALYTICS_ENABLED=true
```

## How to Get These IDs

### Step 1: Create OAuth 2.0 Credentials

1. Go to [Google Cloud Console](https://console.cloud.google.com)
2. Select your project (if not created, create one)
3. Enable **Google+ API**: 
   - Search for "Google+ API"
   - Click Enable
4. Go to **APIs & Services** → **Credentials**
5. Click **Create Credentials** → **OAuth client ID**
6. Select "Web application"
7. Under "Authorized redirect URIs", add:
   - `http://localhost:8081/oauthredirect` (local development)
   - `http://localhost:3000/oauthredirect` (alternative local dev)
   - `exp://localhost:19000/oauthredirect` (Expo Go)
   - `https://merokitab.com/oauthredirect` (production)

8. Copy the **Client ID** → Set as `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`

### Step 2: Create Native Client IDs

Still in Google Cloud Console:

**For Android:**
1. Click **Create Credentials** → **OAuth client ID**
2. Select "Android"
3. Get your SHA-1 fingerprint:
   ```bash
   # From your project root
   keytool -list -v -keystore ~/.android/debug.keystore
   # Password: android
   ```
4. Enter your app package name: `com.merokitab`
5. Enter SHA-1 fingerprint
6. Copy the **Client ID** → Set as `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID`

**For iOS:**
1. Click **Create Credentials** → **OAuth client ID**
2. Select "iOS"
3. Bundle ID: `com.merokitab`
4. Copy the **Client ID** → Set as `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`

### Step 3: Get Client Secret

In Google Cloud Console Credentials:
1. Click on the **Web application** credential you created
2. Copy the **Client Secret** → This is `GOOGLE_OAUTH_CLIENT_SECRET`
3. ⚠️ **NEVER expose this in frontend code or EXPO_PUBLIC_* variables**
4. Store in server-side `.env` only

## Environment Files Structure

```
merokitab/
├── .env.local            # Local development (git-ignored)
├── .env.production       # Production values (git-ignored)
├── ENV_TEMPLATE.md       # This file (for reference)
└── .gitignore           # Ensure .env* are ignored
```

## Render Production Secret Strategy (Required)

Do not store secrets in `render.yaml` plaintext. Use `sync: false` variables and set values in Render Dashboard.

Required production secrets:

```bash
JWT_SECRET=<strong-random-secret>
REDIS_URL=<managed-by-render-service-link>
AZURE_STORAGE_CONNECTION_STRING=<azure-connection-string>
FIREBASE_SERVICE_ACCOUNT_BASE64=<base64-encoded-service-account-json>
GOOGLE_WEB_CLIENT_SECRET=<google-web-client-secret>
SMTP_USER=<smtp-username>
SMTP_PASS=<smtp-password>
SMTP_FROM=<from-address>
PAYMENT_RECONCILE_TOKEN=<strong-random-token>
ESEWA_SECRET_KEY=<esewa-secret>
KHALTI_SECRET_KEY=<khalti-secret>
KHALTI_WEBHOOK_SECRET=<khalti-webhook-secret>
```

Recommended production flags:

```bash
REQUIRE_FIREBASE_PUSH=true
REQUIRE_AZURE_BLOB=true

# Optional app/server monitoring
SENTRY_DSN=
SENTRY_TRACES_SAMPLE_RATE=0.1
```

Readiness behavior:

- `/readyz` returns `503` if Redis is unavailable
- `/readyz` returns `503` if `REQUIRE_FIREBASE_PUSH=true` and Firebase is not initialized
- `/readyz` returns `503` if `REQUIRE_AZURE_BLOB=true` and Azure storage is not configured

### .gitignore should include:

```
.env
.env.local
.env.*.local
.env.production
.env.production.local
```

## Verifying Configuration

After setting environment variables:

```bash
# Restart Expo dev server
npx expo start --clear

# Check if environment variables loaded
# Search console logs for:
# "[GoogleAuthDebug] request-prepared" or similar
```

## Troubleshooting

### OAuth Not Working?
1. Check console for: `[GoogleAuthDebug] request-prepared`
2. Verify redirect URI matches Google Cloud Console exactly
3. Verify Client ID is correct (compare in console logs)
4. Restart dev server after changing `.env.local`

### "Google OAuth client IDs are missing" Error?
- Ensure environment variables are set
- Verify variable names are exact
- Ensure no leading/trailing spaces
- Restart terminal/dev server


### "Client Secret in EXPO_PUBLIC_*" Warning?
- Remove `EXPO_PUBLIC_GOOGLE_CLIENT_SECRET` and any secret from your Expo/React Native `.env` or config.
- Google client secrets must only be set in your backend/server environment, never in the frontend or any EXPO_PUBLIC_* variable.
- Update [AppContext.tsx](context/AppContext.tsx) to only use public client IDs (never secrets) for Google OAuth.
