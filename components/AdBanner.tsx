import { AdBanner as NativeAdBanner } from "./AdBanner.native";
import { AdBanner as WebAdBanner } from "./AdBanner.web";
import { Platform } from "react-native";

/**
 * Platform-agnostic AdBanner component.
 * Automatically resolves to the correct implementation based on the platform.
 */
export const AdBanner = Platform.OS === "web" ? WebAdBanner : NativeAdBanner;
