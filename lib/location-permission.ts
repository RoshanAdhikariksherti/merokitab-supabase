import { Platform } from "react-native";
import * as ExpoLocation from "expo-location";

export type LocationFailureReason =
  | "permission_denied"
  | "insecure_context"
  | "unavailable"
  | "timeout"
  | "services_off"
  | "unknown";

export type LocationRequestResult =
  | {
      granted: true;
      latitude: number;
      longitude: number;
    }
  | {
      granted: false;
      reason: LocationFailureReason;
    };

function isLocalhost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

async function requestWebLocation(): Promise<LocationRequestResult> {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return { granted: false, reason: "unavailable" };
  }

  const insecureContext = !window.isSecureContext && !isLocalhost(window.location.hostname);

  if (!navigator.geolocation) {
    return { granted: false, reason: "unavailable" };
  }

  const permissionsApi = (navigator as Navigator & {
    permissions?: { query: (desc: PermissionDescriptor) => Promise<PermissionStatus> };
  }).permissions;

  if (permissionsApi?.query) {
    try {
      const state = await permissionsApi.query({ name: "geolocation" as PermissionName });
      if (state.state === "denied") {
        return { granted: false, reason: "permission_denied" };
      }
    } catch {
      // Some browsers do not fully support the Permissions API for geolocation.
    }
  }

  return new Promise<LocationRequestResult>((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          granted: true,
          latitude: Number(position.coords.latitude.toFixed(6)),
          longitude: Number(position.coords.longitude.toFixed(6)),
        });
      },
      (error) => {
        if (insecureContext) {
          resolve({ granted: false, reason: "insecure_context" });
          return;
        }
        if (error.code === error.PERMISSION_DENIED) {
          resolve({ granted: false, reason: "permission_denied" });
          return;
        }
        if (error.code === error.TIMEOUT) {
          resolve({ granted: false, reason: "timeout" });
          return;
        }
        if (error.code === error.POSITION_UNAVAILABLE) {
          resolve({ granted: false, reason: "services_off" });
          return;
        }
        resolve({ granted: false, reason: "unknown" });
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      },
    );
  });
}

async function requestNativeLocation(): Promise<LocationRequestResult> {
  try {
    const permission = await ExpoLocation.requestForegroundPermissionsAsync();
    if (permission.status !== "granted") {
      return { granted: false, reason: "permission_denied" };
    }

    let coords = null as ExpoLocation.LocationObject | null;
    try {
      coords = await ExpoLocation.getCurrentPositionAsync({ accuracy: ExpoLocation.Accuracy.Highest });
    } catch {
      const lastKnown = await ExpoLocation.getLastKnownPositionAsync();
      if (lastKnown) coords = lastKnown;
    }

    if (!coords) {
      return { granted: false, reason: "services_off" };
    }

    return {
      granted: true,
      latitude: Number(coords.coords.latitude.toFixed(6)),
      longitude: Number(coords.coords.longitude.toFixed(6)),
    };
  } catch {
    return { granted: false, reason: "unknown" };
  }
}

export async function requestPreciseLocation(): Promise<LocationRequestResult> {
  if (Platform.OS === "web") return requestWebLocation();
  return requestNativeLocation();
}
