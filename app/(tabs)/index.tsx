import React, { useState, useMemo, useEffect, useCallback, useRef } from "react";
import {
  View, Text, StyleSheet, ScrollView, Pressable, TextInput, Platform, RefreshControl,
} from "react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router, useFocusEffect } from "expo-router";
import { getOptimizedImageUrl } from "@/lib/media";
import { formatBookPriceLabel } from "@/lib/book-price";
import { useResponsive, centeredContent } from "@/lib/responsive";
import {
  mapServerBook,
  useBooksState,
  useCartState,
  useNotificationsState,
  useSessionState,
} from "@/context/AppContext";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getRecommendations } from "@/lib/supabase-data";
import {
  EMPTY_INTEREST_PROFILE,
  mergeInterestProfiles,
  pickNearby,
  pickTopSellers,
  profileFromExtras,
  rankBooks,
  recordInterestSignal,
  readInterestProfile,
  type InterestProfile,
} from "@/lib/discovery";
import { BookCard } from "@/components/BookCard";
import { AdBanner } from "@/components/AdBanner";
import { ShimmerHomeSections } from "@/components/Shimmer";
import type { BookCategory } from "@/context/AppContext";

const CATEGORIES: { label: BookCategory; icon: string }[] = [
  { label: "Fiction", icon: "book" },
  { label: "Science", icon: "flask" },
  { label: "Education", icon: "school" },
  { label: "Technology", icon: "laptop" },
  { label: "Literature", icon: "reader" },
  { label: "Children", icon: "happy" },
  { label: "History", icon: "time" },
  { label: "Self-Help", icon: "sparkles" },
  { label: "Biography", icon: "person" },
  { label: "Comics", icon: "albums" },
  { label: "Religion", icon: "moon" },
  { label: "Philosophy", icon: "bulb" },
  { label: "Psychology", icon: "analytics" },
  { label: "Business", icon: "briefcase" },
  { label: "Finance", icon: "wallet" },
  { label: "Health", icon: "medkit" },
  { label: "Travel", icon: "airplane" },
  { label: "Art", icon: "color-palette" },
  { label: "Language", icon: "globe" },
  { label: "Cooking", icon: "restaurant" },
  { label: "Sports", icon: "barbell" },
  { label: "Music", icon: "musical-notes" },
  { label: "Law", icon: "scale" },
  { label: "Softcopy", icon: "cloud-download" },
];

// Only these categories are shown on the Home "Browse by Category" grid.
// The rest remain available via "See All" (the /categories screen).
const HOME_CATEGORY_LABELS: BookCategory[] = [
  "Fiction",
  "Science",
  "Education",
  "Technology",
  "Comics",
  "Finance",
  "Health",
  "Softcopy",
];
const HOME_CATEGORIES = CATEGORIES.filter((cat) => HOME_CATEGORY_LABELS.includes(cat.label));

const RECENT_SEARCHES_KEY = "mk_recent_searches";
const RECENT_SEARCHES_LIMIT = 5;
const NEAR_YOU_GRID_LIMIT = 8;

function saveRecentSearch(existing: string[], query: string): string[] {
  const next = [query, ...existing.filter((q) => q.toLowerCase() !== query.toLowerCase())];
  return next.slice(0, RECENT_SEARCHES_LIMIT);
}

function toGridRows<T>(items: T[], columns: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += columns) {
    rows.push(items.slice(i, i + columns));
  }
  return rows;
}

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const { books, booksLoading, refreshBooks, setCatalogActive } = useBooksState();
  const { profile, colors, isLoggedIn, refreshProfile } = useSessionState();
  const { cartCount } = useCartState();
  const { unreadNotifCount } = useNotificationsState();
  const [searchText, setSearchText] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [showProfilePrompt, setShowProfilePrompt] = useState(false);
  const [apiRecommendedBooks, setApiRecommendedBooks] = useState<Record<string, unknown>[]>([]);
  const [interestProfile, setInterestProfile] = useState<InterestProfile>(EMPTY_INTEREST_PROFILE);
  const [refreshing, setRefreshing] = useState(false);
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const topInset = Platform.OS === "web" ? 67 : insets.top;

  useEffect(() => {
    return () => {
      if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
    };
  }, []);

  // The profile object is recreated by several providers paths (location sync, edits). Keying the
  // bootstrap effect on its primitive fields avoids re-reading storage and re-fetching
  // recommendations every time an equal-but-new object arrives.
  const profileKey = [isLoggedIn ? "in" : "out", profile.id, profile.name, profile.phone, profile.location].join("|");

  // Re-checked on focus so completing the profile in /edit-profile clears the nudge immediately.
  // The previous version parsed stored JSON without a catch, so a corrupt value produced an
  // unhandled rejection and the prompt silently stopped working.
  const refreshProfilePrompt = useCallback(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [extrasRaw, dismissedRaw] = await Promise.all([
          AsyncStorage.getItem("mk_profile_extras"),
          AsyncStorage.getItem("mk_last_profile_prompt_dismissed"),
        ]);
        if (cancelled) return;

        let isExtrasComplete = false;
        if (extrasRaw) {
          try {
            const parsed = JSON.parse(extrasRaw) as {
              interests?: unknown;
              university?: unknown;
              customUniversity?: unknown;
            };
            const hasInterests = Array.isArray(parsed.interests) && parsed.interests.length > 0;
            const hasUniversity = Boolean(parsed.university || parsed.customUniversity);
            isExtrasComplete = hasInterests && hasUniversity;
          } catch {
            isExtrasComplete = false;
          }
        }

        const isCoreComplete = Boolean(profile.phone && profile.location && profile.name);
        const shouldPrompt = Boolean(isLoggedIn) && (!isCoreComplete || !isExtrasComplete) && dismissedRaw !== "true";
        setShowProfilePrompt(shouldPrompt);

        // Ranking signal: the form says what the user studies / likes, behaviour refines it.
        let extras: Record<string, unknown> | null = null;
        if (extrasRaw) {
          try {
            extras = JSON.parse(extrasRaw) as Record<string, unknown>;
          } catch {
            extras = null;
          }
        }
        const learned = await readInterestProfile();
        const merged = await mergeInterestProfiles(profileFromExtras(extras), learned);
        if (!cancelled) setInterestProfile(merged);
      } catch {
        if (!cancelled) setShowProfilePrompt(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isLoggedIn, profile.phone, profile.location, profile.name]);

  useFocusEffect(refreshProfilePrompt);

  // Home shows marketplace listings, so it participates in the focus-gated catalog poll. Other
  // screens (profile, settings, chat, …) never poll listings — they rely on realtime events.
  useFocusEffect(
    useCallback(() => {
      setCatalogActive?.(true);
      return () => setCatalogActive?.(false);
    }, [setCatalogActive])
  );

  const loadRecommendations = useCallback(async () => {
    try {
      const res = await getRecommendations(12);
      if (Array.isArray(res?.books)) {
        setApiRecommendedBooks(res.books as Record<string, unknown>[]);
      }
    } catch {
      // Non-blocking recommendation fetch - fallback to local feed silently
    }
  }, []);

  useEffect(() => {
    AsyncStorage.getItem(RECENT_SEARCHES_KEY).then(d => {
      if (d) {
        try {
          const parsed = JSON.parse(d);
          if (Array.isArray(parsed)) setRecentSearches(parsed.filter((q) => typeof q === "string"));
        } catch {
          // ignore malformed cached searches
        }
      }
    });

    void loadRecommendations();
  }, [profileKey, loadRecommendations]);

  const handleRefresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const tasks: Promise<unknown>[] = [refreshBooks(), loadRecommendations()];
      if (isLoggedIn) tasks.push(Promise.resolve(refreshProfile()).catch(() => {}));
      await Promise.allSettled(tasks);
    } finally {
      setRefreshing(false);
    }
  }, [refreshing, refreshBooks, loadRecommendations, isLoggedIn, refreshProfile]);

  function handleDismissProfilePrompt() {
    setShowProfilePrompt(false);
    // If you want it to hide FOREVER once dismissed (until they log out), uncomment next line:
    // AsyncStorage.setItem("mk_last_profile_prompt_dismissed", "true");
    
    // BUT since you asked to explicitly "show this message until user not fully update their profile",
    // when they dismiss it, we only hide it for this session by just setting state false.
    // Next time they open the app, it will show again if still incomplete.
  }

  function handleGoToProfile() {
    handleDismissProfilePrompt();
    router.push("/edit-profile");
  }

  const availableBooks = useMemo(() => books.filter((book) => !book.isSold), [books]);

  const selfIdSet = useMemo(
    () =>
      new Set(
        [profile.id, profile.userId, profile.phone]
          .map((value) => String(value || "").trim())
          .filter(Boolean),
      ),
    [profile.id, profile.userId, profile.phone],
  );

  const otherSellersBooks = useMemo(
    () => availableBooks.filter((book) => !selfIdSet.has(String(book.sellerPhone || "").trim())),
    [availableBooks, selfIdSet],
  );

  // Latest uploads: newest first, independent of distance.
  const newArrivals = useMemo(
    () => rankBooks(availableBooks, "latest").slice(0, 10),
    [availableBooks],
  );

  // Near You: 2 km first, then 5 km, then the nearest known listing, and when nobody has
  // coordinates simply the newest uploads. usedNearFallback is surfaced in the subtitle.
  const nearby = useMemo(
    () => pickNearby(otherSellersBooks, NEAR_YOU_GRID_LIMIT),
    [otherSellersBooks],
  );
  const nearYouScrollable = nearby.books;
  const usedNearFallback = nearby.usedFallback;

  // Recommended: interest/course match + proximity + freshness, with mapped server picks merged first.
  const recommendedBooks = useMemo(() => {
    const localRanked = rankBooks(otherSellersBooks, "recommended", { profile: interestProfile });
    const serverPicks = (apiRecommendedBooks || [])
      .filter((raw) => raw && typeof raw === "object" && Boolean((raw as Record<string, unknown>).id))
      .map((raw) => mapServerBook(raw as Record<string, unknown>, Boolean(isLoggedIn)))
      .filter((book) => !book.isSold && !selfIdSet.has(String(book.sellerPhone || "").trim()));
    if (serverPicks.length === 0) return localRanked.slice(0, 8);

    const seen = new Set(serverPicks.map((book) => book.id));
    const merged = [...serverPicks];
    for (const book of localRanked) {
      if (merged.length >= 8) break;
      if (!seen.has(book.id)) {
        merged.push(book);
        seen.add(book.id);
      }
    }
    return merged;
  }, [apiRecommendedBooks, interestProfile, isLoggedIn, otherSellersBooks, selfIdSet]);

  // Top sellers: more than one live listing, volume first, proximity as a small bonus.
  const topSellers = useMemo(
    () =>
      pickTopSellers(availableBooks, {
        limit: 6,
        minListings: 2,
        selfIds: Array.from(selfIdSet),
      }),
    [availableBooks, selfIdSet],
  );

  const softcopies = useMemo(
    () => rankBooks(
      availableBooks.filter((book) => book.isSoftcopy),
      "recommended",
      { profile: interestProfile },
    ).slice(0, 6),
    [availableBooks, interestProfile],
  );
  const newArrivalsScrollable = useMemo(() => newArrivals.slice(0, 6), [newArrivals]);

  // Live deals: biggest discounts (original price vs current price) from active listings
  const offerDeals = useMemo(() => {
    return availableBooks
      .filter((b) => b.originalPrice > b.price && b.price >= 0)
      .map((book) => ({
        book,
        discountPct: Math.min(99, Math.round(((book.originalPrice - book.price) / book.originalPrice) * 100)),
      }))
      .sort((a, b) => b.discountPct - a.discountPct)
      .slice(0, 4);
  }, [availableBooks]);

  const handleSearchSubmit = useCallback(() => {
    const query = searchText.trim();
    if (!query) return;
    setSearchText("");
    setSearchFocused(false);
    setRecentSearches((prev) => {
      const next = saveRecentSearch(prev, query);
      AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
    void recordInterestSignal({ keywords: [query], weight: 2 });
    router.push({ pathname: "/browse", params: { q: query } });
  }, [searchText]);

  function handleSearchPress(query: string) {
    setSearchText("");
    setSearchFocused(false);
    setRecentSearches((prev) => {
      const next = saveRecentSearch(prev, query);
      AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
    void recordInterestSignal({ keywords: [query], weight: 2 });
    router.push({ pathname: "/browse", params: { q: query } });
  }

  const nearMeSellers = useMemo(() => {
    const selfIds = new Set(
      [profile.id, profile.userId, profile.phone]
        .map((v) => String(v || "").trim())
        .filter(Boolean),
    );

    const map: Record<string, { name: string; location: string; count: number; phone: string; sellerKey: string; avatar?: string; minDistance: number }> = {};
    availableBooks.forEach((b, idx) => {
      const sellerPhone = String(b.sellerPhone || "").trim();
      if (selfIds.has(sellerPhone)) return;

      const sellerName = String(b.sellerName || "Seller").trim();
      const mapKey = sellerPhone || sellerName.toLowerCase() + "-" + idx;
      const distance = Number(b.distance);
      const normalizedDistance = Number.isFinite(distance) && distance >= 0 ? distance : 999;

      if (!map[mapKey]) {
        map[mapKey] = {
          name: sellerName || "Seller",
          location: String(b.sellerLocation || "").trim(),
          count: 0,
          phone: sellerPhone,
          sellerKey: mapKey,
          avatar: String(b.sellerAvatar || "").trim() || undefined,
          minDistance: normalizedDistance,
        };
      }

      map[mapKey].count++;
      if (normalizedDistance < map[mapKey].minDistance) map[mapKey].minDistance = normalizedDistance;
      if (!map[mapKey].avatar && b.sellerAvatar) {
        map[mapKey].avatar = String(b.sellerAvatar);
      }
    });

    return Object.values(map)
      .sort((a, b) => {
        if (a.minDistance !== b.minDistance) return a.minDistance - b.minDistance;
        return b.count - a.count;
      })
      .slice(0, 6);
  }, [availableBooks, profile.id, profile.userId, profile.phone]);

  const r = useResponsive();

  return (
    <View testID="home-screen" style={[styles.container, { backgroundColor: colors.background }]}> 
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 100, ...centeredContent(r.width) }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void handleRefresh()}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        {/* Header (Top Nav + User Info) */}
        <View style={[styles.header, { backgroundColor: colors.primary, paddingTop: topInset + 10 }]}>
          <View style={styles.headerTop}>
            <View>
              <Text style={styles.greeting}>Namaste,</Text>
              <Text style={styles.userName}>{profile.name || "Reader"} 👋</Text>
            </View>
            <View style={styles.headerIcons}>
              <Pressable style={styles.roundBtn} onPress={() => router.push("/notifications")}>
                <Ionicons name="notifications-outline" size={20} color="#fff" />
                {unreadNotifCount > 0 && (
                  <View style={[styles.badge, { backgroundColor: colors.error }]}>
                    <Text style={styles.badgeNum}>{unreadNotifCount > 9 ? "9+" : unreadNotifCount}</Text>
                  </View>
                )}
              </Pressable>
              <Pressable style={styles.roundBtn} onPress={() => router.push("/cart")}>
                <Ionicons name="cart-outline" size={20} color="#fff" />
                {cartCount > 0 && (
                  <View style={[styles.badge, { backgroundColor: colors.error }]}>
                    <Text style={styles.badgeNum}>{cartCount > 9 ? "9+" : cartCount}</Text>
                  </View>
                )}
              </Pressable>
            </View>
          </View>

          {/* Search Bar - Modern Glass style */}
          <View style={styles.searchContainer}>
            <View style={[styles.searchBar, { backgroundColor: "rgba(255,255,255,0.95)" }]}>
              <Ionicons name="search" size={20} color={colors.textTertiary} />
              <TextInput
                style={[styles.searchInput, { color: colors.textPrimary }]}
                placeholder="Search books, authors..."
                placeholderTextColor={colors.textTertiary}
                value={searchText}
                onChangeText={setSearchText}
                onFocus={() => {
                  if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
                  setSearchFocused(true);
                }}
                onBlur={() => {
                  blurTimerRef.current = setTimeout(() => setSearchFocused(false), 180);
                }}
                onSubmitEditing={handleSearchSubmit}
                returnKeyType="search"
                autoCorrect={false}
              />
              {searchText.length > 0 && (
                <Pressable onPress={() => setSearchText("")} hitSlop={8} style={styles.searchClearBtn}>
                  <Ionicons name="close-circle" size={18} color={colors.textTertiary} />
                </Pressable>
              )}
            </View>
          </View>
          {searchFocused && recentSearches.length > 0 && (
            <View style={styles.recentRow}>
              <Ionicons name="time-outline" size={14} color="rgba(255,255,255,0.8)" />
              {recentSearches.map((q) => (
                <Pressable key={q} style={styles.recentChip} onPress={() => handleSearchPress(q)}>
                  <Text style={styles.recentChipText}>{q}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>

        {showProfilePrompt && (
          <View style={{ padding: 16, marginTop: 10 }}>
            <Pressable
              style={{
                alignItems: "center",
                backgroundColor: ((colors as any).warning || "#F59E0B") + "1A",
                borderWidth: 1.5,
                borderColor: (colors as any).warning || "#F59E0B",
                borderRadius: 14,
                padding: 14,
                flexDirection: "row",
              }}
              onPress={handleGoToProfile}
            >
              <Ionicons name="alert-circle" size={24} color={(colors as any).warning || "#F59E0B"} />
              <View style={{ flex: 1, marginLeft: 10 }}>
                <Text style={{ fontSize: 13, fontFamily: "Poppins_700Bold", color: colors.textPrimary }}>
                  Complete your profile update
                </Text>
                <Text style={{ fontSize: 11, fontFamily: "Poppins_400Regular", color: colors.textSecondary, marginTop: 2 }}>
                  Add interests, university, and location to get better book recommendations.
                </Text>
              </View>
              <Pressable onPress={handleDismissProfilePrompt} style={{ padding: 4, marginLeft: 5 }}>
                <Ionicons name="close" size={20} color={colors.textTertiary} />
              </Pressable>
            </Pressable>
          </View>
        )}

        {/* First load: keep the page shape instead of showing an empty screen */}
        {booksLoading && availableBooks.length === 0 ? (
          <ShimmerHomeSections colors={colors} />
        ) : !booksLoading && availableBooks.length === 0 ? (
          <View style={{ paddingHorizontal: 16, marginTop: 20 }}>
            <View style={[styles.emptySoftcopyCard, { backgroundColor: colors.card, borderColor: colors.border, justifyContent: "space-between" }]}>
              <Ionicons name="cloud-offline-outline" size={22} color={colors.textTertiary} />
              <Text style={[styles.emptySoftcopyText, { color: colors.textSecondary }]}>
                No live books loaded yet. Pull down or tap retry to sync.
              </Text>
              <Pressable
                onPress={() => void handleRefresh()}
                style={[styles.sellerBadge, { backgroundColor: colors.primary, marginTop: 0 }]}
              >
                <Text style={{ color: "#fff", fontSize: 11, fontFamily: "Poppins_700Bold" }}>Retry</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* Categories Grid (Upgraded) */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Browse by Category</Text>
            <Pressable onPress={() => router.push("/categories")}>
              <Text style={[styles.seeAll, { color: colors.primary }]}>See All</Text>
            </Pressable>
          </View>
          <View style={styles.categoryGrid}>
            {HOME_CATEGORIES.map(cat => (
              <Pressable
                key={cat.label}
                style={styles.categoryCard}
                onPress={() => {
                  // Behaviour signal: the categories a user taps shape the next "Recommended" run.
                  void recordInterestSignal({ categories: [cat.label], weight: 2 });
                  router.push({ pathname: "/browse", params: { category: cat.label } });
                }}
              >
                <View style={[styles.categoryIconWrap, { backgroundColor: colors.card, shadowColor: colors.cardShadow }]}>
                  <Ionicons name={cat.icon as any} size={24} color={colors.primary} />
                </View>
                <Text style={[styles.categoryLabel, { color: colors.textSecondary }]}>{cat.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* Recommended For You — interest/course match + proximity + freshness */}
        {recommendedBooks.length > 0 && (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>✨ Recommended For You</Text>
              <Pressable onPress={() => router.push("/browse")}>
                <Text style={[styles.seeAll, { color: colors.primary }]}>See All</Text>
              </Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalRail}>
              {recommendedBooks.map((item, idx) => (
                <View key={item.id || "rec-" + idx + "-" + (item.title || "book")} style={styles.horizontalRailItem}>
                  <BookCard book={item} colors={colors} />
                </View>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Softcopy Category */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Softcopy Category</Text>
            <Pressable onPress={() => router.push({ pathname: "/browse", params: { filter: "softcopy" } })}>
              <Text style={[styles.seeAll, { color: colors.primary }]}>See All</Text>
            </Pressable>
          </View>
          {softcopies.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalRail}>
              {softcopies.map((item, idx) => (
                <View key={item.id || "soft-" + idx + "-" + (item.title || "book")} style={styles.horizontalRailItem}>
                  <BookCard book={item} colors={colors} />
                </View>
              ))}
            </ScrollView>
          ) : (
            <View style={{ paddingHorizontal: 16 }}>
              <Pressable
                style={[styles.emptySoftcopyCard, { backgroundColor: colors.card, borderColor: colors.border }]}
                onPress={() => router.push({ pathname: "/browse", params: { filter: "softcopy" } })}
              >
                <Ionicons name="cloud-download-outline" size={22} color={colors.primary} />
                <Text style={[styles.emptySoftcopyText, { color: colors.textSecondary }]}>No softcopy listed yet. Tap to explore digital category.</Text>
              </Pressable>
            </View>
          )}
        </View>

        <AdBanner size="banner" />


        {/* Offers for You — only real markdowns; the placeholder promo tiles were removed so the
            section never renders invented offers. */}
        {offerDeals.length > 0 && (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Offers for You</Text>
              <Pressable onPress={() => router.push("/browse")}>
                <Text style={[styles.seeAll, { color: colors.primary }]}>See All</Text>
              </Pressable>
            </View>
            <View style={{ paddingHorizontal: 16 }}>
              <View style={[styles.offerCard, { backgroundColor: colors.card, shadowColor: colors.cardShadow }]}>
                <View style={styles.offerGrid}>
                  {offerDeals.map(({ book, discountPct }) => (
                    <Pressable
                      key={book.id}
                      style={[styles.offerItem, styles.dealItem, { borderColor: colors.border, backgroundColor: colors.surface }]}
                      onPress={() => router.push({ pathname: "/book/[id]", params: { id: book.id } })}
                    >
                      <View style={[styles.offerBadge, { backgroundColor: "#DC2626" }]}>
                        <Text style={styles.offerBadgeText}>{discountPct}% OFF</Text>
                      </View>
                      <Text style={[styles.offerItemTitle, { color: colors.textPrimary }]} numberOfLines={1}>{book.title}</Text>
                      <Text style={[styles.offerItemSub, { color: colors.textSecondary }]} numberOfLines={1}>{book.author}</Text>
                      <View style={styles.dealPriceRow}>
                        <Text style={[styles.dealPrice, { color: colors.primary }]} numberOfLines={1}>
                          {formatBookPriceLabel(book.price, book.isSoftcopy)}
                        </Text>
                        <Text style={[styles.dealOriginalPrice, { color: colors.textTertiary }]} numberOfLines={1}>Rs. {book.originalPrice}</Text>
                      </View>
                    </Pressable>
                  ))}
                </View>
              </View>
            </View>
          </View>
        )}

        {/* Near Me Sellers */}
        {nearMeSellers.length > 0 && (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>📍 Near Me Sellers</Text>
              <Pressable onPress={() => router.push({ pathname: "/browse", params: { sort: "near" } })}>
                <Text style={[styles.seeAll, { color: colors.primary }]}>See All</Text>
              </Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16 }}>
              {nearMeSellers.map((seller, idx) => (
                <Pressable
                  key={seller.sellerKey || "seller-" + idx}
                  style={[styles.sellerCard, { backgroundColor: colors.card, shadowColor: colors.cardShadow }]}
                  onPress={() => {
                    if (!seller.phone) return;
                    const isOwnSeller =
                      seller.phone === profile.id ||
                      profile.userId === seller.phone ||
                      profile.phone === seller.phone;
                    if (isOwnSeller) {
                      router.push({ pathname: "/profile", params: { tab: "listings" } });
                      return;
                    }
                    router.push({ pathname: "/seller/[id]", params: { id: seller.phone } });
                  }}
                  disabled={!seller.phone}
                >
                  {seller.avatar ? (
                    <Image source={{ uri: getOptimizedImageUrl(seller.avatar, { width: 120, quality: 70, resize: "cover" }) }} style={styles.sellerAvatarImg} contentFit="cover" cachePolicy="memory-disk" transition={120} />
                  ) : (
                    <LinearGradient colors={[colors.primary, colors.primaryDark]} style={styles.sellerAvatar}>
                      <Text style={styles.sellerAvatarText}>{seller.name.charAt(0)}</Text>
                    </LinearGradient>
                  )}
                  <Text style={[styles.sellerName, { color: colors.textPrimary }]} numberOfLines={1}>{seller.name}</Text>
                  <View style={[styles.sellerBadge, { backgroundColor: colors.tag }]}>
                    <Text style={[styles.sellerCount, { color: colors.primary }]}>{seller.count} books</Text>
                  </View>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Top Sellers — sellers with more than one live listing, volume first */}
        {topSellers.length > 0 && (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>🏆 Top Sellers</Text>
              <Pressable onPress={() => router.push("/browse")}>
                <Text style={[styles.seeAll, { color: colors.primary }]}>See All</Text>
              </Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16 }}>
              {topSellers.map((seller) => (
                <Pressable
                  key={seller.key}
                  style={[styles.sellerCard, { backgroundColor: colors.card, shadowColor: colors.cardShadow }]}
                  onPress={() => {
                    if (!seller.key) return;
                    router.push({ pathname: "/seller/[id]", params: { id: seller.key } });
                  }}
                >
                  {seller.avatar ? (
                    <Image source={{ uri: getOptimizedImageUrl(seller.avatar, { width: 120, quality: 70, resize: "cover" }) }} style={styles.sellerAvatarImg} contentFit="cover" cachePolicy="memory-disk" transition={120} />
                  ) : (
                    <LinearGradient colors={[colors.primary, colors.primaryDark]} style={styles.sellerAvatar}>
                      <Text style={styles.sellerAvatarText}>{seller.name.charAt(0)}</Text>
                    </LinearGradient>
                  )}
                  <Text style={[styles.sellerName, { color: colors.textPrimary }]} numberOfLines={1}>{seller.name}</Text>
                  <View style={[styles.sellerBadge, { backgroundColor: colors.tag }]}>
                    <Text style={[styles.sellerCount, { color: colors.primary }]}>{seller.listings} listings</Text>
                  </View>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Broker-Free Banner */}
        <View style={styles.bannerSection}>
          <LinearGradient colors={[colors.primary, colors.primaryDark]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.banner}>
            <View style={{ flex: 1 }}>
              <Text style={styles.bannerTag}>DIRECT • BROKER-FREE</Text>
              <Text style={styles.bannerTitle}>Buy & Sell Books</Text>
              <Text style={styles.bannerSub}>Turn your old books into someone&apos;s new story.</Text>
              <Pressable style={styles.bannerBtn} onPress={() => router.push("/sell")}>
                <Text style={[styles.bannerBtnText, { color: colors.primary }]}>+ Sell a Book</Text>
              </Pressable>
            </View>
            <Ionicons name="infinite" size={100} color="rgba(255,255,255,0.1)" style={{ position: "absolute", right: -20 }} />
          </LinearGradient>
        </View>

        <AdBanner size="banner" style={styles.newArrivalsAd} />
        {newArrivalsScrollable.length > 0 && (
        <View style={[styles.section, { marginTop: 16 }]}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>🆕 New Arrivals</Text>
            <Pressable onPress={() => router.push("/browse")}>
              <Text style={[styles.seeAll, { color: colors.primary }]}>See All</Text>
            </Pressable>
          </View>

        {/* New Arrivals List - Vertical Grid (plain rows: virtualized lists must not be nested in ScrollView) */}
          <View style={styles.verticalGridContainer}>
            {toGridRows(newArrivalsScrollable, 2).map((row, rowIndex) => (
              <View key={"na-row-" + rowIndex} style={styles.gridRow}>
                {row.map((item) => (
                  <View key={item.id || "newarr-" + item.title} style={styles.gridItem}>
                    <BookCard book={item} colors={colors} fullWidth />
                  </View>
                ))}
              </View>
            ))}
          </View>
        </View>
        )}

        {/* Near You — distance bands, with an honest fallback label */}
        {nearYouScrollable.length > 0 && (
          <View style={[styles.section, { marginTop: 16 }]}>
            <View style={styles.sectionHeader}>
              <View>
                <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>📍 Near You</Text>
                <Text style={[styles.sectionHint, { color: colors.textTertiary }]}>
                  {usedNearFallback
                    ? "No listings within 5 km yet — showing the closest available"
                    : "Within 2-5 km of your saved location"}
                </Text>
              </View>
              <Pressable onPress={() => router.push({ pathname: "/browse", params: { sort: "near" } })}>
                <Text style={[styles.seeAll, { color: colors.primary }]}>See All</Text>
              </Pressable>
            </View>

            <View style={styles.verticalGridContainer}>
              {toGridRows(nearYouScrollable, 2).map((row, rowIndex) => (
                <View key={"near-row-" + rowIndex} style={styles.gridRow}>
                  {row.map((item) => (
                    <View key={item.id || "near-grid-" + item.title} style={styles.gridItem}>
                      <BookCard book={item} colors={colors} fullWidth />
                    </View>
                  ))}
                </View>
              ))}
            </View>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingBottom: 28, paddingHorizontal: 16, borderBottomLeftRadius: 32, borderBottomRightRadius: 32 },
  headerTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 20 },
  greeting: { fontSize: 13, fontFamily: "Poppins_400Regular", color: "rgba(255,255,255,0.8)" },
  userName: { fontSize: 22, fontFamily: "Poppins_700Bold", color: "#fff" },
  headerIcons: { flexDirection: "row", alignItems: "center", gap: 12 },
  roundBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.15)", alignItems: "center", justifyContent: "center" },
  badgeNum: { color: "#fff", fontSize: 9, fontFamily: "Poppins_700Bold", lineHeight: 11 },
  badge: { position: "absolute", top: 3, right: 3, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 3, borderWidth: 1.5, borderColor: "#fff", alignItems: "center", justifyContent: "center" },
  logoWrap: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "#fff", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 },
  logoText: { fontSize: 13, fontFamily: "Poppins_700Bold", color: "#1B5E20" },
  searchContainer: { flexDirection: "row", gap: 10, alignItems: "center" },
  searchBar: { flex: 1, flexDirection: "row", alignItems: "center", borderRadius: 16, height: 54, elevation: 10, shadowColor: "#000", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.1, shadowRadius: 10 },
  searchInput: { flex: 1, fontSize: 15, fontFamily: "Poppins_500Medium", paddingHorizontal: 12, height: "100%" },
  searchClearBtn: { paddingHorizontal: 10, height: "100%", alignItems: "center", justifyContent: "center" },
  recentRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 12, paddingHorizontal: 4 },
  recentChip: { backgroundColor: "rgba(255,255,255,0.2)", borderRadius: 14, paddingHorizontal: 12, paddingVertical: 5 },
  recentChipText: { color: "#fff", fontSize: 11, fontFamily: "Poppins_600SemiBold" },
  nearMeBtn: { width: 54, height: 54, borderRadius: 16, alignItems: "center", justifyContent: "center", elevation: 5 },
  aiOverlay: { marginHorizontal: 0, marginTop: 10, borderRadius: 16, padding: 12, gap: 10, elevation: 8 },
  aiLabel: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 4 },
  aiText: { fontSize: 11, fontFamily: "Poppins_600SemiBold" },
  aiItem: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 },
  aiItemText: { fontSize: 14, fontFamily: "Poppins_500Medium" },
  section: { marginTop: 28 },
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 16 },
  sectionTitle: { fontSize: 18, fontFamily: "Poppins_700Bold", paddingHorizontal: 16 },
  sectionHint: { fontSize: 11, fontFamily: "Poppins_400Regular", paddingHorizontal: 16, marginTop: 2, maxWidth: 250 },
  seeAll: { fontSize: 13, fontFamily: "Poppins_600SemiBold", marginRight: 16 },
  categoryGrid: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 10 },
  categoryCard: { width: "25%", alignItems: "center", marginBottom: 16 },
  categoryIconWrap: { width: 58, height: 58, borderRadius: 20, alignItems: "center", justifyContent: "center", marginBottom: 8, elevation: 4, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 1, shadowRadius: 6 },
  categoryLabel: { fontSize: 10, fontFamily: "Poppins_600SemiBold", textAlign: "center" },
  sellerCard: { width: 120, borderRadius: 20, padding: 16, marginRight: 12, alignItems: "center", elevation: 3, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 1, shadowRadius: 6 },
  sellerAvatar: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center", marginBottom: 10 },
  sellerAvatarImg: { width: 56, height: 56, borderRadius: 28, marginBottom: 10, backgroundColor: "#E5E7EB" },
  sellerAvatarText: { fontSize: 24, fontFamily: "Poppins_700Bold", color: "#fff" },
  sellerName: { fontSize: 13, fontFamily: "Poppins_700Bold", textAlign: "center" },
  sellerBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, marginTop: 8 },
  sellerCount: { fontSize: 10, fontFamily: "Poppins_700Bold" },
  emptySoftcopyCard: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  emptySoftcopyText: { flex: 1, fontSize: 12, fontFamily: "Poppins_500Medium", lineHeight: 17 },
  offerCard: {
    borderRadius: 20, padding: 14, shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.1, shadowRadius: 12, elevation: 4,
    borderWidth: 1, borderColor: "rgba(255,255,255,0.24)",
  },
  offerGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  offerItem: { width: "48%", borderWidth: 1, borderRadius: 14, padding: 10, minHeight: 96 },
  dealItem: { minHeight: 0, gap: 2 },
  dealPriceRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 },
  dealPrice: { fontSize: 12, fontFamily: "Poppins_700Bold" },
  dealOriginalPrice: { fontSize: 10, fontFamily: "Poppins_400Regular", textDecorationLine: "line-through" },
  offerBadge: { alignSelf: "flex-start", borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3, marginBottom: 8 },
  offerBadgeText: { color: "#fff", fontSize: 9, fontFamily: "Poppins_700Bold" },
  offerItemTitle: { fontSize: 12, fontFamily: "Poppins_700Bold", marginBottom: 3 },
  offerItemSub: { fontSize: 11, fontFamily: "Poppins_400Regular", lineHeight: 15 },
  horizontalRail: { paddingHorizontal: 16 },
  horizontalRailItem: { marginRight: 16 },
  newArrivalsAd: { marginTop: 28, marginBottom: 10 },
  bannerSection: { paddingHorizontal: 16, marginTop: 30 },
  banner: { borderRadius: 24, padding: 24, flexDirection: "row", alignItems: "center", overflow: "hidden" },
  bannerTag: { fontSize: 10, fontFamily: "Poppins_700Bold", color: "rgba(255,255,255,0.7)", letterSpacing: 1.5, marginBottom: 6 },
  bannerTitle: { fontSize: 24, fontFamily: "Poppins_800ExtraBold", color: "#fff", lineHeight: 30 },
  bannerSub: { fontSize: 13, fontFamily: "Poppins_400Regular", color: "rgba(255,255,255,0.9)", marginTop: 4, marginBottom: 20 },
  bannerBtn: { backgroundColor: "#fff", paddingHorizontal: 22, paddingVertical: 12, borderRadius: 14, alignSelf: "flex-start" },
  bannerBtnText: { fontSize: 14, fontFamily: "Poppins_700Bold" },
  gridItem: { flex: 1, padding: 8, maxWidth: "50%" },
  gridRow: { flexDirection: "row" },
  verticalGridContainer: { paddingBottom: 20, paddingHorizontal: 8 },
});
