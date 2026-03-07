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

async function requestNativeLocation(): Promise<LocationRequestResult> {
  try {
    const permission = await ExpoLocation.requestForegroundPermissionsAsync();
    if (permission.status !== "granted") {
      return { granted: false, reason: "permission_denied" };
    }

    let coords = null as ExpoLocation.LocationObject | null;
    try {
      coords = await ExpoLocation.getCurrentPositionAsync({
        accuracy: ExpoLocation.Accuracy.Highest,
      });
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
  return requestNativeLocation();
}
