import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { Platform } from "react-native";
import {
  postAnalyticsErrorApi,
  postAnalyticsEventApi,
  postPerformanceMetricApi,
} from "@/lib/mobile-api";

type EventEnvelope = {
  kind: "event";
  payload: {
    sessionId: string;
    eventName: string;
    screenName?: string;
    buttonName?: string;
    funnelName?: string;
    funnelStep?: string;
    properties?: Record<string, unknown>;
    platform?: string;
    appVersion?: string;
    deviceOs?: string;
    networkState?: string;
  };
};

type ErrorEnvelope = {
  kind: "error";
  payload: {
    sessionId: string;
    errorName?: string;
    errorMessage: string;
    errorStack?: string;
    screenName?: string;
    source?: string;
    severity?: string;
    context?: Record<string, unknown>;
    platform?: string;
    appVersion?: string;
  };
};

type PerformanceEnvelope = {
  kind: "performance";
  payload: {
    sessionId: string;
    metricName: string;
    durationMs: number;
    screenName?: string;
    category?: string;
    context?: Record<string, unknown>;
    platform?: string;
    appVersion?: string;
  };
};

type QueueEnvelope = EventEnvelope | ErrorEnvelope | PerformanceEnvelope;

const ANALYTICS_SESSION_KEY = "mk_analytics_session";
const ANALYTICS_QUEUE_KEY = "mk_analytics_queue";
const MAX_QUEUE_SIZE = 250;
const ANALYTICS_ENABLED = process.env.EXPO_PUBLIC_ANALYTICS_ENABLED !== "false";

let initDone = false;
let flushInProgress = false;
let sessionPromise: Promise<string> | null = null;
let activeUserId = "";
let activeScreenName = "";

function runtimeAppVersion() {
  const expoConfigVersion = (Constants.expoConfig?.version || "").trim();
  if (expoConfigVersion) return expoConfigVersion;

  const runtimeVersion =
    typeof Constants.expoConfig?.runtimeVersion === "string"
      ? Constants.expoConfig.runtimeVersion
      : "";

  if (runtimeVersion.trim()) return runtimeVersion.trim();
  return "unknown";
}

function runtimeDeviceOs() {
  const systemVersion = (Platform.Version ?? "unknown").toString();
  return `${Platform.OS}-${systemVersion}`;
}

function analyticsMeta() {
  return {
    platform: Platform.OS,
    appVersion: runtimeAppVersion(),
    deviceOs: runtimeDeviceOs(),
  };
}

async function getOrCreateSessionId() {
  if (sessionPromise) return sessionPromise;

  sessionPromise = (async () => {
    const existing = (await AsyncStorage.getItem(ANALYTICS_SESSION_KEY))?.trim();
    if (existing) return existing;

    const generated = `sess-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    await AsyncStorage.setItem(ANALYTICS_SESSION_KEY, generated);
    return generated;
  })();

  return sessionPromise;
}

async function readQueue(): Promise<QueueEnvelope[]> {
  const raw = await AsyncStorage.getItem(ANALYTICS_QUEUE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as QueueEnvelope[];
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(-MAX_QUEUE_SIZE);
  } catch {
    return [];
  }
}

async function writeQueue(queue: QueueEnvelope[]) {
  const trimmed = queue.slice(-MAX_QUEUE_SIZE);
  await AsyncStorage.setItem(ANALYTICS_QUEUE_KEY, JSON.stringify(trimmed));
}

async function enqueue(envelope: QueueEnvelope) {
  const queue = await readQueue();
  queue.push(envelope);
  await writeQueue(queue);
}

async function sendEnvelope(envelope: QueueEnvelope) {
  if (envelope.kind === "event") {
    await postAnalyticsEventApi(envelope.payload);
    return;
  }
  if (envelope.kind === "error") {
    await postAnalyticsErrorApi(envelope.payload);
    return;
  }
  await postPerformanceMetricApi(envelope.payload);
}

export async function flushAnalyticsQueue() {
  if (!ANALYTICS_ENABLED) return;
  if (flushInProgress) return;
  flushInProgress = true;

  try {
    const queue = await readQueue();
    if (!queue.length) return;

    const remaining: QueueEnvelope[] = [];

    for (let i = 0; i < queue.length; i += 1) {
      const current = queue[i];
      try {
        await sendEnvelope(current);
      } catch {
        remaining.push(...queue.slice(i));
        break;
      }
    }

    await writeQueue(remaining);
  } finally {
    flushInProgress = false;
  }
}

let globalErrorHookInstalled = false;

function installGlobalErrorHooks() {
  if (globalErrorHookInstalled) return;
  globalErrorHookInstalled = true;

  const globalAny = globalThis as unknown as {
    ErrorUtils?: {
      getGlobalHandler?: () => (error: any, isFatal?: boolean) => void;
      setGlobalHandler?: (handler: (error: any, isFatal?: boolean) => void) => void;
    };
    addEventListener?: (type: string, listener: (event: any) => void) => void;
  };

  const errorUtils = globalAny.ErrorUtils;
  if (errorUtils?.getGlobalHandler && errorUtils?.setGlobalHandler) {
    const originalHandler = errorUtils.getGlobalHandler();
    errorUtils.setGlobalHandler((error, isFatal) => {
      void trackAppError(error, {
        source: isFatal ? "crash" : "js",
        severity: isFatal ? "fatal" : "error",
        screenName: activeScreenName,
      });
      if (typeof originalHandler === "function") {
        originalHandler(error, isFatal);
      }
    });
  }

  if (typeof globalAny.addEventListener === "function") {
    globalAny.addEventListener("unhandledrejection", (event: any) => {
      const reason = event?.reason;
      const message =
        reason instanceof Error
          ? reason.message
          : typeof reason === "string"
            ? reason
            : "Unhandled promise rejection";
      void trackAppError(reason instanceof Error ? reason : new Error(message), {
        source: "promise",
        severity: "error",
        screenName: activeScreenName,
      });
    });
  }
}

export async function initAnalyticsMonitoring() {
  if (!ANALYTICS_ENABLED) return;
  if (initDone) return;
  initDone = true;
  await getOrCreateSessionId();
  installGlobalErrorHooks();
  await flushAnalyticsQueue();
}

export function setAnalyticsUserId(userId: string | null | undefined) {
  activeUserId = (userId || "").trim();
}

function baseProperties(extra?: Record<string, unknown>) {
  if (!activeUserId && !extra) return undefined;
  return {
    ...(activeUserId ? { userId: activeUserId } : {}),
    ...(extra || {}),
  };
}

export async function trackEvent(eventName: string, options?: {
  screenName?: string;
  buttonName?: string;
  properties?: Record<string, unknown>;
}) {
  if (!ANALYTICS_ENABLED) return;
  const cleanEventName = eventName.trim();
  if (!cleanEventName) return;

  const sessionId = await getOrCreateSessionId();
  const meta = analyticsMeta();
  const envelope: EventEnvelope = {
    kind: "event",
    payload: {
      sessionId,
      eventName: cleanEventName,
      screenName: options?.screenName || activeScreenName,
      buttonName: options?.buttonName,
      properties: baseProperties(options?.properties),
      platform: meta.platform,
      appVersion: meta.appVersion,
      deviceOs: meta.deviceOs,
    },
  };

  await enqueue(envelope);
  void flushAnalyticsQueue();
}

export async function trackScreenVisit(screenName: string, properties?: Record<string, unknown>) {
  if (!ANALYTICS_ENABLED) return;
  const normalized = screenName.trim();
  if (!normalized) return;
  activeScreenName = normalized;
  await trackEvent("screen_view", { screenName: normalized, properties });
}

export async function trackButtonClick(buttonName: string, options?: {
  screenName?: string;
  properties?: Record<string, unknown>;
}) {
  if (!ANALYTICS_ENABLED) return;
  const cleanButtonName = buttonName.trim();
  if (!cleanButtonName) return;
  await trackEvent("button_click", {
    screenName: options?.screenName,
    buttonName: cleanButtonName,
    properties: options?.properties,
  });
}

export async function trackFunnelStep(funnelName: string, funnelStep: string, properties?: Record<string, unknown>) {
  if (!ANALYTICS_ENABLED) return;
  const cleanFunnelName = funnelName.trim();
  const cleanFunnelStep = funnelStep.trim();
  if (!cleanFunnelName || !cleanFunnelStep) return;

  const sessionId = await getOrCreateSessionId();
  const meta = analyticsMeta();
  const envelope: EventEnvelope = {
    kind: "event",
    payload: {
      sessionId,
      eventName: "funnel_step",
      screenName: activeScreenName,
      funnelName: cleanFunnelName,
      funnelStep: cleanFunnelStep,
      properties: baseProperties(properties),
      platform: meta.platform,
      appVersion: meta.appVersion,
      deviceOs: meta.deviceOs,
    },
  };

  await enqueue(envelope);
  void flushAnalyticsQueue();
}

export async function trackAppError(
  error: unknown,
  options?: {
    source?: string;
    severity?: string;
    screenName?: string;
    context?: Record<string, unknown>;
  },
) {
  if (!ANALYTICS_ENABLED) return;
  const sessionId = await getOrCreateSessionId();
  const meta = analyticsMeta();

  const asError = error instanceof Error ? error : new Error(String(error));
  const envelope: ErrorEnvelope = {
    kind: "error",
    payload: {
      sessionId,
      errorName: asError.name || "Error",
      errorMessage: asError.message || "Unknown app error",
      errorStack: asError.stack || "",
      screenName: options?.screenName || activeScreenName,
      source: options?.source || "js",
      severity: options?.severity || "error",
      context: baseProperties(options?.context),
      platform: meta.platform,
      appVersion: meta.appVersion,
    },
  };

  await enqueue(envelope);
  void flushAnalyticsQueue();
}

export async function trackApiFailure(endpoint: string, error: unknown, context?: Record<string, unknown>) {
  if (!ANALYTICS_ENABLED) return;
  await trackEvent("api_failure", {
    screenName: activeScreenName,
    properties: {
      endpoint,
      ...(context || {}),
    },
  });

  await trackAppError(error, {
    source: "api",
    severity: "error",
    context: {
      endpoint,
      ...(context || {}),
    },
  });
}

export async function trackPerformanceMetric(
  metricName: string,
  durationMs: number,
  options?: {
    screenName?: string;
    category?: string;
    context?: Record<string, unknown>;
  },
) {
  if (!ANALYTICS_ENABLED) return;
  if (!metricName.trim() || !Number.isFinite(durationMs) || durationMs < 0) return;

  const sessionId = await getOrCreateSessionId();
  const meta = analyticsMeta();
  const envelope: PerformanceEnvelope = {
    kind: "performance",
    payload: {
      sessionId,
      metricName: metricName.trim(),
      durationMs,
      screenName: options?.screenName || activeScreenName,
      category: options?.category || "app",
      context: baseProperties(options?.context),
      platform: meta.platform,
      appVersion: meta.appVersion,
    },
  };

  await enqueue(envelope);
  void flushAnalyticsQueue();
}

export async function trackMeasuredAsync<T>(
  metricName: string,
  task: () => Promise<T>,
  options?: {
    screenName?: string;
    category?: string;
    context?: Record<string, unknown>;
  },
): Promise<T> {
  const start = Date.now();
  try {
    return await task();
  } finally {
    await trackPerformanceMetric(metricName, Date.now() - start, options);
  }
}
