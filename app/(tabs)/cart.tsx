import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  View, Text, StyleSheet, ScrollView, Pressable, Platform, Animated, useWindowDimensions, RefreshControl,
} from "react-native";
import { Image } from "expo-image";
import { useResponsive, centeredContent } from "@/lib/responsive";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import { getOptimizedImageUrl } from "@/lib/media";
import {
  useBooksState,
  useCartState,
  useSessionState,
} from "@/context/AppContext";
import { useMUI } from "@/components/MaterialUI";
import { formatBookPriceLabel, isFreeSoftcopyPrice } from "@/lib/book-price";
import { AdBanner } from "@/components/AdBanner";
import { ShimmerCartScreen } from "@/components/Shimmer";
import { useAnimatedValue } from "@/hooks/useAnimatedValue";

const NATIVE_DRIVER = Platform.OS !== "web";
const MAX_QTY = 10;

interface ResolvedCartItem {
  bookId: string;
  quantity: number;
  book: any | undefined;
}

function QuantityStepper({ quantity, onDecrease, onIncrease, colors, disabled, testIdSuffix }: {
  quantity: number;
  onDecrease: () => void;
  onIncrease: () => void;
  colors: any;
  disabled?: boolean;
  testIdSuffix: string;
}) {
  return (
    <View style={[styles.stepper, { borderColor: colors.border }]}>
      <Pressable onPress={onDecrease} disabled={disabled || quantity <= 1} hitSlop={8} style={styles.stepBtn} testID={`qty-decrease-${testIdSuffix}`}>
        <Ionicons name="remove" size={18} color={disabled || quantity <= 1 ? "#9CA3AF" : colors.primary} />
      </Pressable>
      <Text style={[styles.stepValue, { color: colors.textPrimary }]}>{quantity}</Text>
      <Pressable onPress={onIncrease} disabled={disabled || quantity >= MAX_QTY} hitSlop={8} style={styles.stepBtn} testID={`qty-increase-${testIdSuffix}`}>
        <Ionicons name="add" size={18} color={disabled || quantity >= MAX_QTY ? "#9CA3AF" : colors.primary} />
      </Pressable>
    </View>
  );
}

function AnimatedCartItem({ item, onRemove, onPress, onIncrease, onDecrease, onSelect, selected, colors, index, unavailable, qtyBusy }: {
  item: ResolvedCartItem;
  onRemove: () => void;
  onPress: () => void;
  onIncrease: () => void;
  onDecrease: () => void;
  onSelect: () => void;
  selected: boolean;
  colors: any;
  index: number;
  unavailable?: boolean;
  qtyBusy?: boolean;
}) {
  const { book, quantity, bookId } = item;
  const slideX = useAnimatedValue(60);
  const opacity = useAnimatedValue(0);
  const scale = useAnimatedValue(0.95);

  useEffect(() => {
    Animated.parallel([
      Animated.spring(slideX, { toValue: 0, useNativeDriver: NATIVE_DRIVER, tension: 60, friction: 9 } as any),
      Animated.timing(opacity, { toValue: 1, duration: 300, useNativeDriver: NATIVE_DRIVER }),
      Animated.spring(scale, { toValue: 1, useNativeDriver: NATIVE_DRIVER, tension: 60, friction: 9 } as any),
    ]).start();
  }, [index, opacity, scale, slideX]);

  const isFreeSoftcopy = book ? isFreeSoftcopyPrice(book.price, book.isSoftcopy) : false;
  const displayPrice = book ? formatBookPriceLabel(book.price, book.isSoftcopy) : "—";

  return (
    <Animated.View style={{ transform: [{ translateX: slideX }, { scale }], opacity, marginBottom: 12 }}>
      <View
        style={[
          styles.cartItem,
          { backgroundColor: colors.card, shadowColor: colors.cardShadow },
          unavailable && { opacity: 0.6 },
        ]}
      >
        {!unavailable && (
          <Pressable onPress={onSelect} hitSlop={8} style={styles.selectWrap}>
            <View style={[styles.checkbox, selected ? { backgroundColor: colors.primary, borderColor: colors.primary } : { borderColor: colors.border }]}>
              {selected && <Ionicons name="checkmark" size={14} color="#fff" />}
            </View>
          </Pressable>
        )}
        <Pressable style={styles.itemBody} onPress={unavailable ? undefined : onPress}>
          <View style={[styles.itemImageWrap, { backgroundColor: colors.gradientLight }]}>
            {book?.imageUri ? (
              <Image
                source={{ uri: getOptimizedImageUrl(book.imageUri, { width: 160, quality: 70, resize: "cover" }) }}
                style={styles.itemImage}
                contentFit="cover"
                cachePolicy="memory-disk"
                transition={120}
              />
            ) : (
              <Ionicons name="book" size={28} color={colors.primary} />
            )}
          </View>
          <View style={styles.itemInfo}>
            <Text style={[styles.itemTitle, { color: colors.textPrimary }]} numberOfLines={2}>{book?.title || "Item no longer available"}</Text>
            <Text style={[styles.itemAuthor, { color: colors.textSecondary }]}>by {book?.author || "Unknown"}</Text>
            {unavailable ? (
              <View style={styles.unavailableBadge}>
                <Ionicons name="close-circle" size={12} color="#DC2626" />
                <Text style={styles.unavailableBadgeText}>{book?.isSold ? "Sold out" : "Unavailable"}</Text>
              </View>
            ) : book.isSoftcopy ? (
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
              {!isFreeSoftcopy && book?.originalPrice > book?.price && (
                <Text style={styles.strikePrice}>Rs. {book.originalPrice}</Text>
              )}
            </View>
          </View>
        </Pressable>
        <View style={styles.itemActions}>
          {!unavailable && (
            <QuantityStepper
              quantity={quantity}
              onDecrease={onDecrease}
              onIncrease={onIncrease}
              colors={colors}
              disabled={qtyBusy}
              testIdSuffix={bookId || String(index)}
            />
          )}
          <Pressable style={styles.removeBtn} onPress={onRemove} hitSlop={6}>
            <Ionicons name="trash-outline" size={18} color="#EF4444" />
          </Pressable>
        </View>
      </View>
    </Animated.View>
  );
}

export default function CartScreen() {
  const insets = useSafeAreaInsets();
  const { books, booksLoading, refreshBooks } = useBooksState();
  const {
    cart, cartTotal, cartCount, removeFromCart, updateCartQuantity, clearCart, setHasSeenCart,
  } = useCartState();
  const { colors } = useSessionState();
  const { width } = useWindowDimensions();
  const r = useResponsive();
  const { showAlert, showToast } = useMUI();
  const topInset = Platform.OS === "web" ? 67 : insets.top;
  const tabBarHeight = 84;
  const bottomInset = Platform.OS === "web" ? 34 : insets.bottom;
  const isCompact = width < 390;

  const [deselectedIds, setDeselectedIds] = useState<Set<string>>(new Set());
  const [refreshing, setRefreshing] = useState(false);
  const [busyQtyIds, setBusyQtyIds] = useState<Set<string>>(new Set());

  const handleRefresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await refreshBooks();
    } finally {
      setRefreshing(false);
    }
  }, [refreshing, refreshBooks]);

  const headerY = useAnimatedValue(-30);
  const headerOp = useAnimatedValue(0);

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

  const rawItems = useMemo<ResolvedCartItem[]>(
    () =>
      cart.map((item) => ({
        bookId: item.bookId,
        quantity: Math.max(1, Number(item.quantity) || 1),
        book: booksById.get(item.bookId),
      })),
    [cart, booksById],
  );

  const availableItems = useMemo(
    () => rawItems.filter((i) => i.book && !i.book.isSold),
    [rawItems],
  );
  const unavailableItems = useMemo(
    () => rawItems.filter((i) => !i.book || i.book.isSold),
    [rawItems],
  );

  const isAllFreeSoftcopyCart = useMemo(
    () =>
      availableItems.length > 0 &&
      availableItems.every(({ book }) => isFreeSoftcopyPrice(book.price, book.isSoftcopy)),
    [availableItems],
  );
  const displayCartTotal = isAllFreeSoftcopyCart ? "Free" : `Rs. ${cartTotal}`;

  // Group available items by seller so a multi-seller cart can be checked out one seller at a
  // time (mk_place_order only accepts a single seller and clears the whole cart server-side).
  // mapServerBook stores the seller UUID on `sellerPhone`, so check it as well as raw seller_id/sellerId.
  const sellerGroups = useMemo(() => {
    const map = new Map<string, { id: string; name: string; items: ResolvedCartItem[]; total: number; allFree: boolean }>();
    for (const item of availableItems) {
      const b = item.book;
      const sid = String(b.seller_id || b.sellerId || b.sellerPhone || "").trim() || "__unknown__";
      const existing = map.get(sid);
      const isFree = isFreeSoftcopyPrice(b.price, b.isSoftcopy);
      const linePrice = isFree ? 0 : b.price * item.quantity;
      if (existing) {
        existing.items.push(item);
        existing.total += linePrice;
        existing.allFree = existing.allFree && isFree;
      } else {
        map.set(sid, {
          id: sid,
          name: String(b.seller_name || b.sellerName || "Seller"),
          items: [item],
          total: linePrice,
          allFree: isFree,
        });
      }
    }
    return Array.from(map.values());
  }, [availableItems]);
  const isMultiSeller = sellerGroups.length > 1;
  const hasAvailableItems = availableItems.length > 0;

  const selectedAvailable = useMemo(
    () => availableItems.filter((i) => !deselectedIds.has(i.bookId)),
    [availableItems, deselectedIds],
  );
  const allSelected = availableItems.length > 0 && selectedAvailable.length === availableItems.length;

  const totalSavings = useMemo(
    () =>
      availableItems.reduce((sum, { book, quantity }) => {
        const original = Number(book.originalPrice) || 0;
        const price = Number(book.price) || 0;
        return sum + (original > price ? (original - price) * quantity : 0);
      }, 0),
    [availableItems],
  );

  const toggleSelect = useCallback((bookId: string) => {
    setDeselectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(bookId)) next.delete(bookId); else next.add(bookId);
      return next;
    });
  }, []);

  const toggleSelectAll = useCallback(() => {
    setDeselectedIds((prev) => {
      const anyDeselected = availableItems.some((i) => prev.has(i.bookId));
      return anyDeselected ? new Set<string>() : new Set(availableItems.map((i) => i.bookId));
    });
  }, [availableItems]);

  async function handleRemove(bookId: string) {
    if (Platform.OS !== "web") await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      await removeFromCart(bookId);
      setDeselectedIds((prev) => {
        if (!prev.has(bookId)) return prev;
        const next = new Set(prev);
        next.delete(bookId);
        return next;
      });
      showToast("Item removed from cart", "info", 2000);
    } catch (error) {
      console.error("Failed to remove item from cart", error);
      showToast("Couldn't remove item. Please try again.", "error", 2500);
    }
  }

  async function handleChangeQty(bookId: string, nextQty: number) {
    if (busyQtyIds.has(bookId) || nextQty < 1 || nextQty > MAX_QTY) return;
    setBusyQtyIds((prev) => new Set(prev).add(bookId));
    try {
      await updateCartQuantity(bookId, nextQty);
    } catch (error) {
      console.error("Failed to update quantity", error);
      showToast("Couldn't update quantity. Please try again.", "error", 2500);
    } finally {
      setBusyQtyIds((prev) => {
        const next = new Set(prev);
        next.delete(bookId);
        return next;
      });
    }
  }

  async function handleRemoveUnavailable() {
    const ids = unavailableItems.map((i) => i.bookId).filter(Boolean);
    if (ids.length === 0) return;
    if (Platform.OS !== "web") await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const results = await Promise.allSettled(ids.map((id) => removeFromCart(id)));
    const failed = results.filter((r) => r.status === "rejected").length;
    if (failed > 0) showToast(`${ids.length - failed} removed, ${failed} failed`, "error", 2500);
    else showToast("Unavailable items removed", "info", 2000);
  }

  function handleClearCart() {
    if (rawItems.length === 0) return;
    showAlert({
      title: "Clear cart",
      message: "Remove all items from your cart? This cannot be undone.",
      type: "warning",
      confirmText: "Clear cart",
      cancelText: "Cancel",
      onConfirm: async () => {
        try {
          await clearCart();
          setDeselectedIds(new Set());
          showToast("Cart cleared", "info", 2000);
        } catch (error) {
          console.error("Failed to clear cart", error);
          showToast("Couldn't clear cart. Please try again.", "error", 2500);
        }
      },
    });
  }

  function handleRemoveSelected() {
    const ids = selectedAvailable.map((i) => i.bookId);
    if (ids.length === 0) return;
    showAlert({
      title: "Remove selected",
      message: `Remove ${ids.length} ${ids.length === 1 ? "item" : "items"} from your cart?`,
      type: "warning",
      confirmText: "Remove",
      cancelText: "Cancel",
      onConfirm: async () => {
        if (Platform.OS !== "web") await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        const results = await Promise.allSettled(ids.map((id) => removeFromCart(id)));
        const failed = results.filter((r) => r.status === "rejected").length;
        setDeselectedIds(new Set());
        if (failed > 0) showToast(`${ids.length - failed} removed, ${failed} failed`, "error", 2500);
        else showToast("Selected items removed", "info", 2000);
      },
    });
  }

  function goCheckout() {
    router.push("/checkout");
  }

  function handleCheckout() {
    if (!hasAvailableItems) {
      showAlert({
        title: "No available items",
        message: "Remove sold out or unavailable items before proceeding to checkout.",
        type: "warning",
        confirmText: "OK",
      });
      return;
    }
    // Login check disabled — allow guest checkout.
    if (isMultiSeller) {
      showAlert({
        title: "Multiple Sellers",
        message: "Your cart has items from different sellers. Use “Checkout this seller” below to order from one seller at a time.",
        type: "warning",
        confirmText: "OK",
      });
      return;
    }
    goCheckout();
  }

  function handleCheckoutSeller(group: { id: string; name: string; items: ResolvedCartItem[] }) {
    if (!isMultiSeller) {
      goCheckout();
      return;
    }
    // Per-seller checkout: hand the target seller to the checkout screen, which calls
    // mk_place_order_for_seller. That RPC clears only this seller's cart rows, so the other
    // sellers' items stay in the cart — no destructive remove-others step. Requires a real
    // seller uuid; if the id is hidden/unknown we fall back to the whole-cart checkout.
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(group.id);
    if (!isUuid) {
      goCheckout();
      return;
    }
    router.push({ pathname: "/checkout", params: { seller: group.id, sellerName: group.name } });
  }

  if (cart.length > 0 && availableItems.length === 0 && unavailableItems.length === 0 && booksLoading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <ShimmerCartScreen topInset={topInset} colors={colors} />
      </View>
    );
  }

  if (rawItems.length === 0) {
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
        style={StyleSheet.absoluteFill}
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
        <View style={styles.headerRight}>
          <View style={[styles.totalChip, { backgroundColor: colors.primary + "18" }]}>
            <Text style={[styles.totalChipText, { color: colors.primary }]}>{displayCartTotal}</Text>
          </View>
          <Pressable onPress={handleClearCart} hitSlop={8} style={styles.clearBtn} testID="clear-cart">
            <Ionicons name="trash-outline" size={20} color={colors.textSecondary} />
          </Pressable>
        </View>
      </Animated.View>

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: isCompact ? 12 : 16, paddingBottom: 120 + tabBarHeight + bottomInset, paddingTop: 14, ...centeredContent(r.width) }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void handleRefresh()}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        {availableItems.length > 0 && (
          <View style={styles.toolbar}>
            <Pressable onPress={toggleSelectAll} style={styles.selectAll} hitSlop={6}>
              <View style={[styles.checkbox, allSelected ? { backgroundColor: colors.primary, borderColor: colors.primary } : { borderColor: colors.border }]}>
                {allSelected && <Ionicons name="checkmark" size={14} color="#fff" />}
              </View>
              <Text style={[styles.selectAllText, { color: colors.textSecondary }]}>
                {allSelected ? "Deselect all" : "Select all"}
              </Text>
            </Pressable>
            <Pressable
              onPress={handleRemoveSelected}
              disabled={selectedAvailable.length === 0}
              style={({ pressed }) => [
                styles.removeSelectedBtn,
                { borderColor: colors.border, opacity: selectedAvailable.length === 0 ? 0.4 : pressed ? 0.85 : 1 },
              ]}
            >
              <Ionicons name="trash-outline" size={15} color={selectedAvailable.length === 0 ? colors.textTertiary : "#EF4444"} />
              <Text style={[styles.removeSelectedText, { color: selectedAvailable.length === 0 ? colors.textTertiary : "#EF4444" }]}>
                Remove{selectedAvailable.length > 0 ? ` (${selectedAvailable.length})` : ""}
              </Text>
            </Pressable>
          </View>
        )}

        {sellerGroups.map((group) => (
          <View key={`group-${group.id}`} style={{ marginBottom: 6 }}>
            {isMultiSeller && (
              <View style={styles.sellerHeader}>
                <Ionicons name="storefront-outline" size={16} color={colors.primary} />
                <Text style={[styles.sellerHeaderName, { color: colors.textPrimary }]} numberOfLines={1}>{group.name}</Text>
                <Text style={[styles.sellerHeaderCount, { color: colors.textSecondary }]}>
                  {group.items.length} {group.items.length === 1 ? "item" : "items"}
                </Text>
              </View>
            )}
            {group.items.map((item, idx) => {
              const targetBookId = item.bookId || item.book?.id || "";
              return (
                <AnimatedCartItem
                  key={`cart-${targetBookId}-${idx}`}
                  item={item}
                  index={idx}
                  colors={colors}
                  selected={!deselectedIds.has(item.bookId)}
                  onSelect={() => toggleSelect(item.bookId)}
                  onPress={() => targetBookId && router.push({ pathname: "/book/[id]", params: { id: targetBookId } })}
                  onRemove={() => targetBookId && handleRemove(targetBookId)}
                  onIncrease={() => targetBookId && handleChangeQty(targetBookId, item.quantity + 1)}
                  onDecrease={() => targetBookId && handleChangeQty(targetBookId, item.quantity - 1)}
                  qtyBusy={busyQtyIds.has(targetBookId)}
                />
              );
            })}
            {isMultiSeller && (
              <Pressable
                style={({ pressed }) => [styles.sellerCheckoutBtn, { backgroundColor: colors.primary, opacity: pressed ? 0.9 : 1 }]}
                onPress={() => handleCheckoutSeller(group)}
              >
                <Text style={styles.sellerCheckoutText}>
                  Checkout this seller · {group.allFree ? "Free" : `Rs. ${group.total}`}
                </Text>
                <Ionicons name="chevron-forward" size={18} color="#fff" />
              </Pressable>
            )}
          </View>
        ))}

        {unavailableItems.length > 0 && (
          <View style={{ marginTop: 6 }}>
            <View style={styles.unavailableHeaderRow}>
              <Text style={[styles.unavailableTitle, { color: colors.textSecondary }]}>Unavailable ({unavailableItems.length})</Text>
              <Pressable onPress={() => void handleRemoveUnavailable()} hitSlop={8} testID="remove-unavailable">
                <Text style={styles.removeUnavailableText}>Remove all</Text>
              </Pressable>
            </View>
            {unavailableItems.map((item, idx) => {
              const targetBookId = item.bookId || item.book?.id || "";
              return (
                <AnimatedCartItem
                  key={`unav-${targetBookId}-${idx}`}
                  item={item}
                  index={idx}
                  colors={colors}
                  unavailable
                  selected={false}
                  onSelect={() => {}}
                  onPress={() => {}}
                  onRemove={() => targetBookId && handleRemove(targetBookId)}
                  onIncrease={() => {}}
                  onDecrease={() => {}}
                />
              );
            })}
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
          {availableItems.map(({ book, bookId, quantity }, idx) => (
            <View key={`summary-${bookId || book?.id || "item"}-${idx}`} style={styles.summaryRow}>
              <Text style={[styles.summaryBookName, { color: colors.textSecondary }]} numberOfLines={1}>{book.title}</Text>
              <Text style={[styles.summaryBookPrice, { color: colors.textPrimary }]}>
                {isFreeSoftcopyPrice(book.price, book.isSoftcopy) ? "Free" : `Rs. ${book.price * quantity}`}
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
          style={({ pressed }) => [
            styles.checkoutBtn,
            { backgroundColor: isMultiSeller || !hasAvailableItems ? "#9CA3AF" : colors.primary, opacity: pressed ? 0.9 : 1 },
          ]}
          onPress={handleCheckout}
          disabled={isMultiSeller || !hasAvailableItems}
        >
          <Text style={styles.checkoutBtnText}>
            {!hasAvailableItems
              ? "No available items"
              : isMultiSeller
                ? "Checkout one seller at a time"
                : "Proceed to checkout"}
          </Text>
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
  headerRight: { flexDirection: "row", alignItems: "center", gap: 10 },
  totalChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 14 },
  totalChipText: { fontSize: 16, fontFamily: "Poppins_700Bold" },
  clearBtn: { padding: 6 },
  toolbar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  selectAll: { flexDirection: "row", alignItems: "center", gap: 8 },
  selectAllText: { fontSize: 13, fontFamily: "Poppins_500Medium" },
  removeSelectedBtn: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 12, borderWidth: 1 },
  removeSelectedText: { fontSize: 13, fontFamily: "Poppins_600SemiBold" },
  checkbox: { width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  cartItem: {
    flexDirection: "row", alignItems: "center", borderRadius: 22, paddingVertical: 14, paddingLeft: 12, paddingRight: 14, shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.14, shadowRadius: 10, elevation: 5,
    borderWidth: 1, borderColor: "rgba(255,255,255,0.28)",
  },
  selectWrap: { paddingRight: 8 },
  itemBody: { flex: 1, flexDirection: "row", alignItems: "flex-start", minWidth: 0 },
  itemImageWrap: { width: 68, height: 90, borderRadius: 12, alignItems: "center", justifyContent: "center", marginRight: 14, overflow: "hidden" },
  itemImage: { width: "100%", height: "100%" },
  itemInfo: { flex: 1, gap: 4, minWidth: 0 },
  itemTitle: { fontSize: 14, fontFamily: "Poppins_600SemiBold", lineHeight: 20 },
  itemAuthor: { fontSize: 12, fontFamily: "Poppins_400Regular" },
  softBadge: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", backgroundColor: "#F3E8FF", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  softBadgeText: { fontSize: 10, fontFamily: "Poppins_600SemiBold", color: "#7C3AED" },
  unavailableBadge: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", backgroundColor: "#FEE2E2", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  unavailableBadgeText: { fontSize: 10, fontFamily: "Poppins_600SemiBold", color: "#DC2626" },
  conditionBadge: { alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  conditionText: { fontSize: 11, fontFamily: "Poppins_600SemiBold" },
  priceRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 2 },
  itemPrice: { fontSize: 16, fontFamily: "Poppins_700Bold" },
  strikePrice: { fontSize: 11, color: "#9CA3AF", textDecorationLine: "line-through" },
  itemActions: { alignItems: "center", gap: 8, marginLeft: 6 },
  stepper: { flexDirection: "row", alignItems: "center", borderRadius: 12, borderWidth: 1, paddingHorizontal: 2 },
  stepBtn: { paddingHorizontal: 8, paddingVertical: 4 },
  stepValue: { fontSize: 14, fontFamily: "Poppins_600SemiBold", minWidth: 20, textAlign: "center" },
  removeBtn: { padding: 6 },
  sellerHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8, marginTop: 4 },
  sellerHeaderName: { flex: 1, fontSize: 14, fontFamily: "Poppins_600SemiBold", minWidth: 0 },
  sellerHeaderCount: { fontSize: 12, fontFamily: "Poppins_400Regular" },
  sellerCheckoutBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 14, paddingVertical: 12, marginBottom: 12 },
  sellerCheckoutText: { fontSize: 13, fontFamily: "Poppins_700Bold", color: "#fff" },
  unavailableHeaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8, marginTop: 4 },
  unavailableTitle: { fontSize: 13, fontFamily: "Poppins_600SemiBold" },
  removeUnavailableText: { fontSize: 12, fontFamily: "Poppins_600SemiBold", color: "#EF4444" },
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
