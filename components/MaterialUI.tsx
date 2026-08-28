/**
 * MeroKitab – Material Design 3 Full Animation System
 * Covers: Toast, AlertDialog, ConfirmDialog, SuccessModal, WarningModal,
 *         VoiceSearchModal, OrderReceiptModal, PaymentModal, LogoutConfirm
 */
import React, {
  useEffect, useRef, useState, createContext, useContext, useCallback, useMemo
} from "react";
import {
  View, Text, StyleSheet, Modal, Pressable, Animated, Easing,
  Dimensions, Platform, ScrollView,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";

const NATIVE_DRIVER = Platform.OS !== "web";

const { width: SW } = Dimensions.get("window");
const TOAST_WIDTH = Math.min(SW - 24, 420);

// ─── Types ────────────────────────────────────────────────────────────────────
export type ToastType = "success" | "error" | "warning" | "info";

interface ToastItem {
  id: string; message: string; type: ToastType; duration?: number;
  title?: string; subtitle?: string;
}

interface AlertOptions {
  title: string; message: string; type?: ToastType;
  confirmText?: string; cancelText?: string;
  onConfirm?: () => void; onCancel?: () => void;
  destructive?: boolean;
}

interface OrderItem { title: string; author: string; price: number; }
interface OrderReceiptData {
  orderId: string; items: OrderItem[]; total: number;
  method: string; date: string; status: string;
  onCancel?: () => void;
}

interface MUIContextValue {
  showToast: (message: string, type?: ToastType, duration?: number, title?: string, subtitle?: string) => void;
  showAlert: (opts: AlertOptions) => void;
  showSuccess: (title: string, message: string, onDone?: () => void) => void;
  showWarning: (title: string, message: string, onConfirm?: () => void, onCancel?: () => void) => void;
  showLogoutConfirm: (onConfirm: () => void) => void;
  showVoiceSearch: (onResult: (text: string) => void) => void;
  showOrderReceipt: (order: OrderReceiptData) => void;
  showPaymentModal: (method: string, amount: number, onConfirm: () => void) => void;
}

const MUIContext = createContext<MUIContextValue | null>(null);

export function useMUI() {
  const ctx = useContext(MUIContext);
  if (!ctx) throw new Error("useMUI must be inside MUIProvider");
  return ctx;
}

// ─── Config ───────────────────────────────────────────────────────────────────
const TOAST_CFG: Record<ToastType, { bg: string; icon: string; bar: string }> = {
  success: { bg: "#0F2A1A", icon: "checkmark-circle", bar: "#4ADE80" },
  error: { bg: "#2A0F0F", icon: "close-circle", bar: "#F87171" },
  warning: { bg: "#2A1F0A", icon: "warning", bar: "#FCD34D" },
  info: { bg: "#0F1A2A", icon: "information-circle", bar: "#60A5FA" },
};

const ALERT_CFG: Record<ToastType, { icon: string; color: string; bg: string; grad: [string, string] }> = {
  success: { icon: "checkmark-circle", color: "#16A34A", bg: "#DCFCE7", grad: ["#16A34A", "#4ADE80"] },
  error: { icon: "close-circle", color: "#DC2626", bg: "#FEE2E2", grad: ["#B91C1C", "#EF4444"] },
  warning: { icon: "warning", color: "#D97706", bg: "#FEF3C7", grad: ["#B45309", "#F59E0B"] },
  info: { icon: "information-circle", color: "#194a7a", bg: "#d1dbe4", grad: ["#194a7a", "#476f95"] },
};

// ─── Animated Overlay ─────────────────────────────────────────────────────────
function Overlay({ opacity, onPress }: { opacity: Animated.Value; onPress?: () => void }) {
  return (
    <Animated.View style={[s.overlay, { opacity, pointerEvents: onPress ? "auto" : "none" }]}>
      {onPress && <Pressable style={StyleSheet.absoluteFill} onPress={onPress} />}
    </Animated.View>
  );
}

// ─── Toast ─────────────────────────────────────────────────────────────────────
function ToastComponent({ item, onDone }: { item: ToastItem; onDone: () => void }) {
  const slideY = useRef(new Animated.Value(-90)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.82)).current;
  const progress = useRef(new Animated.Value(1)).current;
  const cfg = TOAST_CFG[item.type];
  const dur = item.duration ?? 3200;

  useEffect(() => {
    Animated.parallel([
      Animated.spring(slideY, { toValue: 0, useNativeDriver: NATIVE_DRIVER, tension: 65, friction: 9 }),
      Animated.spring(scale, { toValue: 1, useNativeDriver: NATIVE_DRIVER, tension: 65, friction: 9 }),
      Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver: NATIVE_DRIVER }),
    ]).start();
    Animated.timing(progress, { toValue: 0, duration: dur - 400, useNativeDriver: false, easing: Easing.linear }).start();

    const t = setTimeout(() => {
      Animated.parallel([
        Animated.timing(slideY, { toValue: -90, duration: 280, useNativeDriver: NATIVE_DRIVER, easing: Easing.in(Easing.back(1)) }),
        Animated.timing(opacity, { toValue: 0, duration: 220, useNativeDriver: NATIVE_DRIVER }),
      ]).start(() => onDone());
    }, dur);
    return () => clearTimeout(t);
  }, []);

  const barWidth = progress.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] });

  return (
    <Animated.View style={[s.toast, { backgroundColor: cfg.bg, transform: [{ translateY: slideY }, { scale }], opacity }]}>
      <View style={[s.toastBar, { backgroundColor: cfg.bar }]} />
      <View style={[s.toastIconCircle, { backgroundColor: cfg.bar + "25" }]}>
        <Ionicons name={cfg.icon as any} size={20} color={cfg.bar} />
      </View>
      <View style={s.toastBody}>
        {item.title && <Text style={s.toastTitle}>{item.title}</Text>}
        <Text style={s.toastMsg} numberOfLines={3}>{item.message}</Text>
        {item.subtitle && <Text style={s.toastSub}>{item.subtitle}</Text>}
      </View>
      <Pressable onPress={onDone} hitSlop={12} style={s.toastClose}>
        <Ionicons name="close" size={16} color="rgba(255,255,255,0.5)" />
      </Pressable>
      {/* Progress bar */}
      <Animated.View style={[s.toastProgress, { backgroundColor: cfg.bar, width: barWidth }]} />
    </Animated.View>
  );
}

// ─── Alert Dialog ──────────────────────────────────────────────────────────────
function AlertDialog({ visible, opts, onClose }: { visible: boolean; opts: AlertOptions | null; onClose: () => void }) {
  const scale = useRef(new Animated.Value(0.72)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const bounceY = useRef(new Animated.Value(0)).current;
  const iconScale = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      scale.setValue(0.72); opacity.setValue(0); bounceY.setValue(0); iconScale.setValue(0);
      Animated.parallel([
        Animated.spring(scale, { toValue: 1, useNativeDriver: NATIVE_DRIVER, tension: 80, friction: 8 }),
        Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: NATIVE_DRIVER }),
      ]).start(() => {
        Animated.sequence([
          Animated.spring(iconScale, { toValue: 1.1, useNativeDriver: NATIVE_DRIVER, tension: 200, friction: 5 }),
          Animated.spring(iconScale, { toValue: 1, useNativeDriver: NATIVE_DRIVER, tension: 200, friction: 8 }),
          Animated.timing(bounceY, { toValue: -5, duration: 100, useNativeDriver: NATIVE_DRIVER }),
          Animated.spring(bounceY, { toValue: 0, useNativeDriver: NATIVE_DRIVER, tension: 200, friction: 6 }),
        ]).start();
      });
    }
  }, [visible]);

  if (!opts) return null;
  const type = opts.type ?? "info";
  const cfg = ALERT_CFG[type];

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <Overlay opacity={opacity} onPress={onClose} />
      <View style={[s.centeredModal, { pointerEvents: "box-none" }]}>
        <Animated.View style={[s.alertCard, { transform: [{ scale }, { translateY: bounceY }] }]}>
          <LinearGradient colors={cfg.grad} style={s.alertGradTop}>
            <Animated.View style={[s.alertIconCircle, { transform: [{ scale: iconScale }] }]}>
              <Ionicons name={cfg.icon as any} size={44} color="#fff" />
            </Animated.View>
          </LinearGradient>
          <View style={s.alertBody}>
            <Text style={s.alertTitle}>{opts.title}</Text>
            <Text style={s.alertMsg}>{opts.message}</Text>
            <View style={s.alertBtns}>
              {opts.cancelText && (
                <Pressable style={s.alertBtnCancel} onPress={() => { onClose(); opts.onCancel?.(); }}>
                  <Text style={s.alertBtnCancelTxt}>{opts.cancelText}</Text>
                </Pressable>
              )}
              <Pressable
                style={[s.alertBtnConfirm, { backgroundColor: opts.destructive ? "#DC2626" : cfg.color }]}
                onPress={() => { onClose(); opts.onConfirm?.(); }}
              >
                <Text style={s.alertBtnConfirmTxt}>{opts.confirmText ?? "OK"}</Text>
              </Pressable>
            </View>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

// ─── Success Modal ─────────────────────────────────────────────────────────────
function SuccessModal({ visible, title, message, onDone }: { visible: boolean; title: string; message: string; onDone?: () => void }) {
  const scale = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const checkS = useRef(new Animated.Value(0)).current;
  const ripple = useRef(new Animated.Value(0)).current;
  const textOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) return;
    [scale, opacity, checkS, ripple, textOpacity].forEach(a => a.setValue(0));
    Animated.sequence([
      Animated.parallel([
        Animated.spring(scale, { toValue: 1, useNativeDriver: NATIVE_DRIVER, tension: 80, friction: 7 }),
        Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver: NATIVE_DRIVER }),
      ]),
      Animated.spring(checkS, { toValue: 1, useNativeDriver: NATIVE_DRIVER, tension: 150, friction: 6 }),
      Animated.parallel([
        Animated.timing(ripple, { toValue: 1, duration: 700, useNativeDriver: NATIVE_DRIVER }),
        Animated.timing(textOpacity, { toValue: 1, duration: 350, useNativeDriver: NATIVE_DRIVER }),
      ]),
      Animated.delay(1000),
      Animated.parallel([
        Animated.timing(opacity, { toValue: 0, duration: 280, useNativeDriver: NATIVE_DRIVER }),
        Animated.timing(scale, { toValue: 0.85, duration: 260, useNativeDriver: NATIVE_DRIVER }),
      ]),
    ]).start(() => onDone?.());
  }, [visible]);

  const rippleScale = ripple.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] });
  const rippleOpacity = ripple.interpolate({ inputRange: [0, 1], outputRange: [0.4, 0] });

  if (!visible) return null;
  return (
    <Modal visible transparent animationType="none">
      <Animated.View style={[s.overlay, s.successOverlay, { opacity }]}>
        <Animated.View style={[s.successCard, { transform: [{ scale }] }]}>
          <View style={s.successCircleOuter}>
            <Animated.View style={[s.successRipple, { transform: [{ scale: rippleScale }], opacity: rippleOpacity }]} />
            <Animated.View style={[s.successCircle, { transform: [{ scale: checkS }] }]}>
              <Ionicons name="checkmark" size={54} color="#fff" />
            </Animated.View>
          </View>
          <Animated.View style={{ opacity: textOpacity, alignItems: "center" }}>
            <Text style={s.successTitle}>{title}</Text>
            <Text style={s.successMsg}>{message}</Text>
          </Animated.View>
          <View style={s.successDots}>
            {[0, 1, 2].map(i => (
              <Animated.View key={i} style={[s.successDot, { opacity: textOpacity, transform: [{ scale: checkS }] }]} />
            ))}
          </View>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

// ─── Warning / Logout Modal ────────────────────────────────────────────────────
function WarningModal({ visible, title, message, onConfirm, onCancel, confirmText = "Confirm", confirmColor = "#D97706", icon = "warning" }: {
  visible: boolean; title: string; message: string;
  onConfirm?: () => void; onCancel?: () => void;
  confirmText?: string; confirmColor?: string; icon?: string;
}) {
  const shakeX = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.75)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const iconBob = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) return;
    scale.setValue(0.75); opacity.setValue(0); shakeX.setValue(0); iconBob.setValue(0);
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, useNativeDriver: NATIVE_DRIVER, tension: 80, friction: 8 }),
      Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver: NATIVE_DRIVER }),
    ]).start(() => {
      Animated.sequence([
        Animated.timing(shakeX, { toValue: 9, duration: 60, useNativeDriver: NATIVE_DRIVER }),
        Animated.timing(shakeX, { toValue: -9, duration: 60, useNativeDriver: NATIVE_DRIVER }),
        Animated.timing(shakeX, { toValue: 7, duration: 50, useNativeDriver: NATIVE_DRIVER }),
        Animated.timing(shakeX, { toValue: -7, duration: 50, useNativeDriver: NATIVE_DRIVER }),
        Animated.timing(shakeX, { toValue: 0, duration: 40, useNativeDriver: NATIVE_DRIVER }),
      ]).start();
      Animated.sequence([
        Animated.spring(iconBob, { toValue: -8, useNativeDriver: NATIVE_DRIVER, tension: 200, friction: 4 }),
        Animated.spring(iconBob, { toValue: 0, useNativeDriver: NATIVE_DRIVER, tension: 200, friction: 6 }),
      ]).start();
    });
  }, [visible]);

  return (
    <Modal visible={visible} transparent animationType="none">
      <Overlay opacity={opacity} onPress={onCancel} />
      <View style={[s.centeredModal, { pointerEvents: "box-none" }]}>
        <Animated.View style={[s.warnCard, { transform: [{ scale }, { translateX: shakeX }] }]}>
          <Animated.View style={[s.warnIconWrap, { transform: [{ translateY: iconBob }] }]}>
            <Ionicons name={icon as any} size={48} color="#D97706" />
          </Animated.View>
          <Text style={s.warnTitle}>{title}</Text>
          <Text style={s.warnMsg}>{message}</Text>
          <View style={s.alertBtns}>
            <Pressable style={s.alertBtnCancel} onPress={onCancel}>
              <Text style={s.alertBtnCancelTxt}>Cancel</Text>
            </Pressable>
            <Pressable style={[s.alertBtnConfirm, { backgroundColor: confirmColor }]} onPress={() => { onCancel?.(); onConfirm?.(); }}>
              <Text style={s.alertBtnConfirmTxt}>{confirmText}</Text>
            </Pressable>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

// ─── Voice Search Modal ────────────────────────────────────────────────────────
function VoiceSearchModal({ visible, onResult, onClose }: {
  visible: boolean; onResult: (text: string) => void; onClose: () => void;
}) {
  const scale = useRef(new Animated.Value(0.8)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const wave1 = useRef(new Animated.Value(0.4)).current;
  const wave2 = useRef(new Animated.Value(0.5)).current;
  const wave3 = useRef(new Animated.Value(0.3)).current;
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [statusText, setStatusText] = useState("Tap the mic to start");

  useEffect(() => {
    if (visible) {
      scale.setValue(0.8); opacity.setValue(0);
      Animated.parallel([
        Animated.spring(scale, { toValue: 1, useNativeDriver: NATIVE_DRIVER, tension: 80, friction: 9 }),
        Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver: NATIVE_DRIVER }),
      ]).start();
    } else {
      setIsListening(false); setTranscript(""); setStatusText("Tap the mic to start");
    }
  }, [visible]);

  useEffect(() => {
    if (isListening) {
      Animated.loop(Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.25, duration: 700, useNativeDriver: NATIVE_DRIVER }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 700, useNativeDriver: NATIVE_DRIVER }),
      ])).start();
      Animated.loop(Animated.parallel([
        Animated.sequence([
          Animated.timing(wave1, { toValue: 1, duration: 400, useNativeDriver: NATIVE_DRIVER }),
          Animated.timing(wave1, { toValue: 0.4, duration: 400, useNativeDriver: NATIVE_DRIVER }),
        ]),
        Animated.sequence([
          Animated.delay(130),
          Animated.timing(wave2, { toValue: 1, duration: 400, useNativeDriver: NATIVE_DRIVER }),
          Animated.timing(wave2, { toValue: 0.5, duration: 400, useNativeDriver: NATIVE_DRIVER }),
        ]),
        Animated.sequence([
          Animated.delay(260),
          Animated.timing(wave3, { toValue: 1, duration: 400, useNativeDriver: NATIVE_DRIVER }),
          Animated.timing(wave3, { toValue: 0.3, duration: 400, useNativeDriver: NATIVE_DRIVER }),
        ]),
      ])).start();
    } else {
      pulseAnim.stopAnimation(); pulseAnim.setValue(1);
      wave1.stopAnimation(); wave2.stopAnimation(); wave3.stopAnimation();
      wave1.setValue(0.4); wave2.setValue(0.5); wave3.setValue(0.3);
    }
  }, [isListening]);

  function startListening() {
    setIsListening(true);
    setStatusText("Listening...");
    setTranscript("");
    // Simulate voice recognition - in real app use @react-native-voice/voice
    setTimeout(() => {
      setIsListening(false);
      setStatusText("Tap to search or try again");
    }, 3000);
  }

  function handleSearch() {
    if (transcript.trim()) {
      onResult(transcript.trim());
      onClose();
    }
  }

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <Overlay opacity={opacity} onPress={onClose} />
      <View style={[s.centeredModal, { pointerEvents: "box-none" }]}>
        <Animated.View style={[s.voiceCard, { transform: [{ scale }] }]}>
          <View style={s.voiceHeader}>
            <Text style={s.voiceTitle}>🎙️ Voice Search</Text>
            <Pressable onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={22} color="#999" />
            </Pressable>
          </View>

          {/* Sound waves */}
          <View style={s.waveRow}>
            {[wave1, wave2, wave3, wave2, wave1].map((w, i) => (
              <Animated.View key={i} style={[s.waveBar, {
                opacity: w,
                transform: [{ scaleY: w.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1] }) }],
                backgroundColor: isListening ? "#5899ac" : "#D1D5DB",
              }]} />
            ))}
          </View>

          {/* Mic button */}
          <Pressable onPress={isListening ? undefined : startListening}>
            <Animated.View style={[s.micBtn, { transform: [{ scale: pulseAnim }] },
            isListening && { backgroundColor: "#EF4444" }
            ]}>
              <Ionicons name={isListening ? "stop" : "mic"} size={34} color="#fff" />
            </Animated.View>
          </Pressable>

          <Text style={s.voiceStatus}>{statusText}</Text>

          {transcript ? (
            <>
              <View style={s.transcriptBox}>
                <Text style={s.transcriptText}>{`"${transcript}"`}</Text>
              </View>
              <Pressable style={s.voiceSearchBtn} onPress={handleSearch}>
                <Ionicons name="search" size={18} color="#fff" />
                <Text style={s.voiceSearchTxt}>Search this</Text>
              </Pressable>
            </>
          ) : (
            <Text style={s.voiceTip}>
              💡 Tip: Say the book title, author name, or category
            </Text>
          )}
        </Animated.View>
      </View>
    </Modal>
  );
}

// ─── Order Receipt Modal ───────────────────────────────────────────────────────
function OrderReceiptModal({ visible, order, onClose }: {
  visible: boolean; order: OrderReceiptData | null; onClose: () => void;
}) {
  const slideY = useRef(new Animated.Value(600)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      slideY.setValue(600); opacity.setValue(0);
      Animated.parallel([
        Animated.spring(slideY, { toValue: 0, useNativeDriver: NATIVE_DRIVER, tension: 65, friction: 11 }),
        Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver: NATIVE_DRIVER }),
      ]).start();
    }
  }, [visible]);

  function handleClose() {
    Animated.parallel([
      Animated.timing(slideY, { toValue: 600, duration: 280, easing: Easing.in(Easing.ease), useNativeDriver: NATIVE_DRIVER }),
      Animated.timing(opacity, { toValue: 0, duration: 220, useNativeDriver: NATIVE_DRIVER }),
    ]).start(() => onClose());
  }

  if (!order) return null;

  const statusColors: Record<string, string> = {
    delivered: "#16A34A", confirmed: "#5899ac", pending: "#D97706",
  };
  const sc = statusColors[order.status] || "#6B7280";

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={handleClose}>
      <Animated.View style={[s.overlay, { opacity }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={handleClose} />
      </Animated.View>
      <View style={[s.bottomSheet, { pointerEvents: "box-none" }]}>
        <Animated.View style={[s.receiptCard, { transform: [{ translateY: slideY }] }]}>
          <View style={s.receiptHandle} />

          {/* Receipt Header */}
          <LinearGradient colors={["#194a7a", "#476f95"]} style={s.receiptHeader}>
            <View style={s.receiptHeaderRow}>
              <View>
                <Text style={s.receiptHeaderTitle}>Order Receipt</Text>
                <Text style={s.receiptHeaderId}>#{order.orderId.slice(-8).toUpperCase()}</Text>
              </View>
              <View style={[s.receiptStatusBadge, { backgroundColor: sc + "30", borderColor: sc }]}>
                <Ionicons name={order.status === "delivered" ? "checkmark-circle" : "time"} size={13} color={sc} />
                <Text style={[s.receiptStatusText, { color: sc }]}>
                  {order.status.charAt(0).toUpperCase() + order.status.slice(1)}
                </Text>
              </View>
            </View>
            <Text style={s.receiptDate}>{order.date}</Text>
          </LinearGradient>

          <ScrollView style={{ maxHeight: 280 }} showsVerticalScrollIndicator={false}>
            {/* Items */}
            <View style={s.receiptSection}>
              <Text style={s.receiptSectionTitle}>📚 Items</Text>
              {order.items.map((item, i) => (
                <View key={i} style={s.receiptItemRow}>
                  <View style={s.receiptItemDot} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.receiptItemTitle}>{item.title}</Text>
                    <Text style={s.receiptItemAuthor}>by {item.author}</Text>
                  </View>
                  <Text style={s.receiptItemPrice}>{item.price <= 1 ? "Free" : `Rs. ${item.price}`}</Text>
                </View>
              ))}
            </View>

            <View style={s.receiptDivider} />

            {/* Payment info */}
            <View style={s.receiptSection}>
              <View style={s.receiptSummaryRow}>
                <Text style={s.receiptLabel}>Payment via</Text>
                <Text style={s.receiptValue}>{order.method.toUpperCase()}</Text>
              </View>
              <View style={s.receiptSummaryRow}>
                <Text style={[s.receiptLabel, { fontSize: 16, fontFamily: "Poppins_700Bold" }]}>Total Paid</Text>
                <Text style={[s.receiptValue, { fontSize: 18, color: "#194a7a", fontFamily: "Poppins_700Bold" }]}>
                  Rs. {order.total}
                </Text>
              </View>
            </View>
          </ScrollView>

          {/* Actions */}
          <View style={[s.receiptActions, { flexWrap: "wrap", justifyContent: "space-between" }]}>
            <Pressable style={[s.receiptBtnOutline, { flex: 1, minWidth: "45%", marginBottom: 8 }]} onPress={handleClose}>
              <Ionicons name="download-outline" size={16} color="#194a7a" />
              <Text style={s.receiptBtnOutlineTxt}>Download</Text>
            </Pressable>
            <Pressable style={[s.receiptBtnPrimary, { flex: 1, minWidth: "45%", marginBottom: 8, marginLeft: 8 }]} onPress={handleClose}>
              <Ionicons name="print-outline" size={16} color="#fff" />
              <Text style={s.receiptBtnPrimaryTxt}>Print</Text>
            </Pressable>
            {order.status === 'pending' && order.onCancel && (
              <Pressable 
                style={[s.receiptBtnOutline, { borderColor: "#DC2626", flex: 1, minWidth: "100%", marginTop: 4 }]} 
                onPress={() => { handleClose(); setTimeout(() => order.onCancel!(), 300); }}
              >
                <Ionicons name="close-circle-outline" size={16} color="#DC2626" />
                <Text style={[s.receiptBtnOutlineTxt, { color: "#DC2626" }]}>Cancel Order</Text>
              </Pressable>
            )}
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

// ─── Payment Modal ─────────────────────────────────────────────────────────────
function PaymentModal({ visible, method, amount, onConfirm, onCancel }: {
  visible: boolean; method: string; amount: number;
  onConfirm: () => void; onCancel: () => void;
}) {
  const scale = useRef(new Animated.Value(0.78)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const coinY = useRef(new Animated.Value(-30)).current;
  const coinOp = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      scale.setValue(0.78); opacity.setValue(0); coinY.setValue(-30); coinOp.setValue(0);
      Animated.parallel([
        Animated.spring(scale, { toValue: 1, useNativeDriver: NATIVE_DRIVER, tension: 80, friction: 8 }),
        Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver: NATIVE_DRIVER }),
      ]).start(() => {
        Animated.parallel([
          Animated.spring(coinY, { toValue: 0, useNativeDriver: NATIVE_DRIVER, tension: 100, friction: 8 }),
          Animated.timing(coinOp, { toValue: 1, duration: 300, useNativeDriver: NATIVE_DRIVER }),
        ]).start();
      });
    }
  }, [visible]);

  const isEsewa = method === "esewa";

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onCancel}>
      <Overlay opacity={opacity} onPress={onCancel} />
      <View style={[s.centeredModal, { pointerEvents: "box-none" }]}>
        <Animated.View style={[s.payCard, { transform: [{ scale }] }]}>
          <LinearGradient
            colors={isEsewa ? ["#2e7d32", "#4CAF50"] : ["#3f34a1", "#8b44a9"]}
            style={s.payHeader}
          >
            <Animated.View style={[s.payIconWrap, { transform: [{ translateY: coinY }], opacity: coinOp }]}>
              <Text style={s.payIcon}>{isEsewa ? "🟢" : "🟣"}</Text>
            </Animated.View>
            <Text style={s.payMethodName}>{isEsewa ? "eSewa" : "Khalti"} Payment</Text>
            <Text style={s.payAmountHeader}>Rs. {amount}</Text>
          </LinearGradient>

          <View style={s.payBody}>
            <View style={s.payDetailRow}>
              <Ionicons name="card-outline" size={18} color="#6B7280" />
              <Text style={s.payDetailLabel}>Payment Method</Text>
              <Text style={s.payDetailValue}>{isEsewa ? "eSewa" : "Khalti"}</Text>
            </View>
            <View style={s.payDetailRow}>
              <Ionicons name="cash-outline" size={18} color="#6B7280" />
              <Text style={s.payDetailLabel}>Amount</Text>
              <Text style={[s.payDetailValue, { color: "#194a7a" }]}>Rs. {amount}</Text>
            </View>
            <View style={s.payDetailRow}>
              <Ionicons name="shield-checkmark-outline" size={18} color="#16A34A" />
              <Text style={s.payDetailLabel}>Secured by</Text>
              <Text style={s.payDetailValue}>{isEsewa ? "eSewa" : "Khalti"} gateway</Text>
            </View>

            <View style={s.payWarning}>
              <Ionicons name="information-circle-outline" size={15} color="#D97706" />
              <Text style={s.payWarningText}>You will be redirected to {isEsewa ? "eSewa" : "Khalti"} to complete payment</Text>
            </View>

            <View style={s.alertBtns}>
              <Pressable style={s.alertBtnCancel} onPress={onCancel}>
                <Text style={s.alertBtnCancelTxt}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[s.alertBtnConfirm, { backgroundColor: isEsewa ? "#4CAF50" : "#7C3AED" }]}
                onPress={() => { onCancel(); onConfirm(); }}
              >
                <Ionicons name="lock-closed" size={14} color="#fff" />
                <Text style={s.alertBtnConfirmTxt}>Pay Now</Text>
              </Pressable>
            </View>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

// ─── Provider ──────────────────────────────────────────────────────────────────
export function MUIProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [alertOpts, setAlertOpts] = useState<AlertOptions | null>(null);
  const [alertVisible, setAlertVisible] = useState(false);
  const [successVisible, setSuccessVisible] = useState(false);
  const [successData, setSuccessData] = useState({ title: "", message: "", onDone: undefined as (() => void) | undefined });
  const [warningVisible, setWarningVisible] = useState(false);
  const [warningData, setWarningData] = useState({ title: "", message: "", confirmText: "Confirm", confirmColor: "#D97706", icon: "warning", onConfirm: undefined as (() => void) | undefined });
  const [voiceVisible, setVoiceVisible] = useState(false);
  const [voiceCallback, setVoiceCallback] = useState<((t: string) => void) | null>(null);
  const [receiptVisible, setReceiptVisible] = useState(false);
  const [receiptData, setReceiptData] = useState<OrderReceiptData | null>(null);
  const [payVisible, setPayVisible] = useState(false);
  const [payData, setPayData] = useState({ method: "", amount: 0, onConfirm: () => { } });

  const showToast = useCallback((msg: string, type: ToastType = "info", dur = 3200, title?: string, subtitle?: string) => {
    const id = Date.now().toString() + Math.random();
    setToasts(prev => [...prev.slice(-2), { id, message: msg, type, duration: dur, title, subtitle }]);
  }, []);

  const showAlert = useCallback((opts: AlertOptions) => {
    setAlertOpts(opts); setAlertVisible(true);
  }, []);

  const showSuccess = useCallback((title: string, message: string, onDone?: () => void) => {
    setSuccessData({ title, message, onDone }); setSuccessVisible(true);
  }, []);

  const showWarning = useCallback((title: string, message: string, onConfirm?: () => void, onCancel?: () => void) => {
    setWarningData({ title, message, confirmText: "Confirm", confirmColor: "#D97706", icon: "warning", onConfirm });
    setWarningVisible(true);
  }, []);

  const showLogoutConfirm = useCallback((onConfirm: () => void) => {
    setWarningData({ title: "Logout", message: "Are you sure you want to log out of your account?", confirmText: "Logout", confirmColor: "#DC2626", icon: "log-out-outline", onConfirm });
    setWarningVisible(true);
  }, []);

  const showVoiceSearch = useCallback((onResult: (t: string) => void) => {
    setVoiceCallback(() => onResult); setVoiceVisible(true);
  }, []);

  const showOrderReceipt = useCallback((order: OrderReceiptData) => {
    setReceiptData(order); setReceiptVisible(true);
  }, []);

  const showPaymentModal = useCallback((method: string, amount: number, onConfirm: () => void) => {
    setPayData({ method, amount, onConfirm }); setPayVisible(true);
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  // Stable context value: all actions are useCallback-wrapped, so consumers of
  // useMUI() never re-render when toast/alert UI state changes.
  const muiActions = useMemo(
    () => ({
      showToast,
      showAlert,
      showSuccess,
      showWarning,
      showLogoutConfirm,
      showVoiceSearch,
      showOrderReceipt,
      showPaymentModal,
    }),
    [showToast, showAlert, showSuccess, showWarning, showLogoutConfirm, showVoiceSearch, showOrderReceipt, showPaymentModal],
  );

  return (
    <MUIContext.Provider value={muiActions}>
      {children}

      {/* Toasts */}
      <View style={[s.toastContainer, { pointerEvents: "box-none" }]}>
        {toasts.map(item => (
          <ToastComponent key={item.id} item={item} onDone={() => removeToast(item.id)} />
        ))}
      </View>

      <AlertDialog visible={alertVisible} opts={alertOpts} onClose={() => setAlertVisible(false)} />

      <SuccessModal
        visible={successVisible}
        title={successData.title}
        message={successData.message}
        onDone={() => { setSuccessVisible(false); successData.onDone?.(); }}
      />

      <WarningModal
        visible={warningVisible}
        title={warningData.title}
        message={warningData.message}
        confirmText={warningData.confirmText}
        confirmColor={warningData.confirmColor}
        icon={warningData.icon}
        onConfirm={() => { setWarningVisible(false); warningData.onConfirm?.(); }}
        onCancel={() => setWarningVisible(false)}
      />

      <VoiceSearchModal
        visible={voiceVisible}
        onResult={(t) => { voiceCallback?.(t); }}
        onClose={() => setVoiceVisible(false)}
      />

      <OrderReceiptModal
        visible={receiptVisible}
        order={receiptData}
        onClose={() => setReceiptVisible(false)}
      />

      <PaymentModal
        visible={payVisible}
        method={payData.method}
        amount={payData.amount}
        onConfirm={payData.onConfirm}
        onCancel={() => setPayVisible(false)}
      />
    </MUIContext.Provider>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.58)" },
  successOverlay: { alignItems: "center", justifyContent: "center" },
  centeredModal: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", padding: 20 },
  bottomSheet: { ...StyleSheet.absoluteFillObject, justifyContent: "flex-end" },

  // Toast
  toastContainer: {
    position: "absolute", top: Platform.OS === "ios" ? 58 : 48,
    left: 0, right: 0, width: "100%", alignItems: "center", justifyContent: "center", zIndex: 9999, gap: 8, paddingHorizontal: 12,
  },
  toast: {
    flexDirection: "row", alignItems: "center", gap: 10,
    paddingLeft: 6, paddingRight: 14, paddingVertical: 12,
    borderRadius: 16, width: TOAST_WIDTH, alignSelf: "center",
    elevation: 12, boxShadow: "0px 5px 10px rgba(0,0,0,0.32)",

    overflow: "hidden",
  },
  toastBar: { width: 5, height: "100%", position: "absolute", left: 0, borderTopLeftRadius: 16, borderBottomLeftRadius: 16 },
  toastIconCircle: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", marginLeft: 8 },
  toastBody: { flex: 1 },
  toastTitle: { fontSize: 13, fontFamily: "Poppins_700Bold", color: "#fff", marginBottom: 1 },
  toastMsg: { fontSize: 13, fontFamily: "Poppins_400Regular", color: "rgba(255,255,255,0.88)", lineHeight: 18 },
  toastSub: { fontSize: 11, fontFamily: "Poppins_400Regular", color: "rgba(255,255,255,0.6)", marginTop: 2 },
  toastClose: { padding: 4 },
  toastProgress: { position: "absolute", bottom: 0, left: 0, height: 3, borderRadius: 2 },

  // Alert Dialog
  alertCard: {
    backgroundColor: "#fff", borderRadius: 28, width: "100%", maxWidth: 340,
    overflow: "hidden", elevation: 28,
    boxShadow: "0px 12px 28px rgba(0,0,0,0.28)",
  },
  alertGradTop: { height: 110, alignItems: "center", justifyContent: "flex-end", paddingBottom: 10 },
  alertIconCircle: { width: 72, height: 72, borderRadius: 36, backgroundColor: "rgba(255,255,255,0.25)", alignItems: "center", justifyContent: "center" },
  alertBody: { padding: 24, alignItems: "center" },
  alertTitle: { fontSize: 20, fontFamily: "Poppins_700Bold", color: "#1A1A1A", textAlign: "center", marginBottom: 8 },
  alertMsg: { fontSize: 14, fontFamily: "Poppins_400Regular", color: "#6B7280", textAlign: "center", lineHeight: 21, marginBottom: 22 },
  alertBtns: { flexDirection: "row", gap: 12, width: "100%" },
  alertBtnCancel: { flex: 1, paddingVertical: 13, borderRadius: 14, backgroundColor: "#F3F4F6", alignItems: "center" },
  alertBtnCancelTxt: { fontSize: 14, fontFamily: "Poppins_600SemiBold", color: "#6B7280" },
  alertBtnConfirm: { flex: 1, paddingVertical: 13, borderRadius: 14, alignItems: "center", flexDirection: "row", justifyContent: "center", gap: 6, elevation: 3 },
  alertBtnConfirmTxt: { fontSize: 14, fontFamily: "Poppins_700Bold", color: "#fff" },

  // Success
  successCard: {
    backgroundColor: "#fff", borderRadius: 28, padding: 36, alignItems: "center",
    width: "85%", maxWidth: 320,
    elevation: 28, boxShadow: "0px 12px 28px rgba(0,0,0,0.25)",
  },
  successCircleOuter: { width: 120, height: 120, borderRadius: 60, backgroundColor: "#DCFCE7", alignItems: "center", justifyContent: "center", marginBottom: 24 },
  successRipple: { position: "absolute", width: 120, height: 120, borderRadius: 60, backgroundColor: "#4ADE80" },
  successCircle: { width: 96, height: 96, borderRadius: 48, backgroundColor: "#16A34A", alignItems: "center", justifyContent: "center" },
  successTitle: { fontSize: 22, fontFamily: "Poppins_700Bold", color: "#1A1A1A", textAlign: "center", marginBottom: 8 },
  successMsg: { fontSize: 14, fontFamily: "Poppins_400Regular", color: "#6B7280", textAlign: "center", lineHeight: 20 },
  successDots: { flexDirection: "row", gap: 6, marginTop: 20 },
  successDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#16A34A" },

  // Warning
  warnCard: {
    backgroundColor: "#fff", borderRadius: 28, padding: 28, width: "100%", maxWidth: 340, alignItems: "center",
    elevation: 28, boxShadow: "0px 12px 28px rgba(0,0,0,0.25)",
  },
  warnIconWrap: { width: 90, height: 90, borderRadius: 45, backgroundColor: "#FEF3C7", alignItems: "center", justifyContent: "center", marginBottom: 18 },
  warnTitle: { fontSize: 20, fontFamily: "Poppins_700Bold", color: "#1A1A1A", textAlign: "center", marginBottom: 8 },
  warnMsg: { fontSize: 14, fontFamily: "Poppins_400Regular", color: "#6B7280", textAlign: "center", lineHeight: 21, marginBottom: 22 },

  // Voice Search
  voiceCard: {
    backgroundColor: "#fff", borderRadius: 28, padding: 28, width: "100%", maxWidth: 340, alignItems: "center",
    elevation: 24, boxShadow: "0px 10px 24px rgba(0,0,0,0.20)",
  },
  voiceHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", width: "100%", marginBottom: 24 },
  voiceTitle: { fontSize: 18, fontFamily: "Poppins_700Bold", color: "#1A1A1A" },
  waveRow: { flexDirection: "row", alignItems: "center", gap: 5, height: 48, marginBottom: 24 },
  waveBar: { width: 5, height: 40, borderRadius: 3 },
  micBtn: { width: 80, height: 80, borderRadius: 40, backgroundColor: "#2563EB", alignItems: "center", justifyContent: "center", marginBottom: 16, elevation: 8, boxShadow: "0px 4px 8px rgba(37,99,235,0.40)" },
  voiceStatus: { fontSize: 14, fontFamily: "Poppins_500Medium", color: "#6B7280", marginBottom: 16 },
  transcriptBox: { backgroundColor: "#EFF6FF", borderRadius: 14, padding: 14, width: "100%", marginBottom: 12 },
  transcriptText: { fontSize: 16, fontFamily: "Poppins_600SemiBold", color: "#1E3A5F", textAlign: "center" },
  voiceSearchBtn: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#2563EB", paddingHorizontal: 24, paddingVertical: 12, borderRadius: 14 },
  voiceSearchTxt: { fontSize: 14, fontFamily: "Poppins_700Bold", color: "#fff" },
  voiceTip: { fontSize: 12, fontFamily: "Poppins_400Regular", color: "#9CA3AF", textAlign: "center", lineHeight: 18 },

  // Order Receipt
  receiptCard: {
    backgroundColor: "#fff", borderTopLeftRadius: 28, borderTopRightRadius: 28,
    overflow: "hidden", elevation: 28,
    boxShadow: "0px -8px 20px rgba(0,0,0,0.20)",
  },
  receiptHandle: { width: 44, height: 5, borderRadius: 3, backgroundColor: "#E5E7EB", alignSelf: "center", marginTop: 12, marginBottom: 2 },
  receiptHeader: { padding: 20, paddingTop: 14 },
  receiptHeaderRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 4 },
  receiptHeaderTitle: { fontSize: 18, fontFamily: "Poppins_700Bold", color: "#fff" },
  receiptHeaderId: { fontSize: 12, fontFamily: "Poppins_500Medium", color: "rgba(255,255,255,0.75)" },
  receiptStatusBadge: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4, borderWidth: 1, backgroundColor: "rgba(255,255,255,0.15)" },
  receiptStatusText: { fontSize: 11, fontFamily: "Poppins_700Bold" },
  receiptDate: { fontSize: 12, fontFamily: "Poppins_400Regular", color: "rgba(255,255,255,0.75)" },
  receiptSection: { padding: 16, gap: 10 },
  receiptSectionTitle: { fontSize: 14, fontFamily: "Poppins_700Bold", color: "#374151", marginBottom: 4 },
  receiptItemRow: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  receiptItemDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#2563EB", marginTop: 5, flexShrink: 0 },
  receiptItemTitle: { fontSize: 13, fontFamily: "Poppins_600SemiBold", color: "#1A1A1A" },
  receiptItemAuthor: { fontSize: 11, fontFamily: "Poppins_400Regular", color: "#9CA3AF" },
  receiptItemPrice: { fontSize: 13, fontFamily: "Poppins_700Bold", color: "#2563EB" },
  receiptDivider: { height: 1, backgroundColor: "#F3F4F6", marginHorizontal: 16 },
  receiptSummaryRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  receiptLabel: { fontSize: 13, fontFamily: "Poppins_400Regular", color: "#6B7280" },
  receiptValue: { fontSize: 14, fontFamily: "Poppins_600SemiBold", color: "#1A1A1A" },
  receiptActions: { flexDirection: "row", gap: 12, padding: 16, paddingBottom: 32, borderTopWidth: 1, borderTopColor: "#F3F4F6" },
  receiptBtnOutline: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 13, borderRadius: 14, borderWidth: 1.5, borderColor: "#2563EB" },
  receiptBtnOutlineTxt: { fontSize: 14, fontFamily: "Poppins_700Bold", color: "#2563EB" },
  receiptBtnPrimary: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 13, borderRadius: 14, backgroundColor: "#2563EB", elevation: 4 },
  receiptBtnPrimaryTxt: { fontSize: 14, fontFamily: "Poppins_700Bold", color: "#fff" },

  // Payment Modal
  payCard: {
    backgroundColor: "#fff", borderRadius: 28, width: "100%", maxWidth: 340,
    overflow: "hidden", elevation: 28,
    boxShadow: "0px 12px 28px rgba(0,0,0,0.28)",
  },
  payHeader: { padding: 28, alignItems: "center", gap: 6 },
  payIconWrap: { marginBottom: 4 },
  payIcon: { fontSize: 44 },
  payMethodName: { fontSize: 18, fontFamily: "Poppins_700Bold", color: "#fff" },
  payAmountHeader: { fontSize: 30, fontFamily: "Poppins_700Bold", color: "#fff" },
  payBody: { padding: 22, gap: 12 },
  payDetailRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  payDetailLabel: { flex: 1, fontSize: 13, fontFamily: "Poppins_500Medium", color: "#6B7280" },
  payDetailValue: { fontSize: 13, fontFamily: "Poppins_700Bold", color: "#1A1A1A" },
  payWarning: { flexDirection: "row", alignItems: "flex-start", gap: 8, backgroundColor: "#FEF3C7", borderRadius: 12, padding: 12 },
  payWarningText: { flex: 1, fontSize: 12, fontFamily: "Poppins_400Regular", color: "#92400E", lineHeight: 17 },
});


