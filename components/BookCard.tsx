import React from "react";
import { View, Text, StyleSheet, Pressable } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import type { Book } from "@/context/AppContext";
import type { ThemeColors } from "@/constants/colors";
import { formatBookPriceLabel, isFreeSoftcopyPrice } from "@/lib/book-price";
import { getOptimizedImageUrl } from "@/lib/media";

interface BookCardProps {
  book: Book;
  horizontal?: boolean;
  fullWidth?: boolean;
  colors: ThemeColors;
}

const CONDITION_COLOR: Record<string, string> = {
  "Like New": "#2E7D32",
  "Good": "#1565C0",
  "Fair": "#E65100",
  "Used": "#6B6B6B",
};

function areBookCardPropsEqual(prev: BookCardProps, next: BookCardProps) {
  return (
    prev.horizontal === next.horizontal &&
    prev.fullWidth === next.fullWidth &&
    prev.colors === next.colors &&
    prev.book.id === next.book.id &&
    prev.book.title === next.book.title &&
    prev.book.sellerName === next.book.sellerName &&
    prev.book.sellerLocation === next.book.sellerLocation &&
    prev.book.price === next.book.price &&
    prev.book.originalPrice === next.book.originalPrice &&
    prev.book.condition === next.book.condition &&
    prev.book.imageUri === next.book.imageUri &&
    prev.book.isSold === next.book.isSold &&
    Boolean(prev.book.isSoftcopy) === Boolean(next.book.isSoftcopy) &&
    (prev.book.distance ?? null) === (next.book.distance ?? null)
  );
}

export const BookCard = React.memo(function BookCard({ book, horizontal, fullWidth, colors }: BookCardProps) {
  const displayPrice = formatBookPriceLabel(book.price, book.isSoftcopy);
  const showOriginalPrice = book.originalPrice > book.price && !isFreeSoftcopyPrice(book.price, book.isSoftcopy);
  const validDistance =
    typeof book.distance === "number" &&
      Number.isFinite(book.distance) &&
      book.distance >= 0 &&
      book.distance <= 200
      ? book.distance
      : undefined;

  // Listing thumbnails are small; ask Cloudinary for a downscaled/auto-format variant to cut bytes.
  // Non-Cloudinary sources (local file/data/blob, already-resolved others) pass through unchanged.
  const coverUri = getOptimizedImageUrl(book.imageUri || "", {
    width: horizontal ? 220 : 320,
    quality: 75,
    resize: "cover",
  });

  const handlePress = () => {
    router.push({ pathname: "/book/[id]", params: { id: book.id } });
  };

  const discount =
    book.originalPrice > 0
      ? Math.max(
        0,
        Math.round(((book.originalPrice - book.price) / book.originalPrice) * 100),
      )
      : 0;

  if (horizontal) {
    return (
      <Pressable
        style={({ pressed }) => [styles.horizontal, { opacity: pressed ? 0.85 : 1, backgroundColor: colors.card, shadowColor: colors.cardShadow }]}
        onPress={handlePress}
      >
        <View style={styles.imagePlaceholder}>
          {book.imageUri ? (
            <Image
              source={{ uri: coverUri }}
              style={styles.image}
              contentFit="cover"
              cachePolicy="memory-disk"
              recyclingKey={book.id}
              transition={120}
            />
          ) : (
            <View style={[styles.imageFallback, { backgroundColor: colors.gradientLight }]}>
              <Ionicons name="book" size={28} color={colors.primary} />
            </View>
          )}
          {book.isSoftcopy && (
            <View style={[styles.softcopyBadge, { backgroundColor: colors.accent }]}>
              <Ionicons name="cloud-download-outline" size={12} color="#fff" />
            </View>
          )}
          {!book.isSoftcopy && (
            <View style={[styles.conditionBadge, { backgroundColor: CONDITION_COLOR[book.condition] }]}>
              <Text style={styles.conditionText}>{book.condition}</Text>
            </View>
          )}
          {book.isSold && (
            <View style={styles.soldOverlay}>
              <View style={styles.soldBanner}>
                <Ionicons name="checkmark-circle" size={14} color="#fff" />
                <Text style={styles.soldText}>SOLD</Text>
              </View>
            </View>
          )}
        </View>
        <View style={styles.hInfo}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" }}>
            <Text style={[styles.hTitle, { color: colors.textPrimary, flex: 1, marginRight: 8 }]} numberOfLines={2}>{book.title}</Text>
            {discount > 0 && <Text style={[styles.discountText, { color: colors.error }]}>{discount}% OFF</Text>}
          </View>
          <Text style={[styles.hAuthor, { color: colors.textSecondary }]} numberOfLines={1}>{book.sellerName}</Text>
          <View style={styles.hPriceRow}>
            <Text style={[styles.hPrice, { color: colors.primary }]}>{displayPrice}</Text>
            {showOriginalPrice && (
              <Text style={[styles.hOriginal, { color: colors.textTertiary }]}>Rs. {book.originalPrice}</Text>
            )}
          </View>
          <View style={styles.hMeta}>
            <Ionicons name="location-outline" size={11} color={colors.textTertiary} />
            <Text style={[styles.hLocation, { color: colors.textSecondary }]} numberOfLines={1}>{book.sellerLocation}</Text>
          </View>
          {validDistance !== undefined && (
            <View style={[styles.distWrap, { backgroundColor: colors.gradientLight }]}>
              <Ionicons name="map-outline" size={10} color={colors.primary} />
              <Text style={[styles.distText, { color: colors.primary }]}>{validDistance.toFixed(1)} km</Text>
            </View>
          )}
        </View>
      </Pressable>
    );
  }

  return (
    <Pressable
      style={({ pressed }) => [
        styles.card,
        fullWidth ? { width: "100%" } : { width: 156 },
        {
          opacity: pressed ? 0.9 : 1,
          transform: [{ scale: pressed ? 0.985 : 1 }],
          backgroundColor: colors.card,
          shadowColor: colors.cardShadow,
          borderColor: colors.border,
        },
      ]}
      onPress={handlePress}
    >
      <View style={styles.cardImageWrap}>
        {book.imageUri ? (
          <Image
            source={{ uri: coverUri }}
            style={styles.cardImage}
            contentFit="cover"
            cachePolicy="memory-disk"
            recyclingKey={book.id}
            transition={120}
          />
        ) : (
          <View style={[styles.cardImageFallback, { backgroundColor: colors.gradientLight }]}>
            <Ionicons name="book" size={36} color={colors.primary} />
          </View>
        )}
        {book.isSoftcopy && (
          <View style={[styles.softcopyBadge, { backgroundColor: colors.accent, paddingHorizontal: 6 }]}>
            <Ionicons name="cloud-download" size={12} color="#fff" />
          </View>
        )}
        {!book.isSoftcopy && (
          <View style={[styles.conditionBadge, { backgroundColor: CONDITION_COLOR[book.condition] }]}>
            <Text style={styles.conditionText}>{book.condition}</Text>
          </View>
        )}
        {discount > 0 && (
          <View style={[styles.cardDiscount, { backgroundColor: colors.error }]}>
            <Text style={styles.discountTextWhite}>{discount}%</Text>
          </View>
        )}
        {book.isSold && (
          <View style={styles.soldOverlay}>
            <View style={styles.soldBanner}>
              <Ionicons name="checkmark-circle" size={18} color="#fff" />
              <Text style={styles.soldText}>SOLD</Text>
            </View>
          </View>
        )}
      </View>
      <View style={styles.cardInfo}>
        <Text style={[styles.cardTitle, { color: colors.textPrimary }]} numberOfLines={2}>{book.title}</Text>
        <Text style={[styles.cardAuthor, { color: colors.textSecondary }]} numberOfLines={1}>{book.sellerName}</Text>
        <View style={styles.cardPriceRow}>
          <Text style={[styles.cardPrice, { color: colors.primary }]}>{displayPrice}</Text>
        </View>
        <View style={styles.cardMeta}>
          <Ionicons name="location-outline" size={11} color={colors.textTertiary} />
          <Text style={[styles.cardLocation, { color: colors.textSecondary }]} numberOfLines={1}>{book.sellerLocation}</Text>
        </View>
      </View>
    </Pressable>
  );
}, areBookCardPropsEqual);

const styles = StyleSheet.create({
  card: { borderRadius: 16, overflow: "hidden", borderWidth: 1, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 1, shadowRadius: 10, elevation: 4, marginBottom: 8 },
  cardImageWrap: { width: "100%", height: 160, position: "relative" },
  cardImage: { width: "100%", height: "100%" },
  cardImageFallback: { width: "100%", height: "100%", alignItems: "center", justifyContent: "center" },
  cardInfo: { padding: 12, gap: 2 },
  cardTitle: { fontSize: 13, fontFamily: "Poppins_600SemiBold", lineHeight: 18 },
  cardAuthor: { fontSize: 11, fontFamily: "Poppins_400Regular" },
  cardPriceRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 4 },
  cardPrice: { fontSize: 15, fontFamily: "Poppins_700Bold" },
  cardMeta: { flexDirection: "row", alignItems: "center", gap: 2, marginTop: 2 },
  cardLocation: { fontSize: 10, fontFamily: "Poppins_400Regular", flex: 1 },
  conditionBadge: { position: "absolute", top: 10, left: 10, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  conditionText: { fontSize: 9, fontFamily: "Poppins_700Bold", color: "#fff" },
  softcopyBadge: { position: "absolute", top: 10, right: 10, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  cardDiscount: { position: "absolute", bottom: 10, right: 10, width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  discountTextWhite: { fontSize: 9, fontFamily: "Poppins_700Bold", color: "#fff" },
  soldOverlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" },
  soldBanner: { backgroundColor: "#C62828", paddingHorizontal: 14, paddingVertical: 6, borderRadius: 8, flexDirection: "row", alignItems: "center", gap: 6, transform: [{ rotate: "-15deg" }] },
  soldText: { fontSize: 16, fontFamily: "Poppins_800ExtraBold", color: "#fff", letterSpacing: 2 },
  discountText: { fontSize: 10, fontFamily: "Poppins_700Bold" },
  horizontal: { flexDirection: "row", borderRadius: 16, overflow: "hidden", shadowOffset: { width: 0, height: 3 }, shadowOpacity: 1, shadowRadius: 8, elevation: 4, marginBottom: 14, padding: 10 },
  imagePlaceholder: { width: 100, height: 130, borderRadius: 12, overflow: "hidden", position: "relative" },
  image: { width: "100%", height: "100%" },
  imageFallback: { width: "100%", height: "100%", alignItems: "center", justifyContent: "center" },
  hInfo: { flex: 1, paddingLeft: 14, gap: 2, justifyContent: "center" },
  hTitle: { fontSize: 15, fontFamily: "Poppins_600SemiBold", lineHeight: 22 },
  hAuthor: { fontSize: 12, fontFamily: "Poppins_400Regular" },
  hPriceRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 },
  hPrice: { fontSize: 17, fontFamily: "Poppins_700Bold" },
  hOriginal: { fontSize: 12, fontFamily: "Poppins_400Regular", textDecorationLine: "line-through" },
  hMeta: { flexDirection: "row", alignItems: "center", gap: 3, marginTop: 2 },
  hLocation: { fontSize: 11, fontFamily: "Poppins_400Regular", flex: 1 },
  distWrap: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, marginTop: 6 },
  distText: { fontSize: 10, fontFamily: "Poppins_700Bold" },
});
