import React, { useMemo, useState, useRef, useEffect } from "react";
import {
  View, Text, StyleSheet, ScrollView, Pressable, Platform, Modal, Animated, ActivityIndicator,
} from "react-native";

const NATIVE_DRIVER = Platform.OS !== "web";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { useCartState, useSessionState } from "@/context/AppContext";
import { useMUI } from "@/components/MaterialUI";
import { formatBookPriceLabel } from "@/lib/book-price";

export default function TransactionHistoryScreen() {
  const insets = useSafeAreaInsets();
  const { orders } = useCartState();
  const { colors, profile } = useSessionState();
  const { showToast } = useMUI();
  const topInset = Platform.OS === "web" ? 67 : insets.top;
  const [statementVisible, setStatementVisible] = useState(false);
  const [statementAction, setStatementAction] = useState<"print" | "download" | null>(null);
  const statementScale = useRef(new Animated.Value(0.9)).current;
  const statementOpacity = useRef(new Animated.Value(0)).current;

  const totalSpent = useMemo(() =>
    orders.reduce((sum, o) => sum + o.totalAmount, 0), [orders]
  );

  const completedOrders = orders.filter(o => o.status === "delivered");
  const pendingOrders = orders.filter(o => o.status !== "delivered");

  useEffect(() => {
    if (!statementVisible) return;
    statementScale.setValue(0.9);
    statementOpacity.setValue(0);
    Animated.parallel([
      Animated.spring(statementScale, { toValue: 1, useNativeDriver: NATIVE_DRIVER, tension: 75, friction: 9 }),
      Animated.timing(statementOpacity, { toValue: 1, duration: 220, useNativeDriver: NATIVE_DRIVER }),
    ]).start();
  }, [statementOpacity, statementScale, statementVisible]);

  function closeStatement() {
    Animated.parallel([
      Animated.timing(statementScale, { toValue: 0.92, duration: 150, useNativeDriver: NATIVE_DRIVER }),
      Animated.timing(statementOpacity, { toValue: 0, duration: 150, useNativeDriver: NATIVE_DRIVER }),
    ]).start(() => setStatementVisible(false));
  }

  function handlePrintStatement() {
    setStatementVisible(true);
  }

  function esc(value: string) {
    return value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function buildStatementHtml() {
    const statementDate = new Date().toLocaleString();
    const orderRows = orders.map((order) => {
      const itemText = order.items
        .map((item) => `${item.book?.title || "Book"} x${item.quantity}`)
        .join(", ");
      return `
        <tr>
          <td>${esc(order.id.slice(-6).toUpperCase())}</td>
          <td>${esc(new Date(order.createdAt).toLocaleDateString())}</td>
          <td>${esc((order.paymentMethod || "").toUpperCase())}</td>
          <td>${esc(order.status)}</td>
          <td>${esc(itemText)}</td>
          <td>Rs. ${order.totalAmount}</td>
        </tr>
      `;
    }).join("");

    return `
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Transaction Statement</title>
    <style>
      body { font-family: Arial, sans-serif; margin: 24px; color: #0f172a; }
      h1 { margin: 0 0 6px 0; font-size: 24px; }
      .meta { margin: 0 0 18px 0; color: #475569; font-size: 13px; }
      .summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin-bottom: 16px; }
      .card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px; }
      .label { font-size: 11px; color: #64748b; margin-bottom: 4px; text-transform: uppercase; }
      .value { font-size: 16px; font-weight: bold; color: #0f172a; }
      table { width: 100%; border-collapse: collapse; font-size: 12px; }
      th, td { border: 1px solid #e2e8f0; padding: 8px; text-align: left; vertical-align: top; }
      th { background: #eff6ff; color: #1e3a8a; }
      .right { text-align: right; }
    </style>
  </head>
  <body>
    <h1>Mero Kitab - Transaction Statement</h1>
    <p class="meta">User: ${esc(profile.name || "User")} | Generated: ${esc(statementDate)}</p>

    <div class="summary">
      <div class="card"><div class="label">Total Transactions</div><div class="value">${orders.length}</div></div>
      <div class="card"><div class="label">Completed Orders</div><div class="value">${completedOrders.length}</div></div>
      <div class="card"><div class="label">Pending Orders</div><div class="value">${pendingOrders.length}</div></div>
      <div class="card"><div class="label">Total Spent</div><div class="value">Rs. ${totalSpent}</div></div>
    </div>

    <table>
      <thead>
        <tr>
          <th>Order ID</th>
          <th>Date</th>
          <th>Payment</th>
          <th>Status</th>
          <th>Items</th>
          <th class="right">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${orderRows || `<tr><td colspan="6">No transactions found.</td></tr>`}
      </tbody>
    </table>
  </body>
</html>
`;
  }

  async function handlePrintNow() {
    setStatementAction("print");
    try {
      const html = buildStatementHtml();
      if (Platform.OS === "web") {
        const printWindow = window.open("", "_blank", "noopener,noreferrer");
        if (!printWindow) {
          showToast("Browser blocked print popup. Please allow popups.", "warning");
          return;
        }
        printWindow.document.write(html);
        printWindow.document.close();
        printWindow.focus();
        setTimeout(() => printWindow.print(), 300);
      } else {
        await Print.printAsync({ html });
      }
      showToast("Print dialog opened.", "success", 2200, "Ready to Print");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to open print dialog.";
      showToast(message, "error");
    } finally {
      setStatementAction(null);
    }
  }

  async function handleDownloadStatement() {
    setStatementAction("download");
    try {
      const html = buildStatementHtml();
      const filename = `transaction-statement-${new Date().toISOString().slice(0, 10)}`;

      if (Platform.OS === "web") {
        const blob = new Blob([html], { type: "text/html;charset=utf-8" });
        const href = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = href;
        anchor.download = `${filename}.html`;
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        URL.revokeObjectURL(href);
        showToast("Statement downloaded.", "success", 2200, "Download Complete");
      } else {
        const file = await Print.printToFileAsync({ html });
        const canShare = await Sharing.isAvailableAsync();
        if (canShare) {
          await Sharing.shareAsync(file.uri, {
            mimeType: "application/pdf",
            UTI: "com.adobe.pdf",
            dialogTitle: "Save or share transaction statement",
          });
          showToast("PDF generated. Choose Save to download.", "success", 2500, "PDF Ready");
        } else {
          showToast(`PDF saved at: ${file.uri}`, "success", 3800, "PDF Ready");
        }
      }
      closeStatement();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to generate statement.";
      showToast(message, "error");
    } finally {
      setStatementAction(null);
    }
  }

  function getStatusColor(status: string) {
    if (status === "delivered") return colors.success;
    if (status === "confirmed") return colors.primary;
    return colors.warning;
  }

  function getStatusIcon(status: string) {
    if (status === "delivered") return "checkmark-circle";
    if (status === "confirmed") return "time";
    return "hourglass";
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 100 }}>
        {/* Header */}
        <LinearGradient
          colors={[colors.gradient1, colors.gradient2]}
          style={[styles.header, { paddingTop: topInset + 12 }]}
        >
          <View style={styles.headerRow}>
            <Pressable style={styles.backBtn} onPress={() => router.back()}>
              <Ionicons name="arrow-back" size={22} color="#fff" />
            </Pressable>
            <Text style={styles.headerTitle}>Transaction History</Text>
            <Pressable style={styles.printBtn} onPress={handlePrintStatement}>
              <Ionicons name="print-outline" size={20} color="#fff" />
            </Pressable>
          </View>

          {/* Summary */}
          <View style={styles.summaryRow}>
            <View style={styles.summaryCard}>
              <Text style={styles.summaryNum}>{orders.length}</Text>
              <Text style={styles.summaryLabel}>Total</Text>
            </View>
            <View style={styles.summaryCard}>
              <Text style={styles.summaryNum}>{completedOrders.length}</Text>
              <Text style={styles.summaryLabel}>Completed</Text>
            </View>
            <View style={styles.summaryCard}>
              <Text style={styles.summaryNum}>Rs. {totalSpent}</Text>
              <Text style={styles.summaryLabel}>Total Spent</Text>
            </View>
          </View>
        </LinearGradient>

        <View style={styles.content}>
          {/* Print Statement Button */}
          <Pressable
            style={[styles.printStatementBtn, { backgroundColor: colors.card, borderColor: colors.primary }]}
            onPress={handlePrintStatement}
          >
            <Ionicons name="document-text-outline" size={20} color={colors.primary} />
            <Text style={[styles.printStatementText, { color: colors.primary }]}>Print / Download Statement</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.primary} />
          </Pressable>

          {orders.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="receipt-outline" size={56} color={colors.border} />
              <Text style={[styles.emptyTitle, { color: colors.textSecondary }]}>No transactions yet</Text>
              <Text style={[styles.emptySub, { color: colors.textTertiary }]}>
                Your purchase history will appear here
              </Text>
            </View>
          ) : (
            <>
              {orders.map(order => (
                <View key={order.id} style={[styles.orderCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  {/* Order header */}
                  <View style={styles.orderHeader}>
                    <View>
                      <Text style={[styles.orderId, { color: colors.textTertiary }]}>
                        Order #{order.id.slice(-6).toUpperCase()}
                      </Text>
                      <Text style={[styles.orderDate, { color: colors.textSecondary }]}>
                        {new Date(order.createdAt).toLocaleDateString("en", {
                          year: "numeric", month: "short", day: "numeric"
                        })}
                      </Text>
                    </View>
                    <View style={[styles.statusBadge, { backgroundColor: getStatusColor(order.status) + "20" }]}>
                      <Ionicons name={getStatusIcon(order.status) as any} size={12} color={getStatusColor(order.status)} />
                      <Text style={[styles.statusText, { color: getStatusColor(order.status) }]}>
                        {order.status.charAt(0).toUpperCase() + order.status.slice(1)}
                      </Text>
                    </View>
                  </View>

                  {/* Items */}
                  {order.items.map((item, idx) => (
                    <View key={idx} style={[styles.itemRow, { borderTopColor: colors.border }]}>
                      <Ionicons name="book-outline" size={14} color={colors.primary} />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.itemTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                          {item.book?.title || "Book"}
                        </Text>
                        <Text style={[styles.itemAuthor, { color: colors.textTertiary }]}>
                          by {item.book?.author || "Unknown"}
                        </Text>
                      </View>
                      <Text style={[styles.itemPrice, { color: colors.primary }]}>
                        {formatBookPriceLabel(item.book?.price || 0, item.book?.isSoftcopy)}
                      </Text>
                    </View>
                  ))}

                  {/* Total row */}
                  <View style={[styles.totalRow, { borderTopColor: colors.border }]}>
                    <View style={styles.paymentBadge}>
                      <Ionicons name="card-outline" size={12} color={colors.textTertiary} />
                      <Text style={[styles.paymentText, { color: colors.textTertiary }]}>
                        {order.paymentMethod?.toUpperCase()}
                      </Text>
                    </View>
                    <Text style={[styles.totalAmount, { color: colors.textPrimary }]}>
                      Total: <Text style={{ color: colors.primary }}>Rs. {order.totalAmount}</Text>
                    </Text>
                  </View>
                </View>
              ))}
            </>
          )}
        </View>
      </ScrollView>

      <Modal visible={statementVisible} transparent animationType="none" onRequestClose={closeStatement}>
        <View style={styles.statementOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeStatement} />
          <Animated.View style={[styles.statementCard, { backgroundColor: colors.surface, transform: [{ scale: statementScale }], opacity: statementOpacity }]}>
            <LinearGradient colors={[colors.gradient1, colors.gradient2]} style={styles.statementHeader}>
              <Pressable style={styles.statementCloseBtn} onPress={closeStatement} disabled={!!statementAction}>
                <Ionicons name="close" size={18} color="#fff" />
              </Pressable>
              <Ionicons name="document-text-outline" size={24} color="#fff" />
              <Text style={styles.statementTitle}>Print Statement</Text>
              <Text style={styles.statementSub}>{profile.name}</Text>
            </LinearGradient>

            <View style={styles.statementBody}>
              <View style={styles.statementRow}>
                <Text style={[styles.statementLabel, { color: colors.textSecondary }]}>Total Transactions</Text>
                <Text style={[styles.statementValue, { color: colors.textPrimary }]}>{orders.length}</Text>
              </View>
              <View style={styles.statementRow}>
                <Text style={[styles.statementLabel, { color: colors.textSecondary }]}>Completed Orders</Text>
                <Text style={[styles.statementValue, { color: colors.textPrimary }]}>{completedOrders.length}</Text>
              </View>
              <View style={styles.statementRow}>
                <Text style={[styles.statementLabel, { color: colors.textSecondary }]}>Pending Orders</Text>
                <Text style={[styles.statementValue, { color: colors.textPrimary }]}>{pendingOrders.length}</Text>
              </View>
              <View style={[styles.statementRow, { marginTop: 6 }]}>
                <Text style={[styles.statementTotalLabel, { color: colors.textPrimary }]}>Total Spent</Text>
                <Text style={[styles.statementTotalValue, { color: colors.primary }]}>Rs. {totalSpent}</Text>
              </View>
            </View>

            <View style={styles.statementActions}>
              <Pressable
                style={[styles.statementBtnOutline, { borderColor: colors.primary, opacity: statementAction ? 0.65 : 1 }]}
                onPress={handlePrintNow}
                disabled={!!statementAction}
              >
                {statementAction === "print" ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <>
                    <Ionicons name="print-outline" size={16} color={colors.primary} />
                    <Text style={[styles.statementBtnOutlineText, { color: colors.primary }]}>Print</Text>
                  </>
                )}
              </Pressable>
              <Pressable
                style={[styles.statementBtnPrimary, { backgroundColor: colors.primary, opacity: statementAction ? 0.75 : 1 }]}
                onPress={handleDownloadStatement}
                disabled={!!statementAction}
              >
                {statementAction === "download" ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="download-outline" size={16} color="#fff" />
                    <Text style={styles.statementBtnPrimaryText}>Download PDF</Text>
                  </>
                )}
              </Pressable>
            </View>
          </Animated.View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingBottom: 24 },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingBottom: 20 },
  backBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 18, fontFamily: "Poppins_700Bold", color: "#fff" },
  printBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center" },
  summaryRow: { flexDirection: "row", paddingHorizontal: 20, gap: 12 },
  summaryCard: { flex: 1, backgroundColor: "rgba(255,255,255,0.2)", borderRadius: 16, padding: 14, alignItems: "center" },
  summaryNum: { fontSize: 18, fontFamily: "Poppins_700Bold", color: "#fff" },
  summaryLabel: { fontSize: 11, fontFamily: "Poppins_400Regular", color: "rgba(255,255,255,0.85)", marginTop: 2 },
  content: { padding: 16, gap: 12 },
  printStatementBtn: { flexDirection: "row", alignItems: "center", gap: 10, padding: 14, borderRadius: 14, borderWidth: 1.5, marginBottom: 4 },
  printStatementText: { flex: 1, fontFamily: "Poppins_600SemiBold", fontSize: 14 },
  empty: { alignItems: "center", paddingTop: 60, gap: 10 },
  emptyTitle: { fontSize: 16, fontFamily: "Poppins_600SemiBold" },
  emptySub: { fontSize: 13, fontFamily: "Poppins_400Regular", textAlign: "center" },
  orderCard: { borderRadius: 16, borderWidth: 1, overflow: "hidden" },
  orderHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", padding: 14 },
  orderId: { fontSize: 12, fontFamily: "Poppins_700Bold" },
  orderDate: { fontSize: 12, fontFamily: "Poppins_400Regular", marginTop: 2 },
  statusBadge: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 },
  statusText: { fontSize: 11, fontFamily: "Poppins_700Bold" },
  itemRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: 1 },
  itemTitle: { fontSize: 13, fontFamily: "Poppins_600SemiBold" },
  itemAuthor: { fontSize: 11, fontFamily: "Poppins_400Regular" },
  itemPrice: { fontSize: 13, fontFamily: "Poppins_700Bold" },
  totalRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 14, paddingVertical: 12, borderTopWidth: 1 },
  paymentBadge: { flexDirection: "row", alignItems: "center", gap: 4 },
  paymentText: { fontSize: 11, fontFamily: "Poppins_500Medium" },
  totalAmount: { fontSize: 14, fontFamily: "Poppins_600SemiBold" },
  statementOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center", padding: 20 },
  statementCard: { width: "100%", maxWidth: 370, borderRadius: 22, overflow: "hidden", elevation: 12, shadowColor: "#000", shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.25, shadowRadius: 20 },
  statementHeader: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 16, alignItems: "center", gap: 4 },
  statementCloseBtn: { position: "absolute", top: 10, right: 10, width: 30, height: 30, borderRadius: 15, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center" },
  statementTitle: { fontSize: 20, fontFamily: "Poppins_700Bold", color: "#fff" },
  statementSub: { fontSize: 12, fontFamily: "Poppins_400Regular", color: "rgba(255,255,255,0.88)" },
  statementBody: { padding: 18, gap: 10 },
  statementRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  statementLabel: { fontSize: 13, fontFamily: "Poppins_500Medium" },
  statementValue: { fontSize: 14, fontFamily: "Poppins_700Bold" },
  statementTotalLabel: { fontSize: 15, fontFamily: "Poppins_700Bold" },
  statementTotalValue: { fontSize: 18, fontFamily: "Poppins_700Bold" },
  statementActions: { flexDirection: "row", gap: 10, padding: 16, borderTopWidth: 1, borderTopColor: "#E5E7EB" },
  statementBtnOutline: { flex: 1, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6, borderRadius: 12, borderWidth: 1.5, paddingVertical: 12 },
  statementBtnOutlineText: { fontSize: 13, fontFamily: "Poppins_700Bold" },
  statementBtnPrimary: { flex: 1.3, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 12, paddingVertical: 12 },
  statementBtnPrimaryText: { fontSize: 13, fontFamily: "Poppins_700Bold", color: "#fff" },
});

