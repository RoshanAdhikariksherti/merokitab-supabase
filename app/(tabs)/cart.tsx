import React, { useEffect, useMemo, useRef } from "react";
import {
  View, Text, StyleSheet, ScrollView, Pressable, Platform, Image, Animated, useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import {
  useBooksState,
  useCartState,
  useSessionState,
} from "@/context/AppContext";
import { useMUI } from "@/components/MaterialUI";
import { formatBookPriceLabel, isFreeSoftcopyPrice } from "@/lib/book-price";
import { AdBanner } from "@/components/AdBanner";

const NATIVE_DRIVER = Platform.OS !== "web";

function AnimatedCartItem({ book, bookId, quantity, onRemove, onPress, colors, index }: any) {
  const slideX = useRef(new Animated.Value(60)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.95)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.spring(slideX, { toValue: 0, useNativeDriver: NATIVE_DRIVER, tension: 60, friction: 9 } as any),
      Animated.timing(opacity, { toValue: 1, duration: 300, useNativeDriver: NATIVE_DRIVER }),
      Animated.spring(scale, { toValue: 1, useNativeDriver: NATIVE_DRIVER, tension: 60, friction: 9 } as any),
    ]).start();
  }, [index, opacity, scale, slideX]);

  const isFreeSoftcopy = isFreeSoftcopyPrice(book.price, book.isSoftcopy);
  const displayPrice = formatBookPriceLabel(book.price, book.isSoftcopy);

  return (
    <Animated.View style={{ transform: [{ translateX: slideX }, { scale }], opacity, marginBottom: 12 }}>
      <Pressable
        style={[styles.cartItem, { backgroundColor: colors.card, shadowColor: colors.cardShadow }]}
        onPress={onPress}
      >
        <View style={[styles.itemImageWrap, { backgroundColor: colors.gradientLight }]}>
          {book?.imageUri ? (
            <Image source={{ uri: book.imageUri }} style={styles.itemImage} resizeMode="cover" />
          ) : (
            <Ionicons name="book" size={28} color={colors.primary} />
          )}
        </View>
        <View style={styles.itemInfo}>
          <Text style={[styles.itemTitle, { color: colors.textPrimary }]} numberOfLines={2}>{book.title}</Text>
          <Text style={[styles.itemAuthor, { color: colors.textSecondary }]}>by {book.author}</Text>
          {book.isSoftcopy ? (
            <View style={styles.softBadge}>
              <Ionicons name="document-attach" size={12} color="#7C3AED" />
              <Text style={styles.softBadgeText}>PDF / Softcopy</Text>
            </View>
          ) : (
            <View style={[styles.conditionBadge, { backgroundColor: colors.gradientLight }]}>
              <Text style={[styles.conditionText, { color: colors.primary }]}>{book.condition}</Text>
            </View>
          )}
          <View style={styles.priceRow}>
            <Text style={[styles.itemPrice, { color: colors.primary }]}>{displayPrice}</Text>
            {!isFreeSoftcopy && book.originalPrice > book.price && (
              <Text style={styles.strikePrice}>Rs. {book.originalPrice}</Text>
            )}
            {quantity > 1 && <Text style={[styles.itemQty, { color: colors.textSecondary }]}>x{quantity}</Text>}
          </View>
        </View>
        <Pressable style={styles.removeBtn} onPress={onRemove}>
          <Ionicons name="trash-outline" size={18} color="#EF4444" />
        </Pressable>
      </Pressable>
    </Animated.View>
  );
}

export default function CartScreen() {
  const insets = useSafeAreaInsets();
  const { books } = useBooksState();
  const { cart, cartTotal, cartCount, removeFromCart, setHasSeenCart } = useCartState();
  const { colors, isLoggedIn } = useSessionState();
  const { width } = useWindowDimensions();
  const { showAlert, showToast } = useMUI();
  const topInset = Platform.OS === "web" ? 67 : insets.top;
  const tabBarHeight = 84;
  const bottomInset = Platform.OS === "web" ? 34 : insets.bottom;
  const isCompact = width < 390;

  const headerY = useRef(new Animated.Value(-30)).current;
  const headerOp = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    setHasSeenCart(true);
    Animated.parallel([
      Animated.spring(headerY, { toValue: 0, useNativeDriver: NATIVE_DRIVER, tension: 60, friction: 9 }),
      Animated.timing(headerOp, { toValue: 1, duration: 300, useNativeDriver: NATIVE_DRIVER }),
    ]).start();
  }, [headerOp, headerY, setHasSeenCart]);

  const booksById = useMemo(() => {
    const map = new Map<string, any>();
    for (const book of books) map.set(book.id, book);
    return map;
  }, [books]);

  const cartItems = useMemo(
    () =>
      cart
        .map((item) => ({
          ...item,
          quantity: Math.max(1, Number(item.quantity) || 1),
          book: booksById.get(item.bookId),
        }))
        .filter((item) => item.book),
    [cart, booksById],
  );
  const isAllFreeSoftcopyCart = useMemo(
    () =>
      cartItems.length > 0 &&
      cartItems.every(({ book }) => (book ? isFreeSoftcopyPrice(book.price, book.isSoftcopy) : false)),
    [cartItems],
  );
  const displayCartTotal = isAllFreeSoftcopyCart ? "Free" : `Rs. ${cartTotal}`;

  // Multi-seller detection: group cart items by seller
  const sellerInfo = useMemo(() => {
    const sellerMap = new Map<string, { name: string; count: number; bookIds: string[] }>();
    for (const { book, bookId } of cartItems) {
      if (!book) continue;
      const sellerId = String(book.seller_id || book.sellerId || "").trim();
      if (!sellerId) continue;
      const existing = sellerMap.get(sellerId);
      if (existing) {
        existing.count++;
        existing.bookIds.push(bookId);
      } else {
        sellerMap.set(sellerId, {
          name: String(book.seller_name || book.sellerName || "Seller"),
          count: 1,
          bookIds: [bookId],
        });
      }
    }
    return {
      sellers: Array.from(sellerMap.entries()).map(([id, info]) => ({ id, ...info })),
      isMultiSeller: sellerMap.size > 1,
      sellerCount: sellerMap.size,
    };
  }, [cartItems]);
  const { isMultiSeller, sellers: uniqueSellers } = sellerInfo;

  async function handleRemove(bookId: string) {
    if (Platform.OS !== "web") await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      await removeFromCart(bookId);
      showToast("Item removed from cart", "info", 2000);
    } catch (error) {
      console.error("Failed to remove item from cart", error);
      showToast("Couldn't remove item. Please try again.", "error", 2500);
    }
  }

  function handleCheckout() {
    if (!isLoggedIn) {
      showAlert({
        title: "Login Required",
        message: "Please login to continue.",
        type: "warning",
        confirmText: "Login",
        cancelText: "Cancel",
        onConfirm: () => router.push("/login"),
      });
      return;
    }
    if (isMultiSeller) {
      showAlert({
        title: "Multiple Sellers",
        message: "Your cart has items from different sellers. Please keep items from only one seller to proceed.",
        type: "warning",
        confirmText: "OK",
      });
      return;
    }
    router.push("/checkout");
  }

  const totalSavings = useMemo(
    () => cartItems.reduce((sum, { book, quantity }) => sum + ((book!.originalPrice - book!.price) * quantity), 0),
    [cartItems],
  );

  if (cartItems.length === 0) {
    return (
      <View style={[styles.emptyWrap, { paddingTop: topInset + 20, backgroundColor: colors.background }]}>
        <View style={[styles.emptyIconWrap, { backgroundColor: colors.gradientLight }]}>
          <Ionicons name="cart-outline" size={56} color={colors.primary} />
        </View>
        <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>Your cart is empty</Text>
        <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Browse books and add them to your cart</Text>
        <Pressable style={[styles.browseBtn, { backgroundColor: colors.primary }]} onPress={() => router.push("/browse")}>
          <Ionicons name="search" size={18} color="#fff" />
          <Text style={styles.browseBtnText}>Browse</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <LinearGradient
        colors={[colors.background, colors.gradientLight]}
        style={StyleSheet.absoluteFillObject}
      />
      <Animated.View style={[
        styles.header,
        { backgroundColor: colors.surface, borderBottomColor: colors.border, paddingTop: topInset + 8,
          transform: [{ translateY: headerY }], opacity: headerOp }
      ]}>
        <View>
          <Text style={[styles.title, { color: colors.textPrimary }]}>Cart</Text>
          <Text style={[styles.itemCount, { color: colors.textSecondary }]}>{cartCount} {cartCount === 1 ? "item" : "items"}</Text>
        </View>
        <View style={[styles.totalChip, { backgroundColor: colors.primary + "18" }]}>
          <Text style={[styles.totalChipText, { color: colors.primary }]}>{displayCartTotal}</Text>
        </View>
      </Animated.View>

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: isCompact ? 12 : 16, paddingBottom: 120 + tabBarHeight + bottomInset, paddingTop: 14 }}
        showsVerticalScrollIndicator={false}
      >
        {cartItems.map(({ book, bookId, quantity }, idx) => {
          const rowKey = `cart-${bookId || book?.id || "item"}-${idx}`;
          const targetBookId = bookId || book?.id || "";
          return (
          <AnimatedCartItem
            key={rowKey}
            book={book}
            bookId={bookId}
            quantity={quantity}
            index={idx}
            colors={colors}
            onPress={() => targetBookId && router.push({ pathname: "/book/[id]", params: { id: targetBookId } })}
            onRemove={() => targetBookId && handleRemove(targetBookId)}
          />
        )})}

        {isMultiSeller && (
          <View style={styles.multiSellerWarning}>
            <View style={styles.multiSellerHeader}>
              <Ionicons name="warning" size={20} color="#DC2626" />
              <Text style={styles.multiSellerTitle}>Multiple Sellers Detected</Text>
            </View>
            <Text style={styles.multiSellerDesc}>
              You can only checkout items from one seller at a time. Remove items so all remaining items are from the same seller.
            </Text>
            <View style={styles.multiSellerList}>
              {uniqueSellers.map((seller) => (
                <View key={seller.id} style={styles.multiSellerRow}>
                  <View style={styles.multiSellerDot} />
                  <Text style={styles.multiSellerName}>{seller.name}</Text>
                  <Text style={styles.multiSellerCount}>{seller.count} {seller.count === 1 ? "item" : "items"}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        <View style={styles.warningBox}>
          <Ionicons name="alert-circle" size={16} color="#D97706" />
          <Text style={styles.warningText}>Verify book details and seller info before purchase.</Text>
        </View>

        <AdBanner size="banner" style={{ marginBottom: 16 }} />

        <View style={[styles.summaryCard, { backgroundColor: colors.card, shadowColor: colors.cardShadow }]}>
          <View style={styles.summaryHeader}>
            <Ionicons name="receipt-outline" size={18} color={colors.primary} />
            <Text style={[styles.summaryTitle, { color: colors.textPrimary }]}>Order Summary</Text>
          </View>
          {cartItems.map(({ book, bookId, quantity }, idx) => (
            <View key={`summary-${bookId || book?.id || "item"}-${idx}`} style={styles.summaryRow}>
              <Text style={[styles.summaryBookName, { color: colors.textSecondary }]} numberOfLines={1}>{book!.title}</Text>
              <Text style={[styles.summaryBookPrice, { color: colors.textPrimary }]}>
                {isFreeSoftcopyPrice(book!.price, book!.isSoftcopy) ? "Free" : `Rs. ${book!.price * quantity}`}
              </Text>
            </View>
          ))}
          <View style={[styles.divider, { backgroundColor: colors.border }]} />
          <View style={styles.summaryRow}>
            <Text style={[styles.summaryTotal, { color: colors.textPrimary }]}>Total Amount</Text>
            <Text style={[styles.summaryTotalPrice, { color: colors.primary }]}>{displayCartTotal}</Text>
          </View>
          {totalSavings > 0 && (
            <View style={styles.savingsRow}>
              <Ionicons name="pricetag" size={13} color="#16A34A" />
              <Text style={styles.savingsText}>You save Rs. {totalSavings} on this order!</Text>
            </View>
          )}
        </View>
      </ScrollView>

      <View style={[styles.checkoutBar, { bottom: tabBarHeight, backgroundColor: colors.surface, borderTopColor: colors.border, left: isCompact ? 8 : 10, right: isCompact ? 8 : 10 }]}>
        <Pressable
          style={({ pressed }) => [styles.checkoutBtn, { backgroundColor: isMultiSeller ? "#9CA3AF" : colors.primary, opacity: pressed ? 0.9 : 1 }]}
          onPress={handleCheckout}
          disabled={isMultiSeller}
        >
          <Text style={styles.checkoutBtnText}>{isMultiSeller ? "Remove items to checkout" : "Proceed to checkout"}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingBottom: 14, borderBottomWidth: 1,
    borderBottomLeftRadius: 20, borderBottomRightRadius: 20, shadowColor: "#000", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.08, shadowRadius: 10, elevation: 2,
  },
  title: { fontSize: 22, fontFamily: "Poppins_700Bold" },
  itemCount: { fontSize: 12, fontFamily: "Poppins_400Regular", marginTop: 2 },
  totalChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 14 },
  totalChipText: { fontSize: 16, fontFamily: "Poppins_700Bold" },
  cartItem: {
    flexDirection: "row", borderRadius: 22, padding: 14, shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.14, shadowRadius: 10, elevation: 5, alignItems: "flex-start",
    borderWidth: 1, borderColor: "rgba(255,255,255,0.28)",
  },
  itemImageWrap: { width: 68, height: 90, borderRadius: 12, alignItems: "center", justifyContent: "center", marginRight: 14, overflow: "hidden" },
  itemImage: { width: "100%", height: "100%" },
  itemInfo: { flex: 1, gap: 4 },
  itemTitle: { fontSize: 14, fontFamily: "Poppins_600SemiBold", lineHeight: 20 },
  itemAuthor: { fontSize: 12, fontFamily: "Poppins_400Regular" },
  softBadge: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", backgroundColor: "#F3E8FF", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  softBadgeText: { fontSize: 10, fontFamily: "Poppins_600SemiBold", color: "#7C3AED" },
  conditionBadge: { alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  conditionText: { fontSize: 11, fontFamily: "Poppins_600SemiBold" },
  priceRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 2 },
  itemPrice: { fontSize: 16, fontFamily: "Poppins_700Bold" },
  strikePrice: { fontSize: 11, color: "#9CA3AF", textDecorationLine: "line-through" },
  itemQty: { fontSize: 12, fontFamily: "Poppins_500Medium" },
  removeBtn: { padding: 6, marginLeft: 4 },
  multiSellerWarning: { backgroundColor: "#FEF2F2", borderWidth: 1.5, borderColor: "#FCA5A5", borderRadius: 16, padding: 16, marginBottom: 14, gap: 10 },
  multiSellerHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  multiSellerTitle: { fontSize: 15, fontFamily: "Poppins_700Bold", color: "#DC2626" },
  multiSellerDesc: { fontSize: 12, fontFamily: "Poppins_400Regular", color: "#7F1D1D", lineHeight: 18 },
  multiSellerList: { gap: 6, marginTop: 4 },
  multiSellerRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  multiSellerDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#EF4444" },
  multiSellerName: { flex: 1, fontSize: 13, fontFamily: "Poppins_600SemiBold", color: "#991B1B" },
  multiSellerCount: { fontSize: 12, fontFamily: "Poppins_400Regular", color: "#B91C1C" },
  warningBox: { flexDirection: "row", alignItems: "center", gap: 8, padding: 12, borderRadius: 14, marginBottom: 12, backgroundColor: "#FEF3C7", borderWidth: 1, borderColor: "#FCD34D" },
  warningText: { flex: 1, fontSize: 12, fontFamily: "Poppins_500Medium", color: "#92400E", lineHeight: 17 },
  summaryCard: {
    borderRadius: 22, padding: 18, shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.12, shadowRadius: 12, elevation: 5,
    borderWidth: 1, borderColor: "rgba(255,255,255,0.24)",
  },
  summaryHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 14 },
  summaryTitle: { fontSize: 15, fontFamily: "Poppins_700Bold" },
  summaryRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  summaryBookName: { fontSize: 13, fontFamily: "Poppins_400Regular", flex: 1, marginRight: 8 },
  summaryBookPrice: { fontSize: 13, fontFamily: "Poppins_600SemiBold" },
  divider: { height: 1, marginVertical: 12 },
  summaryTotal: { fontSize: 15, fontFamily: "Poppins_700Bold" },
  summaryTotalPrice: { fontSize: 20, fontFamily: "Poppins_700Bold" },
  savingsRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8 },
  savingsText: { fontSize: 12, fontFamily: "Poppins_600SemiBold", color: "#16A34A" },
  checkoutBar: {
    position: "absolute", left: 10, right: 10, flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingVertical: 12, gap: 12, borderTopWidth: 1,
    borderRadius: 18, shadowColor: "#000", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.12, shadowRadius: 8, elevation: 6,
  },
  checkoutBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", borderRadius: 18, paddingVertical: 15, elevation: 4 },
  checkoutBtnText: { fontSize: 14, fontFamily: "Poppins_700Bold", color: "#fff" },
  emptyWrap: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, paddingHorizontal: 40 },
  emptyIconWrap: { width: 110, height: 110, borderRadius: 55, alignItems: "center", justifyContent: "center" },
  emptyTitle: { fontSize: 20, fontFamily: "Poppins_700Bold" },
  emptyText: { fontSize: 14, fontFamily: "Poppins_400Regular", textAlign: "center" },
  browseBtn: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 28, paddingVertical: 14, borderRadius: 16, elevation: 4 },
  browseBtnText: { fontSize: 14, fontFamily: "Poppins_700Bold", color: "#fff" },
});

