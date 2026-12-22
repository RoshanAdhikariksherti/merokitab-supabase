/**
 * Unit tests for the telemetry routing branch in lib/supabase-data.ts (telemetryTarget, exercised
 * through the public postAnalyticsEventsBatch). Three cases:
 *   1. flag OFF + logged out      → insert is DROPPED (no client touched, no 401 possible)
 *   2. flag ON  + logged out      → routes through telemetryClient with user_id null
 *   3. authenticated (valid)      → routes through the main supabase client with the real user_id
 *
 * @/lib/supabase is mocked so no real GoTrueClient / network is created; the heavy cloudinary and
 * media-optimizer imports (unused by the telemetry path) are stubbed to keep the module load clean.
 */
jest.mock("@/lib/supabase", () => {
  const supabaseInsert = jest.fn(() => Promise.resolve({ error: null, data: [] }));
  const telemetryInsert = jest.fn(() => Promise.resolve({ error: null }));
  return {
    supabase: {
      auth: { getSession: jest.fn(() => Promise.resolve({ data: { session: null } })) },
      from: jest.fn(() => ({ insert: supabaseInsert })),
      functions: { invoke: jest.fn() },
    },
    telemetryClient: {
      from: jest.fn(() => ({ insert: telemetryInsert })),
    },
    getSupabaseProjectUrl: () => "https://test.supabase.co",
    getSupabaseAnonKey: () => "anon-key",
    isSupabaseConfigured: () => true,
    // Exposed so the test can inspect the shared insert spies.
    __insert: { supabase: supabaseInsert, telemetry: telemetryInsert },
  };
});

jest.mock("@/lib/cloudinary", () => ({
  uploadCloudinaryMedia: jest.fn(),
  deleteCloudinaryAsset: jest.fn(),
}));

jest.mock("@/lib/media-optimizer", () => ({
  optimizeImageForUpload: jest.fn(),
  optimizePdfForUpload: jest.fn(),
  MAX_IMAGE_SIZE_BYTES: 3 * 1024 * 1024,
}));

import { postAnalyticsEventsBatch, type AnalyticsEventPayload } from "@/lib/supabase-data";

const sb = jest.requireMock("@/lib/supabase");
const supabase = sb.supabase;
const telemetryClient = sb.telemetryClient;
const supabaseInsert = sb.__insert.supabase as jest.Mock;
const telemetryInsert = sb.__insert.telemetry as jest.Mock;

const EVENT: AnalyticsEventPayload = {
  sessionId: "sess-1",
  eventName: "screen_view",
  screenName: "home",
};

function loggedInSession(userId: string) {
  return {
    data: {
      session: {
        access_token: "valid-token",
        // comfortably in the future so telemetryTarget treats it as stillValid
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: userId },
      },
    },
  };
}

function loggedOut() {
  return { data: { session: null } };
}

// Session object is present but its access token already expired → telemetryTarget's stillValid
// guard treats it as logged-out (this is the boot-401 scenario the flag must not re-trigger).
function staleSession(userId: string) {
  return {
    data: {
      session: {
        access_token: "expired-token",
        expires_at: Math.floor(Date.now() / 1000) - 120, // already in the past
        user: { id: userId },
      },
    },
  };
}

const ORIGINAL_FLAG = process.env.EXPO_PUBLIC_TELEMETRY_ANON_ENABLED;

beforeEach(() => {
  supabase.from.mockClear();
  telemetryClient.from.mockClear();
  supabaseInsert.mockClear();
  telemetryInsert.mockClear();
  supabase.auth.getSession.mockReset();
});

afterAll(() => {
  if (ORIGINAL_FLAG === undefined) {
    delete process.env.EXPO_PUBLIC_TELEMETRY_ANON_ENABLED;
  } else {
    process.env.EXPO_PUBLIC_TELEMETRY_ANON_ENABLED = ORIGINAL_FLAG;
  }
});

describe("telemetry routing (telemetryTarget via postAnalyticsEventsBatch)", () => {
  it("drops anon events when the flag is OFF (no client touched, so no boot 401)", async () => {
    process.env.EXPO_PUBLIC_TELEMETRY_ANON_ENABLED = "false";
    supabase.auth.getSession.mockResolvedValueOnce(loggedOut());

    const result = await postAnalyticsEventsBatch([EVENT]);

    expect(result).toEqual({ accepted: true, count: 0 });
    expect(supabase.from).not.toHaveBeenCalled();
    expect(telemetryClient.from).not.toHaveBeenCalled();
    expect(supabaseInsert).not.toHaveBeenCalled();
    expect(telemetryInsert).not.toHaveBeenCalled();
  });

  it("routes logged-out events through telemetryClient with user_id null when the flag is ON", async () => {
    process.env.EXPO_PUBLIC_TELEMETRY_ANON_ENABLED = "true";
    supabase.auth.getSession.mockResolvedValueOnce(loggedOut());

    const result = await postAnalyticsEventsBatch([EVENT]);

    expect(result).toEqual({ accepted: true, count: 1 });
    expect(telemetryClient.from).toHaveBeenCalledWith("analytics_events");
    expect(telemetryInsert).toHaveBeenCalledTimes(1);
    const rows = telemetryInsert.mock.calls[0][0];
    expect(rows[0].user_id).toBeNull();
    // main client must never be used for an anon insert
    expect(supabase.from).not.toHaveBeenCalled();
    expect(supabaseInsert).not.toHaveBeenCalled();
  });

  it("routes authenticated events through the main supabase client with the real user_id", async () => {
    // Authenticated path takes precedence regardless of the anon flag.
    process.env.EXPO_PUBLIC_TELEMETRY_ANON_ENABLED = "true";
    supabase.auth.getSession.mockResolvedValueOnce(loggedInSession("user-abc"));

    const result = await postAnalyticsEventsBatch([EVENT]);

    expect(result).toEqual({ accepted: true, count: 1 });
    expect(supabase.from).toHaveBeenCalledWith("analytics_events");
    expect(supabaseInsert).toHaveBeenCalledTimes(1);
    const rows = supabaseInsert.mock.calls[0][0];
    expect(rows[0].user_id).toBe("user-abc");
    // telemetry client must not be used when a valid session exists
    expect(telemetryClient.from).not.toHaveBeenCalled();
    expect(telemetryInsert).not.toHaveBeenCalled();
  });

  it("drops a stale (expired) session when the flag is OFF — no client touched, no 401", async () => {
    process.env.EXPO_PUBLIC_TELEMETRY_ANON_ENABLED = "false";
    supabase.auth.getSession.mockResolvedValueOnce(staleSession("user-abc"));

    const result = await postAnalyticsEventsBatch([EVENT]);

    expect(result).toEqual({ accepted: true, count: 0 });
    expect(supabase.from).not.toHaveBeenCalled();
    expect(telemetryClient.from).not.toHaveBeenCalled();
    expect(supabaseInsert).not.toHaveBeenCalled();
    expect(telemetryInsert).not.toHaveBeenCalled();
  });

  it("anon-routes a stale (expired) session through telemetryClient when the flag is ON", async () => {
    process.env.EXPO_PUBLIC_TELEMETRY_ANON_ENABLED = "true";
    supabase.auth.getSession.mockResolvedValueOnce(staleSession("user-abc"));

    const result = await postAnalyticsEventsBatch([EVENT]);

    expect(result).toEqual({ accepted: true, count: 1 });
    expect(telemetryClient.from).toHaveBeenCalledWith("analytics_events");
    expect(telemetryInsert).toHaveBeenCalledTimes(1);
    const rows = telemetryInsert.mock.calls[0][0];
    expect(rows[0].user_id).toBeNull();
    // an expired token must never be used to write as the main client's user
    expect(supabase.from).not.toHaveBeenCalled();
    expect(supabaseInsert).not.toHaveBeenCalled();
  });
});
