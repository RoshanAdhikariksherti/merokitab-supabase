import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  View, Text, StyleSheet, ScrollView, Pressable, Platform, ActivityIndicator,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { safeBack } from "@/lib/navigation";
import { useResponsive, centeredContent } from "@/lib/responsive";
import { LinearGradient } from "expo-linear-gradient";
import { useBooksState, useCartState, useSessionState } from "@/context/AppContext";
import { useMUI } from "@/components/MaterialUI";
import * as WebBrowser from "expo-web-browser";
import * as FileSystem from "expo-file-system";
import * as Sharing from "expo-sharing";
import { initiateEsewaPayment, initiateKhaltiPayment, verifyPayment, getSoftcopyDownloadUrl } from "@/lib/supabase-data";
import { isFreeSoftcopyPrice } from "@/lib/book-price";

type PayMethod = "esewa" | "khalti" | null;
type OrderStatus = "pending" | "confirmed" | "delivered";

WebBrowser.maybeCompleteAuthSession();

/**
 * eSewa ePay v2 needs a signed POST; a plain GET to the form endpoint is rejected.
 * On web the Edge Function's HTML submit page cannot be used because the Supabase
 * gateway serves HTML from *.supabase.co as text/plain with a sandboxed CSP, so the
 * app builds the form itself in the app origin. Top-level form submissions are not
 * subject to CORS, and the POST carries the signature returned by esewa-initiate.
 *
 * The popup must be opened synchronously inside the press gesture (see handlePayNow):
 * once the order + initiate round-trips have awaited, the browser's transient user
 * activation has expired and any new window would be blocked as a popup. Here we only
 * fill and submit the form inside the window that is already open.
 */
function postEsewaFormToGateway(
  gatewayUrl: string,
  fields: Record<string, string> | undefined | null,
  targetWindow?: Window | null,
) {
  if (typeof document === "undefined" || !gatewayUrl || !fields) return;
  const doc = targetWindow && targetWindow.document ? targetWindow.document : document;
  const form = doc.createElement("form");
  form.method = "POST";
  form.action = gatewayUrl;
  // Submitting inside the already-open popup navigates that window; only the fallback
  // path (popup was blocked) opens a new tab from this document.
  form.target = targetWindow ? "_self" : "_blank";
  form.style.display = "none";
  for (const [name, value] of Object.entries(fields)) {
    const input = doc.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = String(value ?? "");
    form.appendChild(input);
  }
  doc.body.appendChild(form);
  form.submit();
  setTimeout(() => { try { form.remove(); } catch {} }, 2000);
}

export default function CheckoutScreen() {
  const insets = useSafeAreaInsets();
  const { books } = useBooksState();
  const { cart, cartTotal, placeOrder, placeOrderForSeller } = useCartState();
  const { profile, colors } = useSessionState();
  const r = useResponsive();
  const { showAlert, showToast } = useMUI();
  // Per-seller checkout: the cart screen routes here with ?seller=<uuid> to order from one
  // seller at a time. mk_place_order_for_seller clears only that seller's cart rows, so the
  // other sellers' items stay in the cart. Without the param this is the whole-cart flow.
  const params = useLocalSearchParams<{ seller?: string; sellerName?: string }>();
  const sellerFilter = typeof params.seller === "string" && params.seller ? params.seller : "";
  const isPerSeller = !!sellerFilter;
  const sellerLabel = typeof params.sellerName === "string" && params.sellerName ? params.sellerName : "";
  const booksById = useMemo(() => {
    const map = new Map<string, any>();
    for (const book of books) map.set(book.id, book);
    return map;
  }, [books]);
  const cartItems = useMemo(
    () =>
      cart.map((item) => ({
        ...item,
        quantity: Math.max(1, Number(item.quantity) || 1),
        book: booksById.get(item.bookId),
      })).filter((item) => item.book)
        .filter((item) => {
          if (!isPerSeller) return true;
          const sid = String(item.book?.seller_id || item.book?.sellerId || "").trim();
          return sid === sellerFilter;
        }),
    [cart, booksById, isPerSeller, sellerFilter],
  );
  const softcopyItems = useMemo(
    () => cartItems.map((item) => item.book).filter((book) => book?.isSoftcopy),
    [cartItems],
  );
  const hasSoftcopy = softcopyItems.length > 0;
  const [selectedMethod, setSelectedMethod] = useState<PayMethod>(null);
  const [processing, setProcessing] = useState(false);
  // A state flag alone cannot stop two taps that land in the same frame; the ref is the lock.
  const paymentInFlightRef = useRef(false);
  const isMountedRef = useRef(true);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (pollTimerRef.current) {
        clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, []);

  function waitForPoll(ms: number) {
    return new Promise<void>((resolve) => {
      pollTimerRef.current = setTimeout(() => {
        pollTimerRef.current = null;
        resolve();
      }, ms);
    });
  }
  const [step, setStep] = useState<"review" | "payment" | "processing" | "success">("review");
  const [orderId, setOrderId] = useState("");
  const [orderStatus, setOrderStatus] = useState<"pending" | "confirmed" | "delivered">("pending");
  const topInset = Platform.OS === "web" ? 67 : insets.top;
  const bottomInset = Platform.OS === "web" ? 34 : insets.bottom;

  const isAllFreeSoftcopyCart = useMemo(
    () =>
      cartItems.length > 0 &&
      cartItems.every(({ book }) => (book ? isFreeSoftcopyPrice(book.price, book.isSoftcopy) : false)),
    [cartItems],
  );
  // The context cartTotal is the whole cart; for a per-seller order we must show only the
  // selected seller's subtotal (same payable-unit rule as the context cartTotal).
  const sellerSubtotal = useMemo(
    () =>
      cartItems.reduce((sum, { book, quantity }) => {
        if (!book) return sum;
        const payableUnit = book.isSoftcopy && Number(book.price) <= 1 ? 0 : book.price;
        return sum + payableUnit * quantity;
      }, 0),
    [cartItems],
  );
  const effectiveTotal = isPerSeller ? sellerSubtotal : cartTotal;
  const displayCartTotal = isAllFreeSoftcopyCart ? "Free" : `Rs. ${effectiveTotal}`;

  async function fetchOrderStatus(orderId: string): Promise<OrderStatus> {
    const response = await verifyPayment({ orderId }) as any;
    const paymentStatus = String(response.order?.payment_status || "").toLowerCase();
    const deliveryStatus = String(response.order?.delivery_status || "").toLowerCase();

    if (paymentStatus !== "completed") return "pending";
    if (deliveryStatus === "delivered") return "delivered";
    return "confirmed";
  }

  function handlePayment() {
    if (!selectedMethod) {
      showAlert({
        title: "Select Payment",
        message: "Please choose a payment method to continue.",
        type: "warning",
        confirmText: "OK",
      });
      return;
    }
    void processPayment();
  }

  async function processPayment() {
    const method = selectedMethod;
    if (!method) return;
    if (paymentInFlightRef.current) return;
    paymentInFlightRef.current = true;

    // Open the gateway window synchronously inside the press gesture. The order and
    // initiate round-trips below can outlast the browser's transient activation, and
    // any window opened after that would be silently blocked as a popup (web only).
    let gatewayWindow: Window | null = null;
    if (Platform.OS === "web" && typeof window !== "undefined" && typeof window.open === "function") {
      gatewayWindow = window.open("", "mk_checkout");
    }

    setProcessing(true);
    setStep("processing");
    try {
      // 1. Create the pending order(s) from the cart (context refreshes orders/cart).
      const placed = isPerSeller
        ? await placeOrderForSeller(method, sellerFilter)
        : await placeOrder(method);
      if (!placed?.id) throw new Error("Order could not be created.");
      setOrderId(placed.id);

      // 2. Free softcopy carts skip the gateway round-trip entirely.
      if (isAllFreeSoftcopyCart) {
        let status: OrderStatus = "pending";
        try { status = await fetchOrderStatus(placed.id); } catch {}
        setOrderStatus(status);
        setStep("success");
        return;
      }

      // 3. Initiate payment with the chosen gateway.
      setStep("payment");
      let browserUrl = "";
      if (method === "esewa") {
        const init = await initiateEsewaPayment(placed.id);
        if (Platform.OS === "web") {
          // Web: POST the signed form from the app origin (edge HTML page is not
          // renderable on *.supabase.co — the gateway forces text/plain).
          if (!(init as any).gatewayUrl || !(init as any).fields) {
            throw new Error("Payment could not be initiated.");
          }
          postEsewaFormToGateway((init as any).gatewayUrl, (init as any).fields, gatewayWindow);
        } else {
          browserUrl = (init as any).paymentUrl || (init as any).checkoutUrl;
          if (!browserUrl) throw new Error("Payment could not be initiated.");
        }
      } else {
        const init = await initiateKhaltiPayment(placed.id);
        browserUrl = (init as any).paymentUrl;
        if (!browserUrl) throw new Error("Payment could not be initiated.");
      }

      // 4. Hand off to the gateway in an in-app browser session (native / Khalti).
      if (browserUrl) {
        if (gatewayWindow) {
          // Reuse the popup opened during the gesture; navigate it to the gateway URL.
          gatewayWindow.location.href = browserUrl;
        } else {
          try {
            await WebBrowser.openBrowserAsync(browserUrl);
          } catch {}
        }
      }

      // 5. Poll for server-side verification once the browser returns. On web the user
      // finishes paying in another tab while this screen keeps polling, so the window
      // has to survive a realistic checkout (~1 min).
      setStep("processing");
      let finalStatus: OrderStatus = "pending";
      for (let attempt = 0; attempt < 20; attempt += 1) {
        await waitForPoll(3000);
        // The user may have left the screen while the gateway was open; stop polling instead of
        // writing state into an unmounted tree.
        if (!isMountedRef.current) return;
        try {
          finalStatus = await fetchOrderStatus(placed.id);
          if (finalStatus !== "pending") break;
        } catch {}
      }
      if (!isMountedRef.current) return;
      setOrderStatus(finalStatus);
      setStep("success");
    } catch (error) {
      // The gesture popup never reached the gateway — do not leave a blank window open.
      if (gatewayWindow) { try { gatewayWindow.close(); } catch {} }
      showAlert({
        title: "Payment Failed",
        message: error instanceof Error ? error.message : "Something went wrong while placing your order.",
        type: "error",
        confirmText: "OK",
      });
      setStep("review");
    } finally {
      paymentInFlightRef.current = false;
      setProcessing(false);
    }
  }

  if (step === "processing") {
    return (
      <View style={[styles.processingScreen, { paddingTop: topInset, backgroundColor: colors.background }]}>
        <View style={[styles.payLogoLarge, { backgroundColor: selectedMethod === "esewa" ? "#60BB46" : "#5C2D91" }]}>
          <Text style={styles.payLogoTextLarge}>{selectedMethod === "esewa" ? "eSewa" : "Khalti"}</Text>
        </View>
        <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 24 }} />
        <Text style={[styles.processingText, { color: colors.textPrimary }]}>Processing Payment...</Text>
        <Text style={[styles.processingSubText, { color: colors.textSecondary }]}>Please wait, do not close the app</Text>
      </View>
    );
  }

  if (step === "success") {
    return (
      <View style={[styles.successScreen, { paddingTop: topInset, backgroundColor: colors.background }]}>
        <LinearGradient colors={[colors.primary, colors.primaryDark]} style={styles.successIconWrap}>
          <Ionicons name="checkmark" size={52} color="#fff" />
        </LinearGradient>
        <Text style={[styles.successTitle, { color: colors.textPrimary }]}>
          {orderStatus === "pending" ? "Order Created" : "Order Placed!"}
        </Text>
        <Text style={[styles.successSubtitle, { color: colors.textSecondary }]}>
          {orderStatus === "pending" ? "Payment verification is pending" : "Your payment was successful"}
        </Text>
        <View style={[styles.successCard, { backgroundColor: colors.surface, shadowColor: colors.cardShadow }]}>
          <View style={styles.successRow}>
            <Text style={[styles.successLabel, { color: colors.textSecondary }]}>Order ID</Text>
            <Text style={[styles.successValue, { color: colors.textPrimary }]}>#{orderId.slice(-8).toUpperCase()}</Text>
          </View>
          <View style={styles.successRow}>
            <Text style={[styles.successLabel, { color: colors.textSecondary }]}>Amount Paid</Text>
            <Text style={[styles.successValue, { color: colors.textPrimary }]}>{displayCartTotal}</Text>
          </View>
          <View style={styles.successRow}>
            <Text style={[styles.successLabel, { color: colors.textSecondary }]}>Payment Method</Text>
            <View style={[styles.payBadge, { backgroundColor: selectedMethod === "esewa" ? "#60BB46" : "#5C2D91" }]}>
              <Text style={styles.payBadgeText}>{selectedMethod === "esewa" ? "eSewa" : "Khalti"}</Text>
            </View>
          </View>
          <View style={styles.successRow}>
            <Text style={[styles.successLabel, { color: colors.textSecondary }]}>Status</Text>
            <View style={[styles.payBadge, { backgroundColor: orderStatus === "pending" ? colors.warning : colors.success }]}>
              <Text style={styles.payBadgeText}>{orderStatus === "pending" ? "Pending" : "Confirmed"}</Text>
            </View>
          </View>
        </View>
        <Text style={[styles.contactNote, { color: colors.textSecondary }]}>
          The seller will contact you at {profile.phone || "your number"} to arrange delivery.
        </Text>
        <Pressable style={[styles.homeBtn, { backgroundColor: colors.primary }]} onPress={() => router.replace("/")}>
          <Text style={styles.homeBtnText}>Back to Home</Text>
        </Pressable>
        <Pressable style={[styles.ordersBtn, { borderColor: colors.primary }]} onPress={() => router.replace("/profile")}>
          <Text style={[styles.ordersBtnText, { color: colors.primary }]}>View My Orders</Text>
        </Pressable>

        {hasSoftcopy && orderStatus !== "pending" && (
          <View style={[styles.downloadSection, { backgroundColor: "#EDE9FE", borderColor: "#7C3AED" }]}>
            <Ionicons name="cloud-download" size={24} color="#7C3AED" />
            <Text style={[styles.downloadTitle, { color: "#4C1D95" }]}>Your Softcopy Books Are Ready!</Text>
            {(softcopyItems as any[]).map((book: any, idx: number) => (
              <Pressable
                key={`softcopy-${book.id || "item"}-${idx}`}
                style={[styles.downloadBtn, { backgroundColor: "#7C3AED", opacity: processing ? 0.7 : 1 }]}
                disabled={processing}
                onPress={async () => {
                  try {
                    showToast(`Downloading "${book.title}"...`, "info");
                    setProcessing(true);
                    const { url: pdfUrl, fileName } = await getSoftcopyDownloadUrl(book.id);
                    const downloadRes = await FileSystem.downloadAsync(
                      pdfUrl,
                      (FileSystem as any).documentDirectory + fileName
                    );
                    if (await Sharing.isAvailableAsync()) {
                      await Sharing.shareAsync(downloadRes.uri);
                    } else {
                      showToast(`Saved to ${downloadRes.uri}`, "success");
                    }
                  } catch {
                    showToast("Failed to download PDF", "error");
                  } finally {
                    setProcessing(false);
                  }
                }}
              >
                <Ionicons name="document-attach" size={16} color="#fff" />
                <Text style={styles.downloadBtnText}>Download: {book.title}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingTop: topInset, backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <Pressable style={styles.backPress} onPress={() => safeBack()}>
          <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Checkout</Text>
        <View style={{ width: 40 }} />
      </View>

      {isPerSeller && (
        <View style={[styles.sellerBanner, { backgroundColor: colors.primary + "15" }]}>
          <Ionicons name="storefront-outline" size={15} color={colors.primary} />
          <Text style={[styles.sellerBannerText, { color: colors.primary }]} numberOfLines={1}>
            Ordering from {sellerLabel || "this seller"} — other sellers&apos; items stay in your cart.
          </Text>
        </View>
      )}

        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 160 + bottomInset, paddingTop: 12, ...centeredContent(r.width) }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Order Summary</Text>
        <View style={[styles.orderCard, { backgroundColor: colors.surface, shadowColor: colors.cardShadow }]}>
          {cartItems.map(({ book, bookId, quantity }, idx) => (
            <View key={`checkout-${bookId || book?.id || "item"}-${idx}`} style={styles.orderItem}>
              <View style={[styles.orderItemIcon, { backgroundColor: colors.gradientLight }]}>
                <Ionicons name="book" size={20} color={colors.primary} />
              </View>
              <View style={styles.orderItemInfo}>
                <Text style={[styles.orderItemTitle, { color: colors.textPrimary }]} numberOfLines={2}>{book!.title}</Text>
                <Text style={[styles.orderItemAuthor, { color: colors.textSecondary }]}>{book!.author}</Text>
                {quantity > 1 && <Text style={[styles.orderItemQty, { color: colors.textSecondary }]}>x{quantity}</Text>}
              </View>
              <Text style={[styles.orderItemPrice, { color: colors.primary }]}>
                {isFreeSoftcopyPrice(book!.price, book!.isSoftcopy) ? "Free" : `Rs. ${book!.price * quantity}`}
              </Text>
            </View>
          ))}
          <View style={[styles.divider, { backgroundColor: colors.border }]} />
          <View style={styles.totalRow}>
            <Text style={[styles.totalLabel, { color: colors.textPrimary }]}>Total</Text>
            <Text style={[styles.totalAmount, { color: colors.primary }]}>{displayCartTotal}</Text>
          </View>
        </View>

        <View style={[styles.deliveryNote, { backgroundColor: colors.warning + "15" }]}>
          <Ionicons name="information-circle-outline" size={16} color={colors.warning} />
          <Text style={[styles.deliveryNoteText, { color: colors.warning }]}>
            Delivery arrangements will be made between you and the seller. Contact number will be shared after payment.
          </Text>
        </View>

        <Text style={[styles.sectionTitle, { marginTop: 20, color: colors.textPrimary }]}>Select Payment Method</Text>

        <Pressable
          style={[styles.paymentCard, { backgroundColor: colors.surface, borderColor: selectedMethod === "esewa" ? "#60BB46" : colors.border }]}
          onPress={() => setSelectedMethod("esewa")}
        >
          <View style={[styles.payLogo, { backgroundColor: "#60BB46" }]}>
            <Text style={styles.payLogoText}>eSewa</Text>
          </View>
          <View style={styles.payInfo}>
            <Text style={[styles.payName, { color: colors.textPrimary }]}>eSewa</Text>
            <Text style={[styles.payDesc, { color: colors.textSecondary }]}>Nepal&apos;s most popular digital wallet</Text>
          </View>
          <View style={[styles.radioOuter, { borderColor: selectedMethod === "esewa" ? "#60BB46" : colors.border }]}>
            {selectedMethod === "esewa" && <View style={[styles.radioInner, { backgroundColor: "#60BB46" }]} />}
          </View>
        </Pressable>

        <Pressable
          style={[styles.paymentCard, { backgroundColor: colors.surface, borderColor: selectedMethod === "khalti" ? "#5C2D91" : colors.border }]}
          onPress={() => setSelectedMethod("khalti")}
        >
          <View style={[styles.payLogo, { backgroundColor: "#5C2D91" }]}>
            <Text style={styles.payLogoText}>Khalti</Text>
          </View>
          <View style={styles.payInfo}>
            <Text style={[styles.payName, { color: colors.textPrimary }]}>Khalti</Text>
            <Text style={[styles.payDesc, { color: colors.textSecondary }]}>Fast & secure digital payments</Text>
          </View>
          <View style={[styles.radioOuter, { borderColor: selectedMethod === "khalti" ? "#5C2D91" : colors.border }]}>
            {selectedMethod === "khalti" && <View style={[styles.radioInner, { backgroundColor: "#5C2D91" }]} />}
          </View>
        </Pressable>

        <View style={styles.secureRow}>
          <Ionicons name="shield-checkmark" size={14} color={colors.success} />
          <Text style={[styles.secureText, { color: colors.textSecondary }]}>100% Secure payment · SSL Encrypted</Text>
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: bottomInset + 12, backgroundColor: colors.surface, borderTopColor: colors.border }]}>
        <View style={styles.footerInfo}>
          <Text style={[styles.footerLabel, { color: colors.textSecondary }]}>Total Amount</Text>
          <Text style={[styles.footerTotal, { color: colors.primary }]}>{displayCartTotal}</Text>
        </View>
        <Pressable
          style={({ pressed }) => [styles.payBtn, { backgroundColor: colors.primary }, !selectedMethod && { opacity: 0.5 }, { opacity: pressed ? 0.85 : 1 }]}
          onPress={handlePayment}
          disabled={!selectedMethod || processing}
        >
          <Ionicons name="lock-closed" size={16} color="#fff" />
          <Text style={styles.payBtnText}>Pay Now</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 12, paddingTop: 8, borderBottomWidth: 1 },
  backPress: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 18, fontFamily: "Poppins_700Bold" },
  sellerBanner: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 16, marginTop: 12, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12 },
  sellerBannerText: { flex: 1, fontSize: 12, fontFamily: "Poppins_500Medium", minWidth: 0 },
  sectionTitle: { fontSize: 16, fontFamily: "Poppins_700Bold", marginBottom: 12 },
  orderCard: { borderRadius: 16, padding: 16, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 1, shadowRadius: 6, elevation: 3 },
  orderItem: { flexDirection: "row", alignItems: "flex-start", marginBottom: 12, gap: 10 },
  orderItemIcon: { width: 40, height: 40, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  orderItemInfo: { flex: 1 },
  orderItemTitle: { fontSize: 13, fontFamily: "Poppins_600SemiBold", lineHeight: 18 },
  orderItemAuthor: { fontSize: 11, fontFamily: "Poppins_400Regular" },
  orderItemQty: { fontSize: 11, fontFamily: "Poppins_500Medium" },
  orderItemPrice: { fontSize: 14, fontFamily: "Poppins_700Bold" },
  divider: { height: 1, marginVertical: 10 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  totalLabel: { fontSize: 15, fontFamily: "Poppins_700Bold" },
  totalAmount: { fontSize: 18, fontFamily: "Poppins_700Bold" },
  deliveryNote: { flexDirection: "row", alignItems: "flex-start", gap: 8, borderRadius: 12, padding: 12, marginTop: 12 },
  deliveryNoteText: { flex: 1, fontSize: 12, fontFamily: "Poppins_400Regular", lineHeight: 18 },
  paymentCard: { flexDirection: "row", alignItems: "center", borderRadius: 16, padding: 16, marginBottom: 12, borderWidth: 2, gap: 12, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 1, shadowRadius: 4, elevation: 2 },
  payLogo: { width: 52, height: 52, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  payLogoText: { fontSize: 11, fontFamily: "Poppins_700Bold", color: "#fff" },
  payInfo: { flex: 1 },
  payName: { fontSize: 16, fontFamily: "Poppins_700Bold" },
  payDesc: { fontSize: 12, fontFamily: "Poppins_400Regular", marginTop: 2 },
  radioOuter: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  radioInner: { width: 12, height: 12, borderRadius: 6 },
  secureRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginTop: 8 },
  secureText: { fontSize: 12, fontFamily: "Poppins_400Regular" },
  footer: { position: "absolute", bottom: 0, left: 0, right: 0, flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingTop: 14, borderTopWidth: 1, gap: 16 },
  footerInfo: { flex: 1 },
  footerLabel: { fontSize: 11, fontFamily: "Poppins_400Regular" },
  footerTotal: { fontSize: 20, fontFamily: "Poppins_700Bold" },
  payBtn: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 24, paddingVertical: 14, borderRadius: 14 },
  payBtnText: { fontSize: 15, fontFamily: "Poppins_700Bold", color: "#fff" },
  processingScreen: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, paddingHorizontal: 32 },
  payLogoLarge: { width: 100, height: 100, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  payLogoTextLarge: { fontSize: 20, fontFamily: "Poppins_700Bold", color: "#fff" },
  processingText: { fontSize: 20, fontFamily: "Poppins_700Bold" },
  processingSubText: { fontSize: 13, fontFamily: "Poppins_400Regular", textAlign: "center" },
  successScreen: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24, gap: 12 },
  successIconWrap: { width: 96, height: 96, borderRadius: 48, alignItems: "center", justifyContent: "center", marginBottom: 8 },
  successTitle: { fontSize: 28, fontFamily: "Poppins_700Bold" },
  successSubtitle: { fontSize: 14, fontFamily: "Poppins_400Regular", marginBottom: 4 },
  successCard: { width: "100%", borderRadius: 16, padding: 20, gap: 12, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 1, shadowRadius: 12, elevation: 6 },
  successRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  successLabel: { fontSize: 13, fontFamily: "Poppins_400Regular" },
  successValue: { fontSize: 13, fontFamily: "Poppins_700Bold" },
  payBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  payBadgeText: { fontSize: 11, fontFamily: "Poppins_700Bold", color: "#fff" },
  contactNote: { fontSize: 12, fontFamily: "Poppins_400Regular", textAlign: "center", paddingHorizontal: 16, lineHeight: 18 },
  homeBtn: { width: "100%", borderRadius: 14, paddingVertical: 14, alignItems: "center", marginTop: 8 },
  homeBtnText: { fontSize: 15, fontFamily: "Poppins_700Bold", color: "#fff" },
  downloadSection: { borderRadius: 16, borderWidth: 1, padding: 16, marginTop: 16, alignItems: "center", gap: 10, width: "100%" },
  downloadTitle: { fontSize: 14, fontFamily: "Poppins_700Bold", textAlign: "center" },
  downloadBtn: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 12, width: "100%", justifyContent: "center" },
  downloadBtnText: { color: "#fff", fontSize: 13, fontFamily: "Poppins_700Bold" },
  ordersBtn: { width: "100%", borderRadius: 14, paddingVertical: 14, alignItems: "center", borderWidth: 1.5 },
  ordersBtnText: { fontSize: 15, fontFamily: "Poppins_700Bold" },
});
