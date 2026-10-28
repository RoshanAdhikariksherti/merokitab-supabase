# QA Performance Report — Mero Kitab

Method: static analysis + build/tooling evidence. No on-device measurement (BLOCKED — no emulator/device; see BUG-002).

## Verified positives
- Tabs: `lazy:true`, `freezeOnBlur:true` (app/(tabs)/_layout.tsx:73-75) — limits initial mount cost.
- Hermes + `newArchEnabled:true` (app.json) — faster startup vs JSC/old arch.
- Server: `compression()` middleware; Cache-Control on /uploads (server/routes/index.ts); Redis `remember()` cache helper (server/redis.ts:151).
- Logging sampled in prod (API_LOG_SAMPLE_RATE default 0.05; slow threshold 750ms) — low overhead.

## Risks (static, need measurement)
1. **God-context re-renders** — context/AppContext.tsx (2758 lines) feeds tabs + badges; any slice update can re-render tab bar. Fix: split providers + memoized selectors; verify with React DevTools profiler.
2. **Image weight** — book photos via image-picker; confirm expo-image disk/memory cache + manipulator downscale caps; audit ScrollView-vs-FlatList in browse lists.
3. **Bundle size** — web + native; run `npx expo export` + bundle analyzer; confirm test AdMob + unused deps (e.g., patches/) aren't inflating.
4. **Chat polling vs socket** — prefer Socket.io events over polling; check duplicate /api/chats fetch on refocus.
5. **DB hotspots** — books FTS GIN + geo/order composites exist; confirm slow-query log in staging before release.

## Blocked measurements
Cold start, screen transition, list scroll FPS, API p50/p95, memory over 30-min session, bundle bytes — all NOT TESTED (need device + staging backend).

## Recommendation
Do not claim perf readiness. Next: boot emulator, record baseline (cold start, browse scroll, image upload), then fix god-context + image caps first (highest expected impact).
