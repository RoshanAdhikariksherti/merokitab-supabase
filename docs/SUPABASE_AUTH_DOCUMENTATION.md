# MeroKitab — Supabase Auth Documentation

## 1. Authentication Architecture

MeroKitab uses **Supabase Auth** as its sole identity authority. The custom legacy authentication engine (which used custom JWTs with local Express tokens) has been completely deprecated in favor of Supabase's battle-tested GoTrue implementation.

### Key Capabilities
- **Email + Password Authentication:** Industry-standard Argon2/bcrypt password hashing on the server.
- **SMS Phone Authentication:** OTP delivery to Nepali mobile numbers (+977) via Supabase Auth SMS providers.
- **Google OAuth via PKCE:** Proof Key for Code Exchange (RFC 7636) enabled for mobile clients; tokens return through deep-link redirection (`merokitab://oauthredirect` or `exp://...`).
- **Session Auto-Refresh:** Handled automatically in background via refresh token rotation.
- **Encrypted Local Persistence:** Implemented via `AsyncStorage` / `expo-secure-store` using chunked chunk-storage handlers to prevent key truncation on large payloads (`lib/session-storage-chunks.ts`).

---

## 2. Authentication Lifecycle & Helper Methods

Implementation file: `lib/supabase-auth.ts` and `lib/supabase.ts`.

### Core Auth APIs
```typescript
// 1. Sign in with Email and Password
export async function signIn(email: string, pass: string): Promise<Session | null> {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password: pass,
  });
  if (error) throw error;
  return data.session;
}

// 2. Sign up with Email and Password
export async function signUp(email: string, pass: string, name: string): Promise<void> {
  const { error } = await supabase.auth.signUp({
    email: email.trim().toLowerCase(),
    password: pass,
    options: {
      data: { full_name: name.trim() },
    },
  });
  if (error) throw error;
}

// 3. Reset Password Email
export async function resetPasswordEmail(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo: "merokitab://reset-password",
  });
  if (error) throw error;
}

// 4. Sign Out
export async function signOut(): Promise<void> {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}
```

---

## 3. Database User Synchronization

When a new user signs up in `auth.users`, a PostgreSQL trigger automatically initializes a matching row in `public.profiles`:

```sql
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, email, name, avatar_url, phone, is_verified, created_at, updated_at)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', SPLIT_PART(NEW.email, '@', 1)),
    NEW.raw_user_meta_data->>'avatar_url',
    NEW.phone,
    FALSE,
    NOW(),
    NOW()
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();
```

---

## 4. Protected Routes & Navigation Guards

In `app/_layout.tsx`, navigation state listens to the active session. If an unauthenticated user attempts to access protected routes (such as `/checkout`, `/(tabs)/sell`, `/(tabs)/cart`, or `/edit-profile`), they are gracefully redirected or prompted to sign in with an interactive modal or sheet.
