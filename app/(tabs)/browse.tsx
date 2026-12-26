import React, { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import {
  View, Text, StyleSheet, ScrollView, TextInput, Pressable, FlatList, Platform, RefreshControl, Keyboard,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useFocusEffect } from "expo-router";
import { useBooksState, useSessionState } from "@/context/AppContext";
import { BookCard } from "@/components/BookCard";
import { QuickChat } from "@/components/QuickChat";
import { ShimmerBookGrid } from "@/components/Shimmer";
import { rankBooks } from "@/lib/discovery";
import { useResponsive } from "@/lib/responsive";
import { AdBanner } from "@/components/AdBanner";
import type { BookCategory, BookCondition } from "@/context/AppContext";

const CATEGORIES: BookCategory[] = ["Fiction", "Science", "Education", "Technology", "Literature", "Children", "History", "Self-Help", "Biography", "Comics", "Religion", "Philosophy", "Psychology", "Business", "Finance", "Health", "Travel", "Art", "Language", "Cooking", "Sports", "Music", "Law", "Softcopy"];
const CONDITIONS: BookCondition[] = ["Like New", "Good", "Fair", "Used"];
const SORT_OPTIONS = ["Newest", "Near Me", "Price: Low to High", "Price: High to Low"];
const FILTER_TOKENS = [
  ...CATEGORIES.map((cat) => cat.toLowerCase()),
  ...CONDITIONS.map((cond) => cond.toLowerCase()),
  "near me",
  "near you",
  "nearby",
  "newest",
  "latest",
  "recent",
  "price low",
  "low to high",
  "price high",
  "high to low",
  "sort by",
  "category",
  "condition",
  "softcopy",
  "soft copy",
  "pdf",
  "digital",
  "ebook",
];
const FILTER_TOKEN_PATTERNS = FILTER_TOKENS.map(
  (token) => new RegExp(`\\b${token.replace(/\s+/g, "\\s+")}\\b`, "gi"),
);

export default function BrowseScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ q?: string; category?: string; sort?: string; filter?: string }>();
  const {
    books,
    booksLoading,
    markBrowseSeen,
    setCatalogActive,
    refreshBooks,
    loadMoreBooks,
    booksHasMore,
    booksLoadingMore,
  } = useBooksState();
  const { colors, profile } = useSessionState();
  const r = useResponsive();
  const { width } = r;

  const [search, setSearch] = useState(params.q || "");
  const [selectedCategory, setSelectedCategory] = useState<BookCategory | null>(
    (params.category as BookCategory) || null
  );
  const [selectedCondition, setSelectedCondition] = useState<BookCondition | null>(null);
  const [isSoftcopy, setIsSoftcopy] = useState(params.filter === "softcopy");
  const [sortBy, setSortBy] = useState(params.sort === "near" ? "Near Me" : "Newest");
  const [showFilters, setShowFilters] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const deferredSearch = useDeferredValue(search);

  const handleRefresh = useCallback(async () => {
    if (typeof refreshBooks !== "function" || refreshing) return;
    setRefreshing(true);
    try {
      await refreshBooks();
    } finally {
      setRefreshing(false);
    }
  }, [refreshBooks, refreshing]);

  // A stable identity keeps the filtering memo from re-running on every unrelated re-render.
  const isOwnListingBook = useCallback(
    (book: { sellerPhone: string }) =>
      book.sellerPhone === profile.id ||
      book.sellerPhone === profile.userId ||
      book.sellerPhone === profile.phone,
    [profile.id, profile.userId, profile.phone],
  );

  useEffect(() => {
    // Mark browse badge as seen when user opens browse
    if (markBrowseSeen) markBrowseSeen();
  }, [markBrowseSeen]);

  // Only poll the catalog while this screen is focused; other screens rely on realtime events.
  useFocusEffect(
    useCallback(() => {
      setCatalogActive?.(true);
      return () => setCatalogActive?.(false);
    }, [setCatalogActive])
  );

  useEffect(() => {
    if (params.q) setSearch(params.q);
    if (params.category) setSelectedCategory(params.category as BookCategory);
    if (params.sort === "near") setSortBy("Near Me");
    if (params.filter === "softcopy") setIsSoftcopy(true);
  }, [params.q, params.category, params.sort, params.filter]);

  const numColumns = r.gridColumns;
  const gap = 12;
  const padding = 16;
  const cardWidth = (width - (padding * 2) - (gap * (numColumns - 1))) / numColumns;
  const availableBooks = useMemo(() => books.filter((b) => !b.isSold), [books]);

  const filtered = useMemo(() => {
    let result = availableBooks;
    const qLower = deferredSearch.trim().toLowerCase();

    const inferredCategory =
      CATEGORIES.find((cat) => qLower.includes(cat.toLowerCase())) || null;
    const inferredCondition =
      CONDITIONS.find((cond) => qLower.includes(cond.toLowerCase())) || null;
    const inferredNearMe = /\bnear me\b|\bnear you\b|\bnearby\b/.test(qLower);
    const inferredSort =
      qLower.includes("price low") || qLower.includes("low to high")
        ? "Price: Low to High"
        : qLower.includes("price high") || qLower.includes("high to low")
          ? "Price: High to Low"
          : qLower.includes("newest") || qLower.includes("latest") || qLower.includes("recent")
            ? "Newest"
            : null;

    const queryForText = FILTER_TOKEN_PATTERNS
      .reduce((acc, pattern) => acc.replace(pattern, " "), qLower)
      .replace(/\s+/g, " ")
      .trim();

    const effectiveCategory = selectedCategory || inferredCategory;
    const effectiveCondition = selectedCondition || inferredCondition;
    const effectiveSortBy = inferredNearMe ? "Near Me" : (inferredSort || sortBy);
    const effectiveSoftcopy = isSoftcopy || /\bsoftcopy\b|\bsoft copy\b|\bpdf\b|\bdigital\b|\bebook\b/.test(qLower);
    const forceSoftcopyOnly = effectiveSoftcopy || effectiveCategory === "Softcopy";
    
    if (queryForText) {
      const q = queryForText;
      result = result.filter(b => {
        const categoryText = Array.isArray(b.categories) ? b.categories.join(" ") : b.category;
        const matchesText = b.title.toLowerCase().includes(q) ||
                          b.author.toLowerCase().includes(q) ||
                          categoryText.toLowerCase().includes(q) ||
                          (b.sellerLocation || "").toLowerCase().includes(q);
        
        // Smart keywords
        const isCheapMatch = (q.includes("cheap") || q.includes("sasto")) && b.price < 150;
        const isDigitalMatch = (q.includes("pdf") || q.includes("soft") || q.includes("digital")) && b.isSoftcopy;
        const isConditionMatch = (q.includes("new") && b.condition === "Like New") || 
                                (q.includes("used") && b.condition === "Used");
        
        return matchesText || isCheapMatch || isDigitalMatch || isConditionMatch;
      });
    }

    if (effectiveCategory && effectiveCategory !== "Softcopy") {
      result = result.filter((b) =>
        b.category === effectiveCategory ||
        (Array.isArray(b.categories) && b.categories.includes(effectiveCategory)),
      );
    }
    if (forceSoftcopyOnly) {
      result = result.filter((b) => b.isSoftcopy);
    } else if (effectiveCondition) {
      result = result.filter((b) => b.condition === effectiveCondition);
    }

    if (effectiveSortBy === "Near Me") {
      // Same banding as the Home "Near You" rail: 2 km, then 5 km, then 10 km, then the rest.
      result = rankBooks(
        result
          .filter((b) => !isOwnListingBook(b))
          .filter((b) => Number.isFinite(b.distance as number) && (b.distance as number) <= 20),
        "near",
      );
    } else {
      if (effectiveSortBy === "Newest") result = [...result].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      if (effectiveSortBy === "Price: Low to High") result = [...result].sort((a, b) => a.price - b.price);
      if (effectiveSortBy === "Price: High to Low") result = [...result].sort((a, b) => b.price - a.price);
    }
    
    return result;
  }, [availableBooks, deferredSearch, selectedCategory, selectedCondition, isSoftcopy, sortBy, isOwnListingBook]);

  const activeFilterCount =
    (selectedCondition ? 1 : 0) +
    (isSoftcopy ? 1 : 0) +
    (sortBy !== "Newest" ? 1 : 0);

  const hasAnyFilter = Boolean(search.trim() || selectedCategory || activeFilterCount > 0);

  const clearAllFilters = useCallback(() => {
    setSearch("");
    setSelectedCategory(null);
    setSelectedCondition(null);
    setIsSoftcopy(false);
    setSortBy("Newest");
    setShowFilters(false);
  }, []);

  const renderBookItem = useCallback(
    ({ item }: { item: (typeof filtered)[number] }) => (
      <View style={{ width: cardWidth, marginBottom: gap }}>
        <BookCard book={item} fullWidth colors={colors} />
      </View>
    ),
    [cardWidth, gap, colors],
  );

  const renderEmptyState = useCallback(
    () => (
      <View style={styles.empty}>
        <Ionicons name="book-outline" size={60} color={colors.border} />
        <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
          {hasAnyFilter ? "No matching books in loaded results" : "No books found"}
        </Text>
        <View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
          {hasAnyFilter && (
            <Pressable style={[styles.clearBtn, { borderColor: colors.primary }]} onPress={clearAllFilters}>
              <Text style={{ color: colors.primary, fontFamily: "Poppins_700Bold" }}>Clear filters</Text>
            </Pressable>
          )}
          {booksHasMore && loadMoreBooks && (
            <Pressable
              style={[styles.clearBtn, { borderColor: colors.primary, backgroundColor: colors.primary }]}
              onPress={() => { void loadMoreBooks(); }}
              disabled={booksLoadingMore}
            >
              <Text style={{ color: "#fff", fontFamily: "Poppins_700Bold" }}>
                {booksLoadingMore ? "Loading..." : "Load more"}
              </Text>
            </Pressable>
          )}
        </View>
      </View>
    ),
    [hasAnyFilter, clearAllFilters, colors.border, colors.primary, colors.textSecondary, booksHasMore, loadMoreBooks, booksLoadingMore],
  );

  const keyExtractor = useCallback((item: (typeof filtered)[number]) => item.id, []);

  const handleEndReached = useCallback(() => {
    // The provider owns the in-flight guard, so repeated scroll events collapse into one request.
    if (!loadMoreBooks || !booksHasMore || booksLoadingMore) return;
    void loadMoreBooks();
  }, [loadMoreBooks, booksHasMore, booksLoadingMore]);

  const listFooter = useMemo(() => {
    if (!booksLoadingMore) return null;
    return (
      <View style={styles.listFooter}>
        <ShimmerBookGrid columns={numColumns} rows={1} gap={gap} colors={colors} />
      </View>
    );
  }, [booksLoadingMore, numColumns, gap, colors]);

  const listHeader = useMemo(
    () => (
      <View style={styles.listHeader}>
        <AdBanner size="banner" />
      </View>
    ),
    [],
  );



  const topInset = Platform.OS === "web" ? 67 : insets.top;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: topInset + 10, backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <View style={styles.headerTitleRow}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>Browse</Text>
          <View style={[styles.badge, { backgroundColor: colors.tag }]}>
            <Text style={[styles.badgeText, { color: colors.primary }]}>{filtered.length} {filtered.length === 1 ? "item" : "items"}</Text>
          </View>
        </View>

        <View style={styles.searchContainer}>
          <View style={[styles.searchBar, { backgroundColor: colors.inputBg, borderColor: colors.border }]}>
            <Ionicons name="search" size={18} color={colors.textTertiary} />
            <TextInput
              style={[styles.searchInput, { color: colors.textPrimary }]}
              placeholder="Search books, authors..."
              placeholderTextColor={colors.textTertiary}
              value={search}
              onChangeText={setSearch}
              returnKeyType="search"
              onSubmitEditing={() => Keyboard.dismiss()}
            />
            {search ? (
              <Pressable onPress={() => setSearch("")}>
                <Ionicons name="close-circle" size={18} color={colors.textTertiary} />
              </Pressable>
            ) : null}
          </View>
          <Pressable 
            style={[styles.filterBtn, { backgroundColor: showFilters || activeFilterCount > 0 ? colors.primary : colors.card, borderColor: showFilters || activeFilterCount > 0 ? colors.primary : colors.border }]} 
            onPress={() => setShowFilters(!showFilters)}
          >
            <Ionicons name="options-outline" size={20} color={showFilters || activeFilterCount > 0 ? "#fff" : colors.textPrimary} />
            {activeFilterCount > 0 && (
              <View style={[styles.filterBadge, { backgroundColor: colors.accent || "#F59E0B" }]}>
                <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
              </View>
            )}
          </Pressable>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow} keyboardShouldPersistTaps="handled">
          <Pressable 
            style={[styles.chip, !selectedCategory && { backgroundColor: colors.primary, borderColor: colors.primary }]}
            onPress={() => { setSelectedCategory(null); setShowFilters(false); }}
          >
            <Text style={[styles.chipText, { color: !selectedCategory ? "#fff" : colors.textSecondary }]}>All</Text>
          </Pressable>
          {CATEGORIES.map(cat => (
            <Pressable 
              key={cat} 
              style={[styles.chip, { backgroundColor: colors.card, borderColor: colors.border }, selectedCategory === cat && { backgroundColor: colors.primary, borderColor: colors.primary }]}
              onPress={() => { setSelectedCategory(cat); setShowFilters(false); }}
            >
              <Text style={[styles.chipText, { color: selectedCategory === cat ? "#fff" : colors.textSecondary }]}>{cat}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      {showFilters && (
        <View style={[styles.filtersPanel, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
          <View style={styles.filterGroup}>
            <Text style={[styles.filterTitle, { color: colors.textSecondary }]}>Sort By</Text>
            <View style={styles.filterOptions}>
              {SORT_OPTIONS.map(opt => (
                <Pressable 
                  key={opt} 
                  style={[styles.optChip, { borderColor: colors.border }, sortBy === opt && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                  onPress={() => { setSortBy(opt); setShowFilters(false); }}
                >
                  <Text style={[styles.optText, { color: sortBy === opt ? "#fff" : colors.textSecondary }]}>
                    {opt === "Newest"
                      ? "Newest"
                      : opt === "Near Me"
                        ? "Near You"
                      : opt === "Price: Low to High"
                        ? "Price: Low to High"
                        : opt === "Price: High to Low"
                          ? "Price: High to Low"
                          : opt}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
          
          <View style={[styles.filterGroup, { marginTop: 15 }]}>
            <Text style={[styles.filterTitle, { color: colors.textSecondary }]}>Condition</Text>
            <View style={styles.filterOptions}>
              <Pressable 
                style={[styles.optChip, { borderColor: colors.border }, isSoftcopy && { backgroundColor: colors.accent, borderColor: colors.accent }]}
                onPress={() => { setIsSoftcopy(!isSoftcopy); setShowFilters(false); }}
              >
                <Text style={[styles.optText, { color: isSoftcopy ? "#fff" : colors.textSecondary }]}>Softcopy</Text>
              </Pressable>
              {CONDITIONS.map(cond => (
                <Pressable 
                  key={cond} 
                  style={[styles.optChip, { borderColor: colors.border }, selectedCondition === cond && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                  onPress={() => { setSelectedCondition(selectedCondition === cond ? null : cond); setShowFilters(false); }}
                >
                  <Text style={[styles.optText, { color: selectedCondition === cond ? "#fff" : colors.textSecondary }]}>{cond}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        </View>
      )}

      <FlatList
        data={filtered}
        keyExtractor={keyExtractor}
        numColumns={numColumns}
        key={numColumns}
        contentContainerStyle={[styles.list, { paddingBottom: 110 }]}
        columnWrapperStyle={styles.columnWrapper}
        showsVerticalScrollIndicator={false}
        renderItem={renderBookItem}
        ListEmptyComponent={
          booksLoading ? (
            <ShimmerBookGrid columns={numColumns} rows={4} gap={gap} colors={colors} />
          ) : renderEmptyState
        }
        ListHeaderComponent={listHeader}
        ListFooterComponent={listFooter}
        onEndReached={handleEndReached}
        onEndReachedThreshold={0.4}
        removeClippedSubviews={Platform.OS === "android"}
        initialNumToRender={8}
        maxToRenderPerBatch={6}
        updateCellsBatchingPeriod={40}
        windowSize={5}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { void handleRefresh(); }}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      />

      {/* Floating messages: connected chats first, nearby sellers when there are none. */}
      <QuickChat />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingBottom: 12, borderBottomWidth: 1 },
  headerTitleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, marginBottom: 15 },
  title: { fontSize: 24, fontFamily: "Poppins_800ExtraBold" },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
  badgeText: { fontSize: 11, fontFamily: "Poppins_700Bold" },
  searchContainer: { flexDirection: "row", gap: 10, paddingHorizontal: 16, marginBottom: 15 },
  searchBar: { flex: 1, flexDirection: "row", alignItems: "center", borderRadius: 16, borderWidth: 1.5, paddingHorizontal: 15, height: 50, gap: 10 },
  searchInput: { flex: 1, height: "100%", fontSize: 14, fontFamily: "Poppins_500Medium" },
  filterBtn: { width: 50, height: 50, borderRadius: 16, alignItems: "center", justifyContent: "center", borderWidth: 1.5, position: "relative" },
  filterBadge: { position: "absolute", top: -4, right: -4, minWidth: 18, height: 18, borderRadius: 9, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  filterBadgeText: { color: "#fff", fontSize: 10, fontFamily: "Poppins_700Bold" },
  chipRow: { paddingLeft: 16, paddingRight: 10, gap: 8, paddingBottom: 12 },
  chip: { paddingHorizontal: 18, paddingVertical: 8, borderRadius: 12, borderWidth: 1.5 },
  chipText: { fontSize: 13, fontFamily: "Poppins_700Bold" },
  filtersPanel: { padding: 16, borderBottomWidth: 1 },
  filterGroup: {},
  filterTitle: { fontSize: 12, fontFamily: "Poppins_600SemiBold", marginBottom: 10 },
  filterOptions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  optChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, borderWidth: 1 },
  optText: { fontSize: 12, fontFamily: "Poppins_600SemiBold" },
  list: { padding: 16 },
  listHeader: { marginBottom: 8 },
  listFooter: { paddingVertical: 18, alignItems: "center" },
  columnWrapper: { justifyContent: "flex-start", gap: 12 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", paddingTop: 100, paddingHorizontal: 40 },
  emptyText: { textAlign: "center", fontSize: 15, fontFamily: "Poppins_400Regular", marginTop: 15, marginBottom: 20 },
  clearBtn: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: 12, borderWidth: 1.5 },
});
