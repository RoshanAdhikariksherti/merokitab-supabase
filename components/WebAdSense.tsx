import React, { useEffect, useMemo } from "react";
import { Platform, StyleProp, View, ViewStyle } from "react-native";
import { ADSENSE_CLIENT } from "@/lib/ad-config";

type WebAdSenseProps = {
  slot: string;
  containerStyle?: StyleProp<ViewStyle>;
  adStyle?: Record<string, unknown>;
  format?: "auto" | "rectangle" | "horizontal" | "vertical";
  responsive?: boolean;
};

declare global {
  interface Window {
    __mkAdSenseLoaded?: boolean;
    adsbygoogle?: Array<Record<string, unknown>>;
  }
}

function ensureAdSenseScript(client: string) {
  if (Platform.OS !== "web") return;
  if (!client) return;
  if (typeof document === "undefined") return;
  if (window.__mkAdSenseLoaded) return;

  const existing = document.querySelector(`script[data-ad-client="${client}"]`) as HTMLScriptElement | null;
  if (existing) {
    window.__mkAdSenseLoaded = true;
    return;
  }

  const script = document.createElement("script");
  script.async = true;
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${client}`;
  script.crossOrigin = "anonymous";
  script.setAttribute("data-ad-client", client);
  script.onload = () => {
    window.__mkAdSenseLoaded = true;
  };
  document.head.appendChild(script);
}

export function WebAdSense({
  slot,
  containerStyle,
  adStyle,
  format = "auto",
  responsive = true,
}: WebAdSenseProps) {
  const client = ADSENSE_CLIENT;

  useEffect(() => {
    if (Platform.OS !== "web") return;
    if (!client || !slot) return;
    ensureAdSenseScript(client);
    const timer = setTimeout(() => {
      try {
        (window.adsbygoogle = window.adsbygoogle || []).push({});
      } catch {
        // AdSense can throw when blocked by browser extension; keep UI stable.
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [client, slot]);

  const node = useMemo(() => {
    if (Platform.OS !== "web") return null;
    if (!client || !slot) return null;
    return React.createElement("ins", {
      className: "adsbygoogle",
      style: { display: "block", ...(adStyle || {}) },
      "data-ad-client": client,
      "data-ad-slot": slot,
      "data-ad-format": format,
      "data-full-width-responsive": responsive ? "true" : "false",
    });
  }, [adStyle, client, format, responsive, slot]);

  if (Platform.OS !== "web") return null;
  if (!client || !slot) return null;

  return <View style={containerStyle}>{node as any}</View>;
}

