import React, { useState, useMemo, useEffect, useCallback } from "react";
import {
  View, Text, StyleSheet, ScrollView, Pressable, TextInput, Platform, Image,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import {
  useBooksState,
  useNotificationsState,
  useSessionState,
} from "@/context/AppContext";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getRecommendationsApi } from "@/lib/mobile-api";
import { BookCard } from "@/components/BookCard";
import { AdBanner } from "@/components/AdBanner";
import type { BookCategory } from "@/context/AppContext";

const CATEGORIES: { label: BookCategory; icon: string }[] = [
  { label: "Fiction", icon: "book" },
  { label: "Science", icon: "flask" },
  { label: "Education", icon: "school" },
  { label: "Technology", icon: "laptop" },
  { label: "Literature", icon: "reader" },
  { label: "Children", icon: "happy" },
  { label: "History", icon: "time" },
  { label: "Softcopy", icon: "cloud-download" },
];

const OFFER_SECTIONS = [
  { title: "Hot Deal", subtitle: "Save extra Rs. 80 on combos above Rs. 999", badge: "HOT", color: "#EF4444" },
  { title: "Black Friday", subtitle: "Limited-time markdown on selected bestsellers", badge: "BF", color: "#111827" },
  { title: "Festival Offer", subtitle: "Dashain/Tihar special cashback up to Rs. 150", badge: "FEST", color: "#EA580C" },
  { title: "Student Pick", subtitle: "Exam prep bundle discount for 3+ books", badge: "STUDY", color: "#194a7a" },
];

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
  const { books } = useBooksState();
  const { profile, colors } = useSessionState();
  const { unreadNotifCount } = useNotificationsState();
  const [searchText, setSearchText] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [userInterests, setUserInterests] = useState<string[]>([]);
  const [userUniversity, setUserUniversity] = useState<string>("");
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [showProfilePrompt, setShowProfilePrompt] = useState(false);
  const [apiRecommendedBooks, setApiRecommendedBooks] = useState<any[]>([]);
  const topInset = Platform.OS === "web" ? 67 : insets.top;

  useEffect(() => {
    AsyncStorage.getItem("mk_profile_extras").then(d => {
      let isExtrasComplete = false;
      if (d) {
        const p = JSON.parse(d);
        setUserInterests(p.interests || []);
        setUserUniversity(p.university || p.customUniversity || "");
        if (p.interests?.length > 0 && (p.university || p.customUniversity)) {
          isExtrasComplete = true;
        }
      }
      
      const isCoreComplete = Boolean(profile.phone && profile.location && profile.name);
      if (!isCoreComplete || !isExtrasComplete) {
        AsyncStorage.getItem("mk_last_profile_prompt_dismissed").then(dismissed => {
          // You only skip showing it if they literally just dismissed it this second,
          // but we can just use state for that if we want it to stay hidden during the session.
          // For persisting across app restarts but NOT waiting 12 hours:
          if (dismissed !== "true") {
             setShowProfilePrompt(true);
          }
        });
      }
    });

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

    // Fetch API Recommendations
    getRecommendationsApi(12)
      .then(res => {
        if (res.books) setApiRecommendedBooks(res.books);
      })
      .catch(err => console.error("Rec API Error:", err));
  }, [profile]);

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
  const newArrivals = useMemo(
    () =>
      [...availableBooks]
        .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())
        .slice(0, 10),
    [availableBooks],
  );
  const nearYou = useMemo(() => {
    const selfIds = new Set(
      [profile.id, profile.userId, profile.phone]
        .map((v) => String(v || "").trim())
        .filter(Boolean),
    );

    return [...availableBooks]
      .filter((b) => {
        const sellerId = String(b.sellerPhone || "").trim();
        return !selfIds.has(sellerId);
      })
      .sort((a, b) => {
        const da = Number(a.distance);
        const db = Number(b.distance);
        const hasA = Number.isFinite(da) && da >= 0;
        const hasB = Number.isFinite(db) && db >= 0;
        if (hasA && hasB) return da - db;
        if (hasA) return -1;
        if (hasB) return 1;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }, [availableBooks, profile.id, profile.userId, profile.phone]);

  const softcopies = useMemo(() => availableBooks.filter((book) => book.isSoftcopy).slice(0, 6), [availableBooks]);
  const newArrivalsScrollable = useMemo(() => newArrivals.slice(0, 6), [newArrivals]);
  const nearYouScrollable = useMemo(() => nearYou.slice(0, NEAR_YOU_GRID_LIMIT), [nearYou]);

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

  return (
    <View testID="home-screen" style={[styles.container, { backgroundColor: colors.background }]}> 
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 100 }}>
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
                    <Text style={styles.badgeNum}>{unreadNotifCount > 9 ? '9+' : unreadNotifCount}</Text>
                  </View>
                )}
              </Pressable>
              <Pressable style={styles.roundBtn} onPress={() => router.push("/cart")}>
                <Ionicons name="cart-outline" size={20} color="#fff" />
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
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setSearchFocused(false)}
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

        {/* Categories Grid (Upgraded) */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Browse by Category</Text>
            <Pressable onPress={() => router.push("/categories")}>
              <Text style={[styles.seeAll, { color: colors.primary }]}>See All</Text>
            </Pressable>
          </View>
          <View style={styles.categoryGrid}>
            {CATEGORIES.map(cat => (
              <Pressable key={cat.label} style={styles.categoryCard} onPress={() => router.push({ pathname: "/browse", params: { category: cat.label } })}>
                <View style={[styles.categoryIconWrap, { backgroundColor: colors.card, shadowColor: colors.cardShadow }]}>
                  <Ionicons name={cat.icon as any} size={24} color={colors.primary} />
                </View>
                <Text style={[styles.categoryLabel, { color: colors.textSecondary }]}>{cat.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* Recommended For You */}
        {apiRecommendedBooks.length > 0 && (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>✨ Recommended For You</Text>
              <Pressable onPress={() => router.push("/browse")}>
                <Text style={[styles.seeAll, { color: colors.primary }]}>See All</Text>
              </Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalRail}>
              {apiRecommendedBooks.map((item, idx) => (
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


        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Offers for You</Text>
            {offerDeals.length > 0 && (
              <Pressable onPress={() => router.push("/browse")}>
                <Text style={[styles.seeAll, { color: colors.primary }]}>See All</Text>
              </Pressable>
            )}
          </View>
          <View style={{ paddingHorizontal: 16 }}>
            {offerDeals.length > 0 ? (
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
                        <Text style={[styles.dealPrice, { color: colors.primary }]} numberOfLines={1}>Rs. {book.price}</Text>
                        <Text style={[styles.dealOriginalPrice, { color: colors.textTertiary }]} numberOfLines={1}>Rs. {book.originalPrice}</Text>
                      </View>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : (
              <View style={[styles.offerCard, { backgroundColor: colors.card, shadowColor: colors.cardShadow }]}>
                <View style={styles.offerGrid}>
                  {OFFER_SECTIONS.map((offer) => (
                    <Pressable
                      key={offer.title}
                      style={[styles.offerItem, { borderColor: colors.border, backgroundColor: colors.surface }]}
                      onPress={() => router.push("/browse")}
                    >
                      <View style={[styles.offerBadge, { backgroundColor: offer.color }]}>
                        <Text style={styles.offerBadgeText}>{offer.badge}</Text>
                      </View>
                      <Text style={[styles.offerItemTitle, { color: colors.textPrimary }]}>{offer.title}</Text>
                      <Text style={[styles.offerItemSub, { color: colors.textSecondary }]} numberOfLines={2}>
                        {offer.subtitle}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
          </View>
        </View>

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
                    <Image source={{ uri: seller.avatar }} style={styles.sellerAvatarImg} />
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

        {/* Broker-Free Banner */}
        <View style={styles.bannerSection}>
          <LinearGradient colors={[colors.primary, colors.primaryDark]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.banner}>
            <View style={{ flex: 1 }}>
              <Text style={styles.bannerTag}>Material Premium Interface</Text>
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

        {/* Near You List - Same as New Arrivals */}
        {nearYouScrollable.length > 0 && (
          <View style={[styles.section, { marginTop: 16 }]}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>📍 Near You</Text>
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
  badgeNum: { color: "#fff", fontSize: 8, fontFamily: "Poppins_700Bold" },
  badge: { position: "absolute", top: 10, right: 10, width: 8, height: 8, borderRadius: 4, borderWidth: 1.5, borderColor: "#fff" },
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
