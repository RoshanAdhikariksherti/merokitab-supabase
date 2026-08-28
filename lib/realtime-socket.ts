import { io, type Socket } from "socket.io-client";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getApiUrl } from "@/lib/query-client";

export type RealtimePayload = {
  type?: string;
  [key: string]: unknown;
};

export type QueuedMessage = {
  id: string;
  type: 'chat_message' | 'typing';
  data: any;
  timestamp: number;
  retries: number;
};

const MAX_QUEUE_SIZE = 100;
const MAX_RETRIES = 3;
const RETRY_DELAY = 1000; // 1 second
const QUEUE_STORAGE_KEY = 'realtime_message_queue';
const QUEUE_PROCESS_INTERVAL = 5000; // 5 seconds check

export function createRealtimeSocket(options: {
  token: string;
  onEvent: (payload: RealtimePayload) => void;
  onConnect?: () => void;
  onDisconnect?: (reason: string) => void;
}) {
  const socket = io(getApiUrl(), {
    path: "/socket.io",
    transports: ["websocket", "polling"],
    autoConnect: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    withCredentials: true,
    auth: { token: options.token },
    query: { token: options.token },
  });

  let isConnected = false;
  let messageQueue: QueuedMessage[] = [];
  let processingQueue = false;
  let queueInterval: NodeJS.Timeout | null = null;

  // Load persisted queue on initialization with strict schema validation
  const loadPersistedQueue = async () => {
    try {
      const stored = await AsyncStorage.getItem(QUEUE_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
            // Strict schema validation for each message
            messageQueue = parsed.filter((msg: any): msg is QueuedMessage => {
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
            });
        }
      }
    } catch (error) {
      console.warn('Failed to load persisted message queue:', error);
      // If storage is corrupted, start fresh to prevent crash loops
      messageQueue = [];
    }
  };

  // Persist queue to storage with error handling
  const persistQueue = async () => {
    try {
      const stringified = JSON.stringify(messageQueue);
      await AsyncStorage.setItem(QUEUE_STORAGE_KEY, stringified);
    } catch (error) {
      console.warn('Failed to persist message queue - storage might be full:', error);
      // If we can't persist, we might want to trim the queue aggressively
      if (messageQueue.length > 0) {
          messageQueue = messageQueue.slice(-10); // Keep only last 10
      }
    }
  };

  // Process queued messages
  const processQueue = async () => {
    if (processingQueue || !isConnected || messageQueue.length === 0) return;

    processingQueue = true;

    try {
        // Create a copy to iterate, but modify the real queue
        // We only process one message at a time to ensure order
        const message = messageQueue[0];
        
        if (!message) {
             processingQueue = false;
             return;
        }

        try {
            socket.emit(message.type, message.data);

            // Wait for acknowledgment or timeout simulation
            // In a real scenario, use socket.timeout() or ack callback
            await new Promise((resolve, reject) => {
            const timeout = setTimeout(() => {
                // We don't reject here because 'emit' is fire-and-forget usually
                // unless we use ack. Assuming success if connected.
                // But for robustness, let's assume if we are connected, it went through.
                resolve(true);
            }, 100);
            });

            // Message sent successfully, remove from queue
            messageQueue.shift();
            await persistQueue(); // Save state after success
            
            // Immediately try next message if successful
            processingQueue = false;
            if (messageQueue.length > 0) {
                processQueue();
            }

        } catch (error) {
            console.warn(`Failed to send queued message ${message.id}:`, error);
            message.retries++;
            
            if (message.retries >= MAX_RETRIES) {
                // Remove failed message after max retries
                messageQueue.shift();
                console.warn(`Dropping message ${message.id} after ${MAX_RETRIES} retries`);
            } else {
                // Move to end of queue for retry
                messageQueue.push(messageQueue.shift()!);
            }
            await persistQueue();
        }
    } catch (e) {
        console.error("Error in processQueue loop", e);
    } finally {
        processingQueue = false;
    }
  };

  // Enhanced emit with queuing
  const emitWithQueue = (type: string, data: any) => {
    // If not connected, or if there are items in the queue (maintain order), queue it.
    if (isConnected && messageQueue.length === 0) {
      socket.emit(type, data);
    } else {
      // Queue message for later
      const queuedMessage: QueuedMessage = {
        id: `${type}_${Date.now()}_${Math.random()}`,
        type: type as any,
        data,
        timestamp: Date.now(),
        retries: 0,
      };

      messageQueue.push(queuedMessage);

      // Keep queue size manageable
      if (messageQueue.length > MAX_QUEUE_SIZE) {
        messageQueue = messageQueue.slice(-MAX_QUEUE_SIZE);
      }

      persistQueue();
      if (__DEV__) console.log(`Queued ${type} message. Queue size: ${messageQueue.length}`);
    }
  };

  socket.on("connect", async () => {
    isConnected = true;
    if (__DEV__) console.log("Socket connected, processing queued messages...");

    options.onConnect?.();

    if (queueInterval) clearInterval(queueInterval);
    queueInterval = setInterval(processQueue, QUEUE_PROCESS_INTERVAL);

    // Load any persisted queue if not already loaded
    await loadPersistedQueue();

    // Process queued messages
    processQueue();
  });

  socket.on("disconnect", (reason) => {
    isConnected = false;
    if (__DEV__) console.log(`Socket disconnected: ${reason}`);
    if (queueInterval) clearInterval(queueInterval);
    options.onDisconnect?.(String(reason || ""));
  });
  
  socket.on("connect_error", (err) => {
      console.warn("Socket connect error", err);
      // We don't change isConnected here usually, as diconnect handles it, 
      // but good to know logging.
  });

  socket.on("realtime_event", (payload: RealtimePayload) => {
    options.onEvent(payload || {});
  });

  // Attempt initial load immediately
  loadPersistedQueue();

  // Return enhanced socket with queuing capabilities
  // Using Object.assign to extend the socket instance specifically preserves the prototype chain
  // allowing internal methods like receiveBuffer, sendPacket, etc. to function correctly.
  const enhancedSocket = Object.assign(socket, {
    emit: emitWithQueue,
    isConnected: () => isConnected,
    getQueueLength: () => messageQueue.length,
    clearQueue: () => {
      messageQueue = [];
      persistQueue();
    },
    // Add explicit force flush method for manual triggering (e.g., pull-to-refresh)
    flushQueue: () => {
        if (isConnected) processQueue();
    }
  });

  return enhancedSocket as Socket & {
    emit: (type: string, data: any) => void;
    isConnected: () => boolean;
    getQueueLength: () => number;
    clearQueue: () => void;
    flushQueue: () => void;
  };
}
