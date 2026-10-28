# Questions for Senior Developer

## 🎯 Priority Order: High → Medium → Low

### Architecture Questions (HIGH)

1. **Authentication Gate**: The navigation gate in `_layout.tsx` has a comment stating "Auth gate disabled: all routes are public, no login check." Is this intentional for MVP, or should authentication be re-enabled before production? What is the intended auth flow?

2. **Navigation Structure**: Why is the tab navigator defined as a file group `(tabs)` instead of using `createBottomTabNavigator` from React Navigation? What are the trade-offs?

3. **State Management Choice**: The project uses custom `AppContext` instead of Redux, Zustand, or TanStack Query. What was the reasoning? Are there plans to introduce a more sophisticated state management solution?

4. **Expo Configuration**: Why are `experiments: { typedRoutes: true, reactCompiler: true }` enabled? Are these stable in the Expo version being used (^54.0.37)?

### Business Questions (HIGH)

5. **Business Model**: What is the exact business model for Mero Kitab? Who are the primary users (buyers vs sellers) and what revenue streams exist ( commissions, ads, premium features)?

6. **Missing Features**: What features were planned but not yet implemented? The audit mentions "Missing functionality" - can you outline the roadmap?

7. **User Roles**: Beyond "user" and "owner"/"admin", are there other role types (seller, moderator, etc.) and what permissions do they have?

### Backend Questions (HIGH)

8. **Database Choice**: Why PostgreSQL over alternatives (MongoDB, Firebase Firestore)? Are there scalability considerations?

9. **Redis Dependency**: REDIS_URL is required in production. What Redis features are critical (caching, rate limiting, session storage)? Can the app function without Redis in a pinch?

10. **API Rate Limiting**: Multiple rate limiters are configured. Are the current thresholds (e.g., 3 signups/15min, 5 logins/60min) based on load testing or arbitrary values?

11. **Sentry Configuration**: SENTRY_DSN is optional. Has Sentry been set up in production? Are there concerns about PII leakage in error logs?

### Database Questions (MEDIUM)

12. **Schema Evolution**: The `ensureLegacyColumns()` function adds many columns conditionally. What is the migration strategy for existing deployments? Is this an evolving schema from a previous version?

13. **Read/Write Split**: There's a `databaseReadUrl` configuration. Is read replication used? How are read/write routes differentiated in the code?

14. **Index Strategy**: Over 30 indexes are defined. Are there any missing indexes that are causing performance bottlenecks in production queries?

### Security Questions (MEDIUM)

15. **Authentication Disabled**: If the auth gate is disabled, how is user data protected? Are there other security measures compensating for this?

16. **CORS Production**: The code warns if `ALLOW_LOCALHOST_CORS=true` in production. What CORS configuration is expected in production?

17. **Secure Storage**: Are Expo Secure Store keys being used correctly for JWT refresh tokens? Any risk of data leakage?

18. **HTTPS Enforcement**: The `setupHttpsEnforcement` function allows insecure HTTP for local IPs. Is this intentional for development workflows?

### Deployment Questions (MEDIUM)

19. **EAS Build Profiles**: What's the difference between development, preview, and production profiles? Can a development build be submitted to the App Store?

20. **Update Strategy**: `updates.enabled: false` in app.json. Is updates disabled permanently, or will they be enabled for hotfixes later?

21. **Android/iOS Signing**: Who manages the keystore / Apple Developer certificates? Is this handled by EAS or manually?

### Testing Questions (MEDIUM)

22. **Test Coverage**: Current Jest tests exist but coverage appears limited. Which areas are most critical to test (auth, book CRUD, orders, chat)?

23. **Detox E2E**: Are Detox tests passing? What user flows do they cover?

24. **Manual Testing**: What manual testing steps are required before each release?

### Product Questions (LOW)

25. **Roadmap**: What are the top 3 features planned for the next 3 months?

26. **User Feedback**: What's the most common user complaint or requested feature from analytics?

27. **Competitive Landscape**: How does Mero Kitab differentiate from existing book marketplace apps?

28. **API Versioning**: Is the API versioned? How are breaking changes handled?

### Unknown/Unclear Areas (ANY)

29. **Anything from the audit marked "REQUIRES CONFIRMATION" or "UNKNOWN"** - please clarify.

30. **Any secrets or credentials** that should not be discussed in this file - how should they be managed?

---

## 📋 How to Answer

- Provide concise answers (1-2 paragraphs each)
- Reference exact file paths or line numbers when possible
- Mark any answers as "ASSUMED" vs "CONFIRMED"
- For security-sensitive questions, provide high-level explanations only
- If uncertain, say "UNKNOWN" and explain what information is needed