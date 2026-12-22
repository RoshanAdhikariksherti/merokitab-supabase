/**
 * Verifies the background/foreground control added to the chat realtime controller:
 *   - the presence heartbeat (touchPresence DB write) runs while active
 *   - setActive(false) stops the heartbeat + untracks (no periodic writes in background)
 *   - setActive(true) re-tracks + resumes the heartbeat
 *   - disconnect() tears the channel down and stops everything
 * No real Supabase / network is created.
 */
jest.mock("@/lib/supabase", () => {
  const channel: any = {
    on: jest.fn(),
    subscribe: jest.fn(),
    track: jest.fn(() => Promise.resolve()),
    untrack: jest.fn(() => Promise.resolve()),
    send: jest.fn(() => Promise.resolve()),
    presenceState: jest.fn(() => ({})),
  };
  channel.on.mockReturnValue(channel);
  channel.subscribe.mockImplementation((cb: any) => {
    cb("SUBSCRIBED", null);
    return channel;
  });
  return {
    __channel: channel,
    supabase: {
      channel: jest.fn(() => channel),
      removeChannel: jest.fn(() => Promise.resolve()),
    },
  };
});

jest.mock("@/lib/supabase-data", () => ({
  touchPresence: jest.fn(() => Promise.resolve({ lastSeenAt: "now" })),
}));

import { subscribeToChatRealtime } from "@/lib/realtime-chat";

const sb = jest.requireMock("@/lib/supabase");
const channel = sb.__channel;
const { touchPresence } = jest.requireMock("@/lib/supabase-data");

describe("realtime-chat setActive (background control)", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    channel.on.mockClear();
    channel.subscribe.mockClear();
    channel.track.mockClear();
    channel.untrack.mockClear();
    channel.send.mockClear();
    touchPresence.mockClear();
    sb.supabase.removeChannel.mockClear();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("tracks + writes presence on subscribe, then heartbeats every 90s while active", () => {
    const c = subscribeToChatRealtime({ userId: "u1", onEvent: () => {} });

    // SUBSCRIBED callback tracks presence + one DB write
    expect(channel.track).toHaveBeenCalledTimes(1);
    expect(touchPresence).toHaveBeenCalledWith(true);
    const afterJoin = touchPresence.mock.calls.length;

    // one 90s tick → another presence write
    jest.advanceTimersByTime(90_000);
    expect(touchPresence.mock.calls.length).toBe(afterJoin + 1);

    c.disconnect();
  });

  it("setActive(false) stops the heartbeat + untracks; setActive(true) resumes", () => {
    const c = subscribeToChatRealtime({ userId: "u1", onEvent: () => {} });
    const beforePause = touchPresence.mock.calls.length;

    c.setActive(false);
    expect(channel.untrack).toHaveBeenCalled();
    expect(touchPresence).toHaveBeenLastCalledWith(false);

    // while backgrounded, no periodic touchPresence(true) writes happen
    const afterPause = touchPresence.mock.calls.length;
    jest.advanceTimersByTime(180_000); // two heartbeat windows
    const onlineWritesDuringPause = touchPresence.mock.calls
      .slice(afterPause)
      .filter((a: any[]) => a[0] === true).length;
    expect(onlineWritesDuringPause).toBe(0);
    expect(touchPresence.mock.calls.length).toBe(afterPause); // nothing at all fired

    // resume
    c.setActive(true);
    expect(channel.track).toHaveBeenCalledTimes(2);
    expect(touchPresence).toHaveBeenLastCalledWith(true);
    const afterResume = touchPresence.mock.calls.length;
    jest.advanceTimersByTime(90_000);
    expect(touchPresence.mock.calls.length).toBeGreaterThan(afterResume);

    c.disconnect();
  });

  it("setActive is idempotent and disconnect stops everything", () => {
    const c = subscribeToChatRealtime({ userId: "u1", onEvent: () => {} });
    c.setActive(false);
    c.setActive(false); // no-op
    c.setActive(true);
    c.setActive(true); // no-op
    const untrackAfterResume = channel.untrack.mock.calls.length;
    c.disconnect();
    expect(sb.supabase.removeChannel).toHaveBeenCalledTimes(1);
    // no further heartbeat writes after disconnect
    const before = touchPresence.mock.calls.length;
    jest.advanceTimersByTime(300_000);
    expect(touchPresence.mock.calls.length).toBe(before);
    expect(channel.untrack.mock.calls.length).toBe(untrackAfterResume + 1); // disconnect untracks once
  });
});
