# Mero Kitab - Fresher Quick Start Guide

## 🎯 Purpose
This guide helps new junior developers understand and start working on the Mero Kitab React Native + Expo project quickly.

---

## 📦 Prerequisites

### Required Software
- **Node.js**: version >= 20 (check with `node -v`)
- **npm** or **yarn** (this project uses npm)
- **Expo CLI**: `npm install -g expo-cli` (or use `npx expo`)
- **Android Studio**: For Android development (includes Android SDK)
- **Xcode**: For iOS development (macOS only)

### Environment Variables
Copy `.env.example` to `.env` and fill in the following **required** variables:

| Variable | Description | Example |
|----------|-------------|---------|
| `DATABASE_URL` | PostgreSQL connection string | `postgresql://user:pass@host:5432/db` |
| `JWT_SECRET` | Secret for JWT signing | `your-256-bit-secret` |
| `ENCRYPTION_KEY` | Key for data encryption | `your-encryption-key` |
| `REDIS_URL` | Redis connection (required in production) | `redis://127.0.0.1:6379` |
| `CORS_ORIGINS` | Allowed origins for CORS | `https://yourdomain.com` |

**Optional but recommended:**
- `GOOGLE_OAUTH_CLIENT_IDS` - Google OAuth configuration
- `SMTP_HOST` / `SMTP_USER` - Email service configuration
- `REPLIT_DEV_DOMAIN` - Development domain (used in dev script)

---

## 🛠️ Installation

```bash
# 1. Clone the repository
git clone <repository-url>
cd merokitab

# 2. Install dependencies
npm install

# 3. Set up environment variables
cp .env.example .env
# Edit .env with your values

# 4. Start the development servers
# (Open two terminal windows)

# Terminal 1: Start the Expo development server
npm run expo:dev

# Terminal 2: Start the Express backend server
npm run server:dev
```

---

## ▶️ Running the App

### Using Expo Go (fastest startup)
1. Ensure your phone is on the same Wi-Fi network as your computer
2. On your phone, install "Expo Go" from the App Store or Play Store
3. Run `npm run expo:dev` in terminal 1
4. Scan the QR code with Expo Go
5. The app will reload as you make changes

### Using Android Emulator
```bash
# Start the emulator
npm run android
```

### Using iOS Simulator (macOS only)
```bash
npm run ios
```

---

## 📁 Project Structure (Key Directories)

```
merokitab/
├── app/              # Expo Router screens
│   ├── (tabs)/       # Bottom tab navigation
│   ├── login.tsx
│   ├── signup.tsx
│   ├── onboarding.tsx
│   └── book/[id]/    # Dynamic route for book details
├── components/       # Reusable UI components
│   ├── BookCard.tsx
│   ├── ErrorBoundary.tsx
│   └── MaterialUI.tsx
├── server/           # Express backend
│   ├── index.ts      # Entry point
│   ├── database.ts   # PostgreSQL setup
│   ├── routes/       # API routes
│   └── services/     # Business logic
├── components/       # UI components
├── context/          # React Context (AppProvider)
├── package.json      # Dependencies and scripts
└── app.json          # Expo configuration
```

---

## 🔌 Key APIs & Services

### Authentication Flow
1. User navigates to login/signup screens
2. Credentials sent to `/api/auth/signup` or `/api/auth/login`
3. JWT tokens returned and stored in secure storage
4. `AppContext` tracks `isLoggedIn` state
5. Navigation gate checks authentication (currently disabled - all routes public)

### Main API Endpoints
- `POST /api/auth/signup` - Register new user
- `POST /api/auth/login` - Login user
- `POST /api/auth/refresh` - Refresh JWT token
- `GET /api/books` - Browse books (with filters)
- `POST /api/books` - Create new book listing (seller)
- `GET /api/orders` - View user orders
- `POST /api/wallet` - Wallet operations
- `GET /api/chats` - List chats
- `POST /api/coupons/validate` - Validate coupon code

### State Management
- **Global**: `AppContext` (useSessionState hook)
  - `hasSeenOnboarding`: boolean
  - `isLoggedIn`: boolean
  - `isLoading`: boolean
  - `profile`: user object
- **Local**: `useState` in individual components
- **Server-side**: Redis caching via `redisService`

---

## 🛠️ Development Commands Reference

| Command | Description |
|---------|-------------|
| `npm run expo:dev` | Start Expo dev server with proxy config |
| `npm run server:dev` | Start Express server with tsx (dev mode) |
| `npm run android` | Run on Android emulator |
| `npm run ios` | Run on iOS simulator |
| `npm run test` | Run Jest unit tests |
| `npm run lint` | Run ESLint |
| `npm run typecheck:server` | Type-check server code |
| `npm run ci:check` | Full CI: lint + typecheck + test + build |
| `npm run e2e:mobile` | Run Detox E2E tests |

---

## 🚨 Common Issues & Fixes

| Issue | Fix |
|-------|-----|
| Metro bundler not starting | Run `npx expo start --clear-cache` and restart |
| Missing environment variables | Ensure `.env` has all required vars |
| Android build fails | Run `openandroid` or accept SDK license: `yes` |
| Navigation not working | Check expo-router file conventions (`(tabs)` for bottom tabs) |
| Fonts not loading | Wait for fonts to load; use `useFonts` hook |
| CORS errors in production | Set `CORS_ORIGINS` env var; avoid `ALLOW_LOCALHOST_CORS=true` in prod |
| Redis connection errors | Ensure Redis is running or configure `REDIS_URL` |

---

## 📚 Learning Resources (While Working on This Project)

### Must Understand Immediately
1. **Expo Router navigation** - How file-based routing works
2. **AppContext** - Global state management
3. **API route structure** - `/api/*` endpoints and their purposes
4. **Database schema** - Key tables: users, books, favorites, cart, orders

### Learn This Week
1. **JWT authentication** - Token generation and validation
2. **Redis caching** - How `redisService.remember()` works
3. **Expo notifications** - Sending push notifications
4. **Material UI components** - Used throughout the UI

### Learn This Month
1. **Full auth flow** - From OAuth to session management
2. **Payment processing** - Wallet and order flow
3. **Azure Blob Storage** - File upload workflow
4. **Test writing** - Jest + React Native Testing Library

### Learn Later
1. **Advanced analytics** - Firebase and custom events
2. **Recommendation system** - ML-based book suggestions
3. **Admin dashboard** - Backend management features
4. **EAS Build configuration** - Production releases

---

## 📞 Questions for Senior Developer

See `QUESTIONS-FOR-SENIOR.md` for prioritized questions.

---

## ✅ First Tasks (Safe to Start)

1. **Explore the onboarding flow** - Read `app/onboarding.tsx` and `_layout.tsx`
2. **Review the API routes** - Read `server/routes/auth.ts` and `server/routes/books.ts`
3. **Set up local development** - Get Expo and server running
4. **Run the test suite** - `npm run test` to see current test status
5. **Familiarize with component structure** - Browse `components/` directory

---

*This guide is based on the source code analysis. Always verify with the senior developer before making architectural changes.*