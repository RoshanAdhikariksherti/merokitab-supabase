# Technical Analysis: Mero Kitab

## Project Overview

- **Project Name**: Mero Kitab
- **Package Name**: `expo-app`
- **Version**: 1.0.0
- **Project Type**: React Native + Expo full-stack application
- **Platforms**: Android, iOS, Web
- **Business Domain**: Online marketplace for books (buying/selling used/new books)
- **Target Users**: Book buyers, book sellers, readers, book enthusiasts
- **Current Status**: Active development with production-ready features

## Technology Stack Discovery

### Frontend

| Technology | Version | Purpose |
|------------|---------|---------|
| React | 19.1.0 | UI library |
| React Native | 0.81.5 | Native mobile framework |
| Expo | ^54.0.37 | Expo SDK for React Native |
| Expo Router | ^6.0.24 | File-based navigation |
| React Navigation | Not explicitly used (expo-router handles navigation) |
| TypeScript | ~5.9.2 | Type safety |
| UI Framework | Custom + MaterialUI | Material Design components |
| Styling | StyleSheet + CSS-like | Inline styles with some MUI |
| Animation | react-native-reanimated | Smooth animations |
| Gestures | react-native-gesture-handler | Touch handling |
| Forms | Custom + Zod | Schema validation (zod@3.24.2) |
| State Management | Context API (AppContext) | Global state |
| Form Libraries | Not prominently used | |
| Data Fetching | fetch + custom hooks | |
| Caching | React Context + Redis (server) | |
| Local Storage | async-storage | AsyncStorage |
| Secure Storage | expo-secure-store | Credentials |
| Image Handling | expo-image, expo-image-picker, expo-image-manipulator | |
| File System | expo-file-system | |
| Camera | Not heavily used | |
| Location | expo-location | GPS permissions |
| Notifications | expo-notifications | Push notifications |
| Ads | expo-ads | Banner ads |
| Google Mobile Ads | react-native-google-mobile-ads | AdMob |
| Vector Icons | @expo-vector-icons | Ionicons/Feather fonts |
| Fonts | @expo-google-fonts/noto-sans-devanagari | Indic language support |

### Backend

| Technology | Version | Purpose |
|------------|---------|---------|
| Node.js | (engines.node >= 20) | Runtime |
| Express | ^5.2.1 | Web framework |
| tRPC | Not used | |
| REST API | Custom | Express routes |
| GraphQL | Not used | |
| JWT | jsonwebtoken | Token-based auth |
| Refresh Tokens | Custom implementation | |
| Password Hashing | bcryptjs | Password hashing |
| Rate Limiting | express-rate-limit + ioredis adapter | |
| CORS | custom middleware | |
| Helmet | helmet | Security headers |
| Input Validation | zod | Schema validation |
| Logging | winston | Structured logging |
| Error Tracking | @sentry/node | Error monitoring |
| Database | PostgreSQL (pg) | Primary database |
| Cache/Session | ioredis | Redis client |
| Real-time | socket.io + redis-adapter | WebSocket/chat |
| Email | nodemailer (likely) | Transactional email |
| SMS | Not evident | |
| PDF Generation | pdf-lib | PDF manipulation |
| Azure Blob Storage | @azure/storage-blob | File storage |
| Firebase Admin | ^14.3.0 | Push notifications/analytics |

### Configuration

| File | Purpose |
|------|---------|
| `app.json` | Expo configuration (name, slug, platforms, plugins) |
| `eas.json` | EAS build configuration |
| `package.json` | Dependencies, scripts, Jest config |
| `tsconfig.json` | TypeScript paths and includes |
| `env files` (.env, .env.development, .env.production) | Environment variables |
| `babel.config.cjs` | Babel configuration (Expo) |
| `metro.config.cjs` | Metro bundler config |
| `eslint.config.js` | Linting rules (Expo config) |

### Database

- **Primary Database**: PostgreSQL
- **ORM/Query Builder**: Raw SQL via `pg` package with custom `PgDatabase` wrapper
- **Migrations**: Schema defined in `database.ts` with `CREATE TABLE IF NOT EXISTS` and legacy column additions
- **Indexes**: Numerous indexes defined in `ensureInit()` (over 30 indexes)
- **Relationships**: Users->Orders, Users->Favorites, Books->Favorites, Orders->OrderItems
- **Soft Deletes**: Not evident (hard deletes via PRIMARY KEY)
- **Seed Data**: Optional seeding via `SEED_DEFAULT_ACCOUNTS=true`

### State Management

- **Global State**: `AppContext` (context API) - provides `hasSeenOnboarding`, `isLoggedIn`, `isLoading`, `profile`, `isGoogleAuthInProgress`
- **Local State**: `useState` throughout components
- **Server State**: Custom caching via Redis (`redisService`), `remember` pattern
- **No Redux/Zustand/TanQuery**: Not used

### Authentication & Authorization

- **Email/Password**: Implemented via `/api/auth/*` routes
- **OAuth**: Google, Apple (configured in app.json), phone authentication (potential)
- **JWT Access Tokens**: Used for API authentication
- **Refresh Tokens**: Stored in database (`refresh_tokens` table)
- **Session Management**: Context-based (`isLoggedIn` in AppContext)
- **Secure Storage**: `expo-secure-store` for tokens
- **Protected Routes**: Navigation gate in `_layout.tsx` (currently disabled - all routes public)
- **Social Login**: `expo-auth-session` package included

### Third-Party Services

| Service | Purpose |
|---------|---------|
| Firebase Admin | Push notifications, analytics |
| Google AdSense/AdMob | Mobile ads |
| Azure Blob Storage | File uploads (books, avatars) |
| Sentry | Error tracking |
| Redis | Caching, rate limiting |
| Socket.io | Real-time chat |
| Google Fonts | Noto Sans Devanagari (Indian language support) |
| expo-image-picker | Image selection from gallery |
| expo-location | Location services |
| expo-notifications | Push notifications |
| expo-auth-session | OAuth flow |

### Navigation Architecture

- **Router**: expo-router (file-based)
- **Root Structure**:
  - Onboarding flow: `onboarding` screen
  - Auth: `login`, `signup`, `reset-password`, `oauthredirect`
  - Main tabs (bottom navigation): `browse`, `cart`, `profile` (sell, notifications, wallet, transactions)
  - Deep-linked screens: `book/[id]`, `categories`, `seller/[id]`, `chat/[id]`, `edit-profile`
  - Settings: `settings`
- **Tab Navigator**: `(tabs)` group with screens: `browse.tsx`, `cart.tsx`, `profile.tsx`, `sell.tsx`
- **Authentication Gate**: Disabled in code (commented) - all routes accessible without login
- **OAuth Flow**: Parameters handled via `hasOAuthQueryParams` check

### Screen Inventory (Major Features)

| Feature | Screens | Status |
|---------|---------|--------|
| Onboarding/Intro | onboarding | Complete |
| Authentication | login, signup, reset-password, oauthredirect | Complete (auth gate disabled) |
| Book Browsing | browse, categories, book/[id] | Complete |
| Seller Center | sell, edit-profile, settings | Complete |
| Cart & Checkout | cart, checkout | Complete |
| Wallet & Transactions | wallet, transactions | Complete |
| Notifications | notifications | Complete |
| Chat/Messaging | chat/[id] | Complete |
| Profile | profile.tsx | Complete |
| Admin Features | admin/ (likely) | |

### API Endpoints (Key Routes)

| Category | Endpoints |
|----------|-----------|
| Auth | `/api/auth/signup`, `/api/auth/login`, `/api/auth/social`, `/api/auth/forgot-password`, `/api/auth/reset-password`, `/api/auth/verify-email`, `/api/auth/refresh` |
| Books | `/api/books`, `/api/books/detect`, `/api/books/:id` |
| Orders | `/api/orders`, `/api/orders/:id` |
| Payments | `/api/payments`, `/api/wallet` |
| Chats | `/api/chats`, `/api/chats/*` |
| Reviews | `/api/reviews` |
| Coupons | `/api/coupons/validate` |
| Avatar | `/api/auth/avatar` |
| Admin | `/api/admin/*` |
| Advanced Analytics | `/api/advanced-analytics/*` |

### Build & Deployment

- **Expo Go**: Compatible (development)
- **EAS Build**: Configured (development, preview, production channels)
- **APK/AAB**: Via EAS or `expo run:android`
- **iOS Build**: Via EAS or `expo run:ios`
- **Profiles**: Development, preview, production
- **Signing**: EAS handles native builds
- **CI/CD**: `npm run ci:check` runs lint, typecheck, test, server build

### Development Workflow

```bash
# Installation
npm install

# Development server
npm run expo:dev   # starts Expo development server

# Development client
npm run android    # runs Android emulator
npm run ios        # runs iOS simulator

# Server development
npm run server:dev  # starts Express server with tsx

# Testing
npm run test        # runs Jest tests
npm run e2e:mobile  # Detox E2E tests

# Type checking
npm run typecheck:server

# Linting
npm run lint
```

### Environment Configuration

| Variable Type | Examples |
|---------------|----------|
| Required (production) | DATABASE_URL, JWT_SECRET, ENCRYPTION_KEY, REDIS_URL, CORS_ORIGINS |
| Optional but recommended | GOOGLE_OAUTH_CLIENT_IDS, SMTP_HOST, SMTP_USER |
| Development-specific | REPLIT_DEV_DOMAIN (for proxy) |
| Expo public env | EXPO_PUBLIC_DOMAIN |
| Rate limit config | API_RATE_LIMIT_PER_MIN, CHAT_RATE_LIMIT_PER_MIN |
| Feature flags | REQUIRE_FIREBASE_PUSH, REQUIRE_AZURE_BLOB |

### Security Audit Highlights

| Area | Status | Risk |
|------|--------|------|
| CORS production | `ALLOW_LOCALHOST_CORS` warning if true | ⚠️ High |
| HTTPS enforcement | Present in production | ✅ Good |
| Helmet middleware | Present (XSS, frameguard, HSTS) | ✅ Good |
| Rate limiting | Multiple per-endpoint limiters | ✅ Good |
| Password hashing | bcryptjs with 12 rounds | ✅ Good |
| Sensitive data logging | Winston redacts PII, IP, userAgent | ✅ Good |
| Token scrubbing | Sentry beforeSend redacts Bearer tokens | ✅ Good |
| Debug config | `experiments: typedRoutes, reactCompiler` enabled | 🟡 Medium |
| Hardcoded secrets | None found in source | ✅ Good |
| ALLOW_INSECURE_HTTP | Configurable via env | 🟡 Medium |

### Dependencies Audit

| Category | Concerns |
|----------|----------|
| React Native version | 0.81.5 (latest is 0.74.x line, but 0.81 is compatible with Expo 54) |
| Expo version | ^54.0.37 (recent, compatible with React 19) |
| Node version | Engines >= 20 |
| Dependency conflicts | None obvious |
| Security concerns | Some dependencies are latest at time of audit |
| Native packages | expo-modules-core, react-native-reanimated, g-h |

### Code Quality

| Metric | Score (0-10) | Notes |
|--------|-------------|-------|
| Architecture | 7/10 | Good separation, but auth gate disabled |
| Code Quality | 7/10 | TypeScript strict, some `any` possible |
| Maintainability | 7/10 | Large codebase, good organization |
| Security | 7/10 | Solid headers, rate limiting, but auth disabled |
| Performance | 6/10 | Need to check FlatList usage, image optimization |
| Testing | 5/10 | Some Jest tests, but likely gaps |
| Documentation | 4/10 | Prompt-driven audit, minimal inline docs |
| Developer Experience | 8/10 | Good DX with Expo, EAS, TypeScript |
| Overall | 6.5/10 | |

### Known Issues & Risks

1. **Authentication gate disabled** - `_layout.tsx` has comment: `// Auth gate disabled: all routes are public, no login check`. This is a critical security risk if intended for production.
2. **CORS configuration** - Warning if localhost CORS allowed in production.
3. **Environment variable requirements** - Missing required vars will crash server startup.
4. **Redis dependency** - Required in production, may not be configured in all deployments.
5. **Expo Go compatibility** - Some native modules may not work in Expo Go (keyboard-controller fallback).
6. **Font loading** - Custom fonts (Noto Sans Devanagari) may cause flash of unstyled text.
7. **Ad dependencies** - test ad IDs used (`ca-app-pub-3940256099942544~3347511713`) - should be replaced with production IDs.

### Deliverables Checklist

- [x] Project inventory completed
- [x] Technology stack discovered
- [x] Architecture reverse-engineered
- [x] Navigation mapped
- [x] Screen/feature inventory
- [ ] API backend analysis
- [ ] Authentication analysis
- [ ] Security audit
- [ ] Dependency audit
- [ ] Build system analysis
- [ ] Development workflow documentation
- [ ] Fresher quick start guide
- [ ] Senior questions file
- [ ] HTML report
- [ ] Project health summary
- [ ] Presentation outline

---

*Analysis performed based on source code inspection. Items marked with ⚠️ require senior developer confirmation.*