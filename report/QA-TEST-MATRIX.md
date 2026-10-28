# QA Test Case Matrix — Mero Kitab

Status legend: VERIFIED (executed), FAILED (executed, broken), BLOCKED (env/test-data), NOT TESTED (no device/backend), UNKNOWN.

| ID | Module | Test | Preconditions | Steps | Expected | Actual | Status | Severity |
|----|--------|------|---------------|-------|----------|--------|--------|----------|
| ENV-001 | Env | Node/npm versions | Repo checkout | `node -v; npm -v` | Node >= 20 | Node v24.13.1, npm 11.8.0 | VERIFIED | Low |
| ENV-002 | Env | Java for Gradle | JDK installed | `java -version` | JDK 17 (AGP) | OpenJDK 25.0.2 | VERIFIED* | High |
| ENV-003 | Env | Android SDK/adb | SDK present | Check ANDROID_HOME, adb | adb runnable | ANDROID_HOME set; adb NOT on PATH | FAILED | High |
| ENV-004 | Env | Env files present | Repo checkout | Test-Path .env/.env.example/.env.test | All exist | All True | VERIFIED | Low |
| ENV-005 | Env | Expo CLI | npm i done | `npx expo --version` | Runs | 54.0.27 | VERIFIED | Low |
| BUILD-001 | Build | Server typecheck | Deps installed | `npm run typecheck:server` | 0 errors | 0 errors | VERIFIED | — |
| BUILD-002 | Build | Client typecheck | Deps installed | `npx tsc --noEmit` | 0 errors | 0 errors | VERIFIED | — |
| BUILD-003 | Build | Server unit suite | Deps installed | `npm test` | All pass | 5199 pass, 0 fail (6 suites) | VERIFIED | — |
| BUILD-004 | Build | Validation+sanitize subset | Deps installed | tsx --test validation, sanitize | All pass | 18/18 pass | VERIFIED | — |
| START-001 | Startup | Expo/Metro boot | Deps installed | `npx expo start` (90s window) | Bundler serves, no crash | Metro reached "Waiting on http://localhost:8081", no errors | PARTIALLY WORKING | Medium |
| START-002 | Startup | App launch on device | Emulator/device | Boot + load bundle | App renders | No emulator/device available | BLOCKED | High |
| SMOKE-001 | Smoke | Cold launch home | App installed | Launch → home tab | Home renders, no crash | Cannot execute without device | NOT TESTED | High |
| NAV-001 | Nav | Tab switching (5 tabs) | App running | Tap Home/Browse/Sell/Cart/Profile | Correct screen + badges | Static only: routes verified in code | NOT TESTED | Medium |
| NAV-002 | Nav | Protected-route bypass | Logged out | Directly open /wallet, /checkout | Redirect to /login | Gate DISABLED in code (app/_layout.tsx:137) → bypass expected | FAILED | Critical |
| AUTH-001 | Auth | Invalid login rejected | Backend up | POST /api/auth/login bad creds | 401 + error UI | Rate limiter (5/min) + zod verified in code; live call not run | NOT TESTED | High |
| AUTH-002 | Auth | Brute-force protection | Backend up | 6 rapid logins | 429 after 5 | Limiter configured server/index.ts:165-169; live not run | NOT TESTED | Medium |
| AUTH-003 | Auth | Refresh token flow | Valid session | Expire access, call /api/auth/refresh | New access token | refresh_tokens table + limiter exist; live not run | NOT TESTED | High |
| AUTH-004 | Auth | OAuth Google | Client IDs set | Tap Google login | Session created | expo-auth-session present; IDs unconfirmed | NOT TESTED | High |
| API-001 | API | Books list contract | Backend up | GET /api/books | 200 + schema | Route registered (books.ts); live not run | NOT TESTED | High |
| API-002 | API | Unauth order create | Logged out | POST /api/orders no token | 401 | Middleware exists (middleware.ts) — verify live | NOT TESTED | Critical |
| API-003 | API | Rate-limit 429 | Backend up | Flood /api/* | 429 JSON | apiLimiter configured; live not run | NOT TESTED | Medium |
| API-004 | API | Swagger docs serve | Server running | GET /api-docs | UI loads | Configured server/index.ts:383-413; live not run | NOT TESTED | Low |
| DATA-001 | Data | UI→API→DB consistency | Backend+DB | Create book, re-read | Same data everywhere | Schema + indexes verified; live not run | NOT TESTED | High |
| SEC-001 | Security | No private keys in app/ | Repo checkout | Pattern scan | None found | None found (scan executed) | VERIFIED | — |
| SEC-002 | Security | No EXPO_PUBLIC secrets in lib/ | Repo checkout | Pattern scan | None found | None found (scan executed) | VERIFIED | — |
| SEC-003 | Security | Dependency vulns | Deps installed | `npm audit --omit=dev` | 0 critical/high | 37 vulns (27 mod, 9 high, 1 crit) | FAILED | High |
| PERF-001 | Perf | Startup/bundle profile | App running | Measure cold start | Baseline recorded | No device → no measurement | BLOCKED | Medium |
| A11Y-001 | A11y | Tab labels/testIDs | Code review | Inspect (tabs)/_layout | Labels present | testIDs tab-home/browse/sell/cart/profile present | VERIFIED | Low |
| A11Y-002 | A11y | Screen-reader full pass | Device + reader | Traverse all screens | All announced | No device | NOT TESTED | Medium |
| REL-001 | Release | No test AdMob IDs in prod | Release build | Inspect app.json | Prod IDs | Test IDs ca-app-pub-3940256099942544 present | FAILED | Medium |
| REL-002 | Release | OTA/update policy | Config review | Inspect app.json | Defined | updates.enabled=false (verified) | VERIFIED | Low |

\* ENV-002 VERIFIED as environment fact; Gradle incompatibility itself NOT TESTED (no build attempted).
