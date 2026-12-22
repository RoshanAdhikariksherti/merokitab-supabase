import React, { useDeferredValue, useCallback, useMemo, useState } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, Platform, TextInput } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router, useFocusEffect } from "expo-router";
import { safeBack } from "@/lib/navigation";
import { useResponsive, centeredContent } from "@/lib/responsive";
import { useBooksState, useSessionState } from "@/context/AppContext";
import { Shimmer } from "@/components/Shimmer";
import type { BookCategory } from "@/context/AppContext";

const CATEGORY_CARDS: {
  label: BookCategory;
  icon: keyof typeof Ionicons.glyphMap;
  description: string;
}[] = [
  { label: "Fiction", icon: "book-outline", description: "Stories, novels, and classics" },
  { label: "Science", icon: "flask-outline", description: "Science and research books" },
  { label: "Education", icon: "school-outline", description: "Academic and entrance books" },
  { label: "Technology", icon: "laptop-outline", description: "Programming and IT books" },
  { label: "Literature", icon: "reader-outline", description: "Poetry and literary works" },
  { label: "Children", icon: "happy-outline", description: "Books for kids and teens" },
  { label: "History", icon: "time-outline", description: "History and biographies" },
  { label: "Self-Help", icon: "sparkles-outline", description: "Growth and motivation books" },
  { label: "Biography", icon: "person-outline", description: "Life stories and memoirs" },
  { label: "Comics", icon: "albums-outline", description: "Comics, manga, and graphic novels" },
  { label: "Religion", icon: "moon-outline", description: "Spiritual and religious books" },
  { label: "Philosophy", icon: "bulb-outline", description: "Thinking, ethics, and ideas" },
  { label: "Psychology", icon: "analytics-outline", description: "Mind and behaviour books" },
  { label: "Business", icon: "briefcase-outline", description: "Management and entrepreneurship" },
  { label: "Finance", icon: "wallet-outline", description: "Money, investing, and accounting" },
  { label: "Health", icon: "medkit-outline", description: "Medical, fitness, and wellness" },
  { label: "Travel", icon: "airplane-outline", description: "Guides and travel writing" },
  { label: "Art", icon: "color-palette-outline", description: "Art, design, and photography" },
  { label: "Language", icon: "globe-outline", description: "Language learning and grammar" },
  { label: "Cooking", icon: "restaurant-outline", description: "Recipes and cookbooks" },
  { label: "Sports", icon: "barbell-outline", description: "Sports and games books" },
  { label: "Music", icon: "musical-notes-outline", description: "Music theory and artists" },
  { label: "Law", icon: "scale-outline", description: "Law, constitution, and exams" },
  { label: "Softcopy", icon: "cloud-download-outline", description: "PDF and digital books" },
];

export default function CategoriesScreen() {
  const insets = useSafeAreaInsets();
  const { books, booksLoading, setCatalogActive } = useBooksState();
  const { colors } = useSessionState();
  const r = useResponsive();

  // Categories shows marketplace listings (filtered from the shared catalog), so it participates
  // in the focus-gated catalog poll; when blurred the poll stops and only realtime drives updates.
  useFocusEffect(
    useCallback(() => {
      setCatalogActive?.(true);
      return () => setCatalogActive?.(false);
    }, [setCatalogActive])
  );
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const topInset = Platform.OS === "web" ? 67 : insets.top;

  const availableBooks = useMemo(() => books.filter((book) => !book.isSold), [books]);
  const countsByCategory = useMemo(() => {
    const counts = new Map<BookCategory, number>();
    for (const card of CATEGORY_CARDS) counts.set(card.label, 0);

    for (const book of availableBooks) {
      const categories = Array.isArray(book.categories) ? book.categories : [];
      for (const card of CATEGORY_CARDS) {
        const isMatch = card.label === "Softcopy"
          ? book.isSoftcopy || book.category === "Softcopy" || categories.includes("Softcopy")
          : book.category === card.label || categories.includes(card.label);
        if (isMatch) {
          counts.set(card.label, (counts.get(card.label) || 0) + 1);
        }
      }
    }
    return counts;
  }, [availableBooks]);

  const filteredCards = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    if (!q) return CATEGORY_CARDS;
    return CATEGORY_CARDS.filter((card) =>
      card.label.toLowerCase().includes(q) || card.description.toLowerCase().includes(q),
    );
  }, [deferredSearch]);

  function openCategory(category: BookCategory) {
    if (category === "Softcopy") {
      router.push({ pathname: "/browse", params: { filter: "softcopy" } });
      return;
    }
    router.push({ pathname: "/browse", params: { category } });
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
        <ScrollView contentContainerStyle={[styles.content, { paddingTop: topInset + 12, ...centeredContent(r.width) }]} keyboardShouldPersistTaps="handled">
        <View style={styles.headerRow}>
          <Pressable
            style={[styles.backButton, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => safeBack()}
          >
            <Ionicons name="arrow-back" size={18} color={colors.textPrimary} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>Browse by Category</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              Explore all categories and jump directly to results.
            </Text>
          </View>
        </View>

        <View style={[styles.searchWrap, { backgroundColor: colors.inputBg, borderColor: colors.border }]}>
          <Ionicons name="search-outline" size={16} color={colors.textTertiary} />
          <TextInput
            style={[styles.searchInput, { color: colors.textPrimary }]}
            placeholder="Search category..."
            placeholderTextColor={colors.textTertiary}
            value={search}
            onChangeText={setSearch}
          />
        </View>

        <View style={styles.grid}>
          {booksLoading && availableBooks.length === 0
            ? Array.from({ length: 9 }, (_, index) => (
                <Shimmer key={"category-skeleton-" + index} width="23%" height={98} borderRadius={12} />
              ))
            : filteredCards.map((card) => {
                const count = countsByCategory.get(card.label) || 0;
                return (
                  <Pressable
                    key={card.label}
                    style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
                    onPress={() => openCategory(card.label)}
                  >
                    <View style={[styles.iconWrap, { backgroundColor: colors.tag }]}>
                      <Ionicons name={card.icon} size={18} color={colors.primary} />
                    </View>
                    <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>{card.label}</Text>
                    <View style={[styles.countBadge, { backgroundColor: colors.inputBg }]}>
                      <Text style={[styles.countText, { color: colors.primary }]}>
                        {count}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 16, paddingBottom: 110 },
  headerRow: { flexDirection: "row", alignItems: "flex-start", gap: 12, marginBottom: 20 },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontSize: 24, fontFamily: "Poppins_800ExtraBold" },
  subtitle: { fontSize: 12, fontFamily: "Poppins_400Regular", marginTop: 4 },
  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
    marginBottom: 14,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14, fontFamily: "Poppins_500Medium", height: "100%" },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 12 },
  card: {
    width: "23%",
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 6,
    minHeight: 98,
    alignItems: "center",
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 7,
  },
  cardTitle: { fontSize: 11, fontFamily: "Poppins_700Bold", marginBottom: 4, textAlign: "center" },
  countBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  countText: { fontSize: 9, fontFamily: "Poppins_700Bold" },
});
