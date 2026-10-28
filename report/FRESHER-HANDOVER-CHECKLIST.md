# Fresher Handover Checklist — Mero Kitab

## Environment
- [ ] Node >= 20 installed (`node -v`)
- [ ] `npm install` succeeds (postinstall patch-package ok)
- [ ] `.env` created from `.env.example`; DATABASE_URL, JWT_SECRET, ENCRYPTION_KEY set (values [REDACTED], never commit)
- [ ] `npm run expo:dev` starts; Expo Go scan works
- [ ] `npm run server:dev` starts; /healthz returns ok
- [ ] Android emulator runs (`npm run android`); iOS status understood (macOS/Xcode or UNKNOWN)
- [ ] CORS/Redis vars understood (CORS_ORIGINS, REDIS_URL, ALLOW_LOCALHOST_CORS=false in prod)

## Architecture
- [ ] Entry `expo-router/entry` → app/_layout.tsx (splash/fonts/providers) understood
- [ ] Tab map (Home/Browse/Sell/Cart/Profile + badges) understood
- [ ] AppContext slices (session/books/cart/chats/notifications) understood
- [ ] API trace Screen → lib/mobile-api.ts → Express → Postgres understood
- [ ] Postgres core tables + read-pool routing understood

## Features
- [ ] Major features listed (§9) with screens + status
- [ ] Checkout (eSewa/Khalti) + wallet + chat flows documented
- [ ] Business enums/statuses confirmed with senior (or marked UNKNOWN)

## Security
- [ ] Auth gate status confirmed (currently DISABLED — do not ship as-is)
- [ ] Server 401 enforcement verified on protected /api/*
- [ ] Secure-store usage + refresh/token_version reviewed
- [ ] No secrets in repo; test AdMob IDs noted for replacement

## Deployment
- [ ] EAS profiles (development/preview/production) understood
- [ ] OTA disabled noted; store-release process understood
- [ ] server_dist esbuild + render.yaml sync:false vars checked

## Development
- [ ] `npm run lint`, `typecheck:server`, `npm run test` run; failures noted
- [ ] Coding conventions (TS strict, zod, expo-router groups) understood
- [ ] QUESTIONS-FOR-SENIOR.md top-5 asked; answers recorded
- [ ] First 🟢 task picked (run app / trace API / docs); no 🔴 changes without approval
