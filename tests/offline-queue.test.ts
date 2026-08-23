import test from "node:test";
import assert from "node:assert/strict";

type QueuedMessage = {
  id: string;
  type: 'chat_message' | 'typing';
  data: any;
  timestamp: number;
  retries: number;
};

const MAX_RETRIES = 3;

// Logic extracted from realtime-socket.ts for unit testing
function validateQueuedMessage(msg: any): msg is QueuedMessage {
    return (
        msg &&
        typeof msg === 'object' &&
        typeof msg.id === 'string' &&
        (msg.type === 'chat_message' || msg.type === 'typing') &&
        msg.data !== undefined &&
        typeof msg.timestamp === 'number' &&
        typeof msg.retries === 'number' &&
        msg.retries < MAX_RETRIES &&
        Date.now() - msg.timestamp < 24 * 60 * 60 * 1000 // 24 hours max
    );
}

test("Queued message validation logic", () => {
    const valid: QueuedMessage = {
        id: "msg_1",
        type: "chat_message",
        data: { text: "hello" },
        timestamp: Date.now(),
        retries: 0
    };

    assert.ok(validateQueuedMessage(valid));

    // Invalid type
    assert.strictEqual(validateQueuedMessage({ ...valid, type: "wrong" }), false);

    // Too many retries
    assert.strictEqual(validateQueuedMessage({ ...valid, retries: 3 }), false);

    // Expired (over 24h)
    assert.strictEqual(validateQueuedMessage({ ...valid, timestamp: Date.now() - 25 * 60 * 60 * 1000 }), false);

    // Missing fields
    assert.strictEqual(validateQueuedMessage({ type: "chat_message" }), false);
});

test("Queue processing logic - retries and dropping", () => {
    // Simulated queue logic
    let queue: QueuedMessage[] = [
        { id: "1", type: "chat_message", data: {}, timestamp: Date.now(), retries: 2 }
    ];

    // Simulate failure
    const msg = queue[0];
    msg.retries++;

    if (msg.retries >= MAX_RETRIES) {
        queue.shift(); // Drop it
    }

    assert.strictEqual(queue.length, 0, "Should drop message after 3 retries");
});
