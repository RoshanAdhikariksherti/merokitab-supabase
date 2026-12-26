import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  View, Text, StyleSheet, ScrollView, Pressable, TextInput, Platform, RefreshControl, ActivityIndicator,
} from "react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import * as ImagePicker from "expo-image-picker";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams, useFocusEffect } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useBooksState, useCartState, useChatsState, useSessionState } from "@/context/AppContext";
import { useMUI } from "@/components/MaterialUI";
import { BookCard } from "@/components/BookCard";
import { ShimmerBookGrid } from "@/components/Shimmer";
import { optimizeImageForUpload } from "@/lib/media-optimizer";
import { getOptimizedImageUrl } from "@/lib/media";
import { redactSensitiveText, safeDisplayName } from "@/lib/redact";
import { runRewardedAd } from "@/lib/ads-util";
import { useResponsive, centeredContent } from "@/lib/responsive";
import {
  isPremiumFeatureActive,
  unlockPremiumFeature,
} from "@/lib/premium-features";
import { refreshForActiveTab, type ProfileTab } from "@/lib/profile-refresh";

const PROFILE_IMAGE_CHANGED_AT_KEY = "mk_profile_image_changed_at";
const PROFILE_IMAGE_CHANGE_LOCK_DAYS = 60;
const EDIT_UNLOCK_DURATION_MS = 24 * 60 * 60 * 1000;

export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const { profile, updateProfile, colors, logout, isLoggedIn, refreshProfile } = useSessionState();
  const r = useResponsive();
  const {
    books,
    myBooks,
    favoriteBooks: backendFavoriteBooks,
    booksLoading,
    removeBook,
    favorites,
    refreshBooks,
    refreshMyBooks,
    refreshFavorites,
  } = useBooksState();
  const { orders, refreshOrders } = useCartState();
  const { chats, refreshChats } = useChatsState();
  const topInset = Platform.OS === "web" ? 67 : insets.top;
  const params = useLocalSearchParams<{ tab?: string }>();

  const { showLogoutConfirm, showSuccess, showAlert, showToast, showOrderReceipt } = useMUI();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState(profile);
  const [activeTab, setActiveTab] = useState<ProfileTab>("listings");
  const [refreshing, setRefreshing] = useState(false);
  // Read the current tab and latest refresh fns at call time so refreshActiveData stays stable
  // (AppContext recreates refresh* functions on every render, so depending on them directly
  // would re-trigger useFocusEffect in an infinite loop).
  const activeTabRef = useRef<ProfileTab>(activeTab);
  const refreshFnsRef = useRef({
    refreshProfile,
    refreshBooks,
    refreshMyBooks,
    refreshFavorites,
    refreshOrders,
    refreshChats,
  });

  useEffect(() => {
    activeTabRef.current = activeTab;
    refreshFnsRef.current = {
      refreshProfile,
      refreshBooks,
      refreshMyBooks,
      refreshFavorites,
      refreshOrders,
      refreshChats,
    };
  });

  // Reload what the active tab shows (plus the profile header). Shared by pull-to-refresh and focus.
  const refreshActiveData = useCallback(async () => {
    await refreshForActiveTab(activeTabRef.current, isLoggedIn, refreshFnsRef.current);
  }, [isLoggedIn]);

  // Pull-to-refresh.
  async function onRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await refreshActiveData();
    } finally {
      setRefreshing(false);
    }
  }

  // Auto-reload when the user returns to the tab (only for signed-in users; guests have no data).
  useFocusEffect(
    useCallback(() => {
      if (!isLoggedIn) return;
      void refreshActiveData();
    }, [isLoggedIn, refreshActiveData])
  );

  useEffect(() => {
    setDraft(profile);
  }, [profile]);

  useEffect(() => {
    if (params.tab === "orders") setActiveTab("orders");
    if (params.tab === "messages") setActiveTab("messages");
  }, [params.tab]);

  const myListings = useMemo(() => {
    if (Array.isArray(myBooks) && (myBooks.length > 0 || typeof refreshMyBooks === "function")) {
      return myBooks;
    }
    return books.filter(
      (b) =>
        b.sellerPhone === profile.phone ||
        (profile.userId && b.sellerPhone === profile.userId) ||
        (profile.id && b.sellerPhone === profile.id),
    );
  }, [myBooks, refreshMyBooks, books, profile.phone, profile.userId, profile.id]);
  const activeListings = useMemo(() => myListings.filter(b => !b.isSold), [myListings]);
  const favoriteIdSet = useMemo(() => new Set(favorites), [favorites]);
  const favoriteBooks = useMemo(() => {
    if (Array.isArray(backendFavoriteBooks) && backendFavoriteBooks.length > 0) {
      return backendFavoriteBooks.filter((b) => favoriteIdSet.has(b.id));
    }
    return books.filter(b => favoriteIdSet.has(b.id));
  }, [backendFavoriteBooks, books, favoriteIdSet]);

  function handleSelectTab(tab: ProfileTab) {
    setActiveTab(tab);
    if (isLoggedIn) {
      void refreshForActiveTab(tab, isLoggedIn, {
        refreshProfile,
        refreshBooks,
        refreshMyBooks,
        refreshFavorites,
        refreshOrders,
        refreshChats,
      });
    }
  }

  async function handleSave() {
    if (saving) return;
    const trimmedName = (draft.name || "").trim();
    if (!trimmedName) {
      showToast("Name is required.", "warning");
      return;
    }
    setSaving(true);
    try {
      const result = await updateProfile({
        ...draft,
        name: trimmedName,
        location: (draft.location || "").trim(),
        bio: (draft.bio || "").trim(),
      });
      // The provider swallows the network error and reports it here, so a failed save no longer
      // shows the success dialog and closes the editor.
      if (result?.ok === false) {
        showToast(result.error || "Profile could not be saved. Please try again.", "error");
        return;
      }
      if (result?.avatarUploaded) {
        await AsyncStorage.setItem(PROFILE_IMAGE_CHANGED_AT_KEY, String(Date.now()));
      }
      if (result?.avatarError) {
        showToast(result.avatarError, "warning");
      }
      if (Platform.OS !== "web") await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setEditing(false);
      showSuccess(
        "Profile Saved!",
        result?.avatarError
          ? "Profile details updated. Avatar could not be changed right now."
          : "Your profile has been updated successfully.",
      );
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "Profile could not be saved. Please try again.",
        "error",
      );
    } finally {
      setSaving(false);
    }
  }

  async function pickProfileImage() {
    const changedAtRaw = await AsyncStorage.getItem(PROFILE_IMAGE_CHANGED_AT_KEY);
    if (changedAtRaw) {
      const changedAt = Number(changedAtRaw);
      if (Number.isFinite(changedAt)) {
        const elapsedDays = (Date.now() - changedAt) / (1000 * 60 * 60 * 24);
        if (elapsedDays < PROFILE_IMAGE_CHANGE_LOCK_DAYS) {
          const daysLeft = Math.ceil(PROFILE_IMAGE_CHANGE_LOCK_DAYS - elapsedDays);
          showToast(`You can change your profile image again in ${daysLeft} day${daysLeft > 1 ? "s" : ""}.`, "warning");
          return;
        }
      }
    }

    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      showToast("Please allow photo library access.", "warning");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });
    if (!result.canceled) {
      const asset = result.assets[0];
      const optimizedImage = await optimizeImageForUpload({
        uri: asset.uri,
        originalSize: asset.fileSize,
        maxWidth: 400,
        maxHeight: 400,
        compress: 0.6,
        name: asset.fileName || `avatar-${Date.now()}.jpg`,
      });
      setDraft(d => ({ ...d, imageUri: optimizedImage.uri }));
      showToast(
        `Profile image optimized: ${(optimizedImage.originalSize / 1024).toFixed(0)}KB -> ${(optimizedImage.compressedSize / 1024).toFixed(0)}KB`,
        "success",
      );
    }
  }

  async function handleDeleteListing(id: string) {
    showAlert({
      title: "Remove Listing",
      message: "This will permanently remove your listing.",
      type: "warning",
      confirmText: "Remove",
      cancelText: "Cancel",
      destructive: true,
      onConfirm: async () => {
        try {
          await removeBook(id);
          showToast("Listing removed.", "success");
        } catch (error) {
          showToast(
            error instanceof Error ? error.message : "Failed to remove listing.",
            "error",
          );
        }
      },
    });
  }

  async function handleEditListing(id: string) {
    const hasUnlock = await isPremiumFeatureActive("edit_media_unlock");
    if (hasUnlock) {
      router.push({ pathname: "/book/[id]", params: { id, edit: "1" } });
      return;
    }

    const result = await runRewardedAd();
    if (result === true) {
      await unlockPremiumFeature("edit_media_unlock", EDIT_UNLOCK_DURATION_MS);
      showToast("Editing unlocked for 24 hours.", "success");
      router.push({ pathname: "/book/[id]", params: { id, edit: "1" } });
      return;
    }
    if (result === "SDK_MISSING") {
      showToast("Rewarded ads are unavailable in this build.", "warning");
      return;
    }
    if (result === "TIMEOUT") {
      showToast("Ad loading timed out. Please try again.", "warning");
      return;
    }
    showToast("Ad reward was not completed.", "warning");
  }

  function handleOpenOrder(order: any) {
    showOrderReceipt({
      orderId: order.id,
      items: order.items.map((item: any) => ({
        title: item.book.title,
        author: item.book.author,
        price: item.book.price * item.quantity,
      })),
      total: order.totalAmount,
      method: order.paymentMethod,
      date: new Date(order.createdAt).toLocaleString(),
      status: order.status,
      onCancel: order.status === "pending" ? () => handleCancelOrder(order.id) : undefined,
    });
  }

  function handleCancelOrder(orderId: string) {
    showAlert({
      title: "Cancel Order",
      message: "Are you sure you want to cancel this pending order?",
      type: "warning",
      confirmText: "Yes, Cancel",
      cancelText: "No",
      destructive: true,
      onConfirm: async () => {
        try {
          const { cancelOrder } = await import("@/lib/supabase-data");
          await cancelOrder(orderId);
          await refreshOrders();
          showToast("Order cancelled successfully", "success");
        } catch (e: any) {
          showToast(e.message || "Failed to cancel order", "error");
        }
      }
    });
  }

  function handleLogout() {
    showLogoutConfirm(async () => {
      await logout();
      showToast("Logged out successfully.", "info");
      router.replace("/login");
    });
  }

  // Guests get a clear sign-in prompt instead of an empty profile shell.
  if (!isLoggedIn) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <Ionicons name="person-circle-outline" size={80} color={colors.border} />
        <Text style={[styles.loginTitle, { color: colors.textPrimary }]}>Your profile lives here</Text>
        <Text style={[styles.loginMsg, { color: colors.textSecondary }]}>
          Log in or create a free account to manage your listings, orders, wishlist and messages.
        </Text>
        <Pressable testID="profile-login-cta" style={[styles.loginBtn, { backgroundColor: colors.primary }]} onPress={() => router.push("/login")}>
          <Text style={styles.loginBtnText}>Log In</Text>
        </Pressable>
        <Pressable testID="profile-signup-cta" onPress={() => router.push("/signup")} hitSlop={10}>
          <Text style={[styles.loginSecondaryText, { color: colors.primary }]}>Create a free account</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        testID="profile-scroll"
        contentContainerStyle={{ paddingBottom: 110, ...centeredContent(r.width) }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} />
        }
      >
        <LinearGradient
          colors={[colors.gradient1, colors.gradient2]}
          style={[styles.header, { paddingTop: topInset + 20 }]}
        >
          <Pressable testID="profile-logout-button" style={[styles.logoutBtn, { top: topInset > 0 ? topInset + 8 : 40 }]} onPress={isLoggedIn ? handleLogout : () => router.push("/login")} hitSlop={14} accessibilityLabel={isLoggedIn ? "Log out" : "Log in"}>
            <Ionicons name={isLoggedIn ? "log-out-outline" : "log-in-outline"} size={24} color="#fff" />
          </Pressable>
          <Pressable testID="profile-settings-button" style={[styles.settingsBtnTap, { top: topInset > 0 ? topInset + 8 : 40 }]} onPress={() => router.push("/settings")} hitSlop={14} accessibilityLabel="Settings">
            <Ionicons name="settings-outline" size={24} color="#fff" />
          </Pressable>

          <View style={styles.profileSection}>
            <Pressable style={styles.avatarWrap} onPress={editing ? pickProfileImage : undefined}>
              <View style={[styles.avatar, { borderColor: "#fff" }]}>
                {draft.imageUri || profile.imageUri ? (
                  <Image source={{ uri: getOptimizedImageUrl((editing ? draft.imageUri : profile.imageUri) || "", { width: 160, quality: 75, resize: "cover" }) }} style={styles.avatarImg} contentFit="cover" cachePolicy="memory-disk" transition={120} />
                ) : (
                  <Text style={styles.avatarText}>{(profile.name || "U").charAt(0).toUpperCase()}</Text>
                )}
              </View>
              {editing && <View style={styles.editBadge}><Ionicons name="camera" size={12} color="#fff" /></View>}
            </Pressable>

            <View style={styles.profileInfo}>
              {editing ? (
                <>
                  <TextInput
                    testID="profile-name-input"
                    style={[styles.nameInput, { color: "#fff", borderBottomColor: "#fff" }]}
                    value={draft.name}
                    onChangeText={v => setDraft(d => ({ ...d, name: v }))}
                    placeholder="Full name"
                    placeholderTextColor="rgba(255,255,255,0.6)"
                  />
                  <TextInput
                    testID="profile-location-input"
                    style={[styles.metaInput, { color: "#fff", borderBottomColor: "rgba(255,255,255,0.5)" }]}
                    value={draft.location}
                    onChangeText={v => setDraft(d => ({ ...d, location: v }))}
                    placeholder="City / Area (e.g. Kathmandu)"
                    placeholderTextColor="rgba(255,255,255,0.6)"
                  />
                  <TextInput
                    testID="profile-bio-input"
                    style={[styles.metaInput, { color: "#fff", borderBottomColor: "rgba(255,255,255,0.5)" }]}
                    value={draft.bio || ""}
                    onChangeText={v => setDraft(d => ({ ...d, bio: v }))}
                    placeholder="Short bio..."
                    placeholderTextColor="rgba(255,255,255,0.6)"
                  />
                </>
              ) : (
                <>
                  <Text style={styles.name}>{profile.name}</Text>
                  <Text style={styles.email}>{profile.email}</Text>
                  {Boolean(profile.location) && (
                    <View style={styles.metaRow}>
                      <Ionicons name="location-outline" size={13} color="rgba(255,255,255,0.85)" />
                      <Text style={styles.metaText} numberOfLines={1}>{profile.location}</Text>
                    </View>
                  )}
                  {Boolean(profile.bio) && (
                    <Text style={styles.bioText} numberOfLines={2}>{profile.bio}</Text>
                  )}
                </>
              )}
              <View style={styles.actionRow}>
                <Pressable
                  style={styles.editBtn}
                  onPress={() => setEditing(prev => {
                    const next = !prev;
                    if (!next) setDraft(profile);
                    return next;
                  })}
                >
                  <Ionicons name={editing ? "close" : "create-outline"} size={14} color="#fff" />
                  <Text style={styles.editBtnText}>{editing ? "Cancel" : "Edit Profile"}</Text>
                </Pressable>
                {!editing && (
                  <Pressable
                    testID="profile-full-edit-button"
                    style={styles.editBtn}
                    onPress={() => router.push("/edit-profile")}
                  >
                    <Ionicons name={profile.phoneVerified ? "checkmark-circle" : "shield-outline"} size={14} color={profile.phoneVerified ? "#86EFAC" : "#fff"} />
                    <Text style={styles.editBtnText}>{profile.phoneVerified ? "Details" : "Verify & Details"}</Text>
                  </Pressable>
                )}
              </View>
            </View>
          </View>

          <View style={styles.statsRow}>
            <View style={styles.stat}>
              <Text style={styles.statNum}>{activeListings.length}</Text>
              <Text style={styles.statLabel}>Listed</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.stat}>
              <Text style={styles.statNum}>{orders.length}</Text>
              <Text style={styles.statLabel}>Orders</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.stat}>
              <Text style={styles.statNum}>{chats.length}</Text>
              <Text style={styles.statLabel}>Chats</Text>
            </View>
          </View>
        </LinearGradient>

        {/* Tab Selector */}
        <View style={[styles.tabContainer, { backgroundColor: colors.surface }]}>
          {(["listings", "favorites", "orders", "messages"] as ProfileTab[]).map(tab => (
            <Pressable
              key={tab}
              testID={`profile-tab-${tab}`}
              style={[styles.tab, activeTab === tab && { borderBottomColor: colors.primary }]}
              onPress={() => handleSelectTab(tab)}
            >
              <Text style={[styles.tabText, { color: activeTab === tab ? colors.primary : colors.textTertiary }]}>
                {tab === "listings" ? "My Listings" : tab === "favorites" ? "Wishlist" : tab === "orders" ? "Orders" : "Messages"}
              </Text>
              {tab === "messages" && chats.some(c => c.unreadCount > 0) && <View style={[styles.tabBadge, { backgroundColor: colors.error }]} />}
            </Pressable>
          ))}
        </View>

        {/* Tab Content */}
        <View style={styles.content}>
          {activeTab === "listings" && (
            <View style={styles.grid}>
              {booksLoading && activeListings.length === 0 ? (
                <ShimmerBookGrid columns={2} rows={2} colors={colors} />
              ) : activeListings.length === 0 ? (
                <View style={styles.empty}>
                  <Text style={{ color: colors.textSecondary }}>No books listed yet.</Text>
                </View>
              ) : null}
              {activeListings.map(book => (
                <View key={book.id} style={styles.gridItem}>
                  <BookCard book={book} fullWidth colors={colors} />
                  <View style={styles.listingActionRow}>
                    <Pressable style={styles.listingActionBtn} onPress={() => handleEditListing(book.id)}>
                      <Text style={{ color: colors.primary, fontSize: 11, fontFamily: "Poppins_600SemiBold" }}>Edit</Text>
                    </Pressable>
                    <Pressable style={styles.listingActionBtn} onPress={() => handleDeleteListing(book.id)}>
                      <Text style={{ color: colors.error, fontSize: 11, fontFamily: "Poppins_600SemiBold" }}>Remove</Text>
                    </Pressable>
                  </View>
                </View>
              ))}
            </View>
          )}

          {activeTab === "favorites" && (
            <View style={styles.grid}>
              {booksLoading && favoriteBooks.length === 0 ? (
                <ShimmerBookGrid columns={2} rows={2} colors={colors} />
              ) : favoriteBooks.length === 0 ? (
                <View style={styles.empty}>
                  <Text style={{ color: colors.textSecondary }}>No favorite books yet.</Text>
                </View>
              ) : null}
              {favoriteBooks.map(book => (
                <View key={book.id} style={styles.gridItem}>
                  <BookCard book={book} fullWidth colors={colors} />
                </View>
              ))}
            </View>
          )}

          {activeTab === "orders" && (
            <View style={styles.list}>
              {orders.length === 0 && <Text style={[styles.empty, { color: colors.textSecondary }]}>No orders yet.</Text>}
              {orders.map(order => (
                <Pressable
                  key={order.id}
                  style={[styles.orderCard, { backgroundColor: colors.card, shadowColor: colors.cardShadow }]}
                  onPress={() => handleOpenOrder(order)}
                >
                  <View style={styles.orderHead}>
                    <Text style={[styles.orderId, { color: colors.textPrimary }]}>ID: #{order.id.slice(-6)}</Text>
                    <View style={[styles.statusTag, { backgroundColor: order.status === "cancelled" ? "rgba(239,68,68,0.14)" : colors.tag }]}>
                      <Text style={[styles.statusText, { color: order.status === "cancelled" ? colors.error : order.status === "delivered" ? "#16A34A" : colors.primary }]}>
                        {order.status}
                      </Text>
                    </View>
                  </View>
                  {order.items.map((item, i) => (
                    <Text key={i} style={[styles.orderItem, { color: colors.textSecondary }]}>{item.book.title} x{item.quantity}</Text>
                  ))}
                  <View style={styles.orderFloor}>
                    <Text style={[styles.orderTotal, { color: colors.textPrimary }]}>Total: Rs. {order.totalAmount}</Text>
                    <View style={styles.orderDateRow}>
                      <Text style={[styles.orderDate, { color: colors.textTertiary }]}>{new Date(order.createdAt).toLocaleDateString()}</Text>
                      <Ionicons name="chevron-forward" size={13} color={colors.textTertiary} />
                    </View>
                  </View>
                </Pressable>
              ))}
            </View>
          )}

          {activeTab === "messages" && (
            <View style={styles.list}>
              {chats.length === 0 ? (
                <View style={styles.emptyChat}>
                  <Ionicons name="chatbubbles-outline" size={48} color={colors.border} />
                  <Text style={[styles.emptyChatTitle, { color: colors.textPrimary }]}>No conversations yet</Text>
                  <Text style={[styles.emptyChatSub, { color: colors.textSecondary }]}>Start chatting with sellers to see your chat history here</Text>
                </View>
              ) : (
                <>
                  <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
                    {chats.length} conversation{chats.length !== 1 ? "s" : ""}
                  </Text>
                  {chats.map(chat => {
                    const isUnread = chat.unreadCount > 0;
                    const lastTime = chat.lastMessageTime
                      ? (() => { const d = new Date(chat.lastMessageTime); const now = new Date(); const isToday = d.toDateString() === now.toDateString(); return isToday ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString([], { month: "short", day: "numeric" }); })()
                      : "";
                    return (
                      <Pressable
                        key={chat.id}
                        style={[styles.chatCard, { backgroundColor: colors.card, shadowColor: colors.cardShadow }, isUnread && { borderLeftWidth: 3, borderLeftColor: colors.primary }]}
                        onPress={() => router.push({ pathname: "/chat/[id]", params: { id: chat.id } })}
                      >
                        {chat.otherUserAvatar ? (
                          <Image source={{ uri: getOptimizedImageUrl(chat.otherUserAvatar, { width: 120, quality: 70, resize: "cover" }) }} style={styles.chatAvatarImage} contentFit="cover" cachePolicy="memory-disk" transition={120} />
                        ) : (
                          <LinearGradient colors={[colors.primary, colors.primaryDark]} style={styles.chatAvatar}>
                            <Text style={styles.chatAvatarText}>{chat.otherUserName.charAt(0).toUpperCase()}</Text>
                          </LinearGradient>
                        )}
                        <View style={{ flex: 1 }}>
                          <View style={styles.chatHeaderRow}>
                            <Text style={[styles.chatName, { color: colors.textPrimary }, isUnread && { fontFamily: "Poppins_700Bold" }]}>{safeDisplayName(chat.otherUserName, "Seller")}</Text>
                            <Text style={[styles.chatTime, { color: isUnread ? colors.primary : colors.textTertiary }]}>{lastTime}</Text>
                          </View>
                          <Text style={[styles.chatMsg, { color: isUnread ? colors.textPrimary : colors.textSecondary }, isUnread && { fontFamily: "Poppins_600SemiBold" }]} numberOfLines={1}>
                            {chat.lastMessage?.startsWith("[IMG]") ? "📷 Photo" : redactSensitiveText(chat.lastMessage || "No messages yet")}
                          </Text>
                          <View style={styles.chatBookRow}>
                            <Ionicons name="book-outline" size={11} color={colors.primary} />
                            <Text style={[styles.chatBook, { color: colors.primary }]} numberOfLines={1}>{chat.bookTitle}</Text>
                          </View>
                        </View>
                        {isUnread && (
                          <View style={[styles.unreadBadge, { backgroundColor: colors.error }]}>
                            <Text style={styles.unreadText}>{chat.unreadCount}</Text>
                          </View>
                        )}
                      </Pressable>
                    );
                  })}
                </>
              )}
            </View>
          )}
        </View>
      </ScrollView>

      {editing && (
        <View style={[styles.editFab, { backgroundColor: colors.primary, opacity: saving ? 0.75 : 1 }]}>
          <Pressable testID="profile-save-button" style={styles.fabBtn} onPress={handleSave} disabled={saving}>
            {saving ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="checkmark" size={28} color="#fff" />}
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", padding: 40, gap: 20 },
  loginTitle: { fontSize: 20, fontFamily: "Poppins_700Bold", textAlign: "center" },
  loginMsg: { fontSize: 15, fontFamily: "Poppins_400Regular", textAlign: "center", lineHeight: 22 },
  loginBtn: { paddingHorizontal: 30, paddingVertical: 15, borderRadius: 15 },
  loginBtnText: { color: "#fff", fontFamily: "Poppins_700Bold" },
  loginSecondaryText: { fontSize: 14, fontFamily: "Poppins_600SemiBold", textDecorationLine: "underline" },
  header: { paddingBottom: 30, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, elevation: 10 },
  logoutBtn: { position: "absolute", left: 20, top: 40 },
  settingsBtnTap: { position: "absolute", right: 20, top: 40 },
  profileSection: { flexDirection: "row", alignItems: "center", paddingHorizontal: 25, gap: 20, marginTop: 20 },
  avatarWrap: { position: "relative" },
  avatar: { width: 90, height: 90, borderRadius: 45, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center", borderWidth: 3, overflow: "hidden" },
  avatarImg: { width: "100%", height: "100%" },
  avatarText: { fontSize: 40, fontFamily: "Poppins_700Bold", color: "#fff" },
  editBadge: { position: "absolute", bottom: 0, right: 0, width: 26, height: 26, borderRadius: 13, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#fff" },
  profileInfo: { flex: 1, gap: 4 },
  name: { fontSize: 24, fontFamily: "Poppins_700Bold", color: "#fff" },
  nameInput: { fontSize: 22, fontFamily: "Poppins_700Bold", borderBottomWidth: 1, paddingBottom: 2 },
  metaInput: { fontSize: 13, fontFamily: "Poppins_400Regular", borderBottomWidth: 1, paddingBottom: 2, marginTop: 4 },
  email: { fontSize: 13, fontFamily: "Poppins_400Regular", color: "rgba(255,255,255,0.8)" },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 },
  metaText: { fontSize: 12, fontFamily: "Poppins_500Medium", color: "rgba(255,255,255,0.9)", flex: 1 },
  bioText: { fontSize: 12, fontFamily: "Poppins_400Regular", color: "rgba(255,255,255,0.85)", marginTop: 2, lineHeight: 17 },
  actionRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 10 },
  editBtn: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "rgba(255,255,255,0.2)", paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20 },
  editBtnText: { fontSize: 12, fontFamily: "Poppins_600SemiBold", color: "#fff" },
  statsRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 30, marginTop: 30 },
  stat: { alignItems: "center" },
  statNum: { fontSize: 20, fontFamily: "Poppins_700Bold", color: "#fff" },
  statLabel: { fontSize: 12, fontFamily: "Poppins_400Regular", color: "rgba(255,255,255,0.7)" },
  statDivider: { width: 1, height: 24, backgroundColor: "rgba(255,255,255,0.2)" },
  tabContainer: { flexDirection: "row", paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: "rgba(0,0,0,0.05)" },
  tab: { flex: 1, paddingVertical: 18, alignItems: "center", borderBottomWidth: 3, borderBottomColor: "transparent" },
  tabText: { fontSize: 14, fontFamily: "Poppins_700Bold" },
  tabBadge: { position: "absolute", top: 12, right: 12, width: 8, height: 8, borderRadius: 4 },
  content: { padding: 16 },
  missingInfoCard: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 12 },
  missingInfoTitle: { fontSize: 12, fontFamily: "Poppins_700Bold" },
  missingInfoSub: { fontSize: 11, fontFamily: "Poppins_500Medium", marginTop: 2 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  gridItem: { width: "48%", marginBottom: 10 },
  listingActionRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 14, marginTop: 4 },
  listingActionBtn: { paddingVertical: 6, paddingHorizontal: 4 },
  list: { gap: 14 },
  empty: { textAlign: "center", paddingVertical: 40, fontFamily: "Poppins_400Regular" },
  orderCard: { padding: 16, borderRadius: 20, elevation: 3 },
  orderHead: { flexDirection: "row", justifyContent: "space-between", marginBottom: 10 },
  orderId: { fontSize: 14, fontFamily: "Poppins_700Bold" },
  statusTag: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  statusText: { fontSize: 11, fontFamily: "Poppins_700Bold" },
  orderItem: { fontSize: 13, fontFamily: "Poppins_400Regular", marginBottom: 4 },
  orderFloor: { flexDirection: "row", justifyContent: "space-between", marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: "rgba(0,0,0,0.05)" },
  orderTotal: { fontSize: 14, fontFamily: "Poppins_700Bold" },
  orderDateRow: { flexDirection: "row", alignItems: "center", gap: 2 },
  orderDate: { fontSize: 12 },
  chatCard: { flexDirection: "row", alignItems: "center", padding: 14, borderRadius: 20, elevation: 3, gap: 14 },
  emptyChat: { alignItems: "center", paddingTop: 48, gap: 12, paddingHorizontal: 32 },
  emptyChatTitle: { fontSize: 16, fontFamily: "Poppins_700Bold", textAlign: "center" },
  emptyChatSub: { fontSize: 13, fontFamily: "Poppins_400Regular", textAlign: "center", lineHeight: 19 },
  sectionLabel: { fontSize: 12, fontFamily: "Poppins_500Medium", paddingHorizontal: 4, marginBottom: 8 },
  chatBookRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 },
  chatAvatar: { width: 50, height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center" },
  chatAvatarImage: { width: 50, height: 50, borderRadius: 25, backgroundColor: "#E5E7EB" },
  chatAvatarText: { color: "#fff", fontSize: 20, fontFamily: "Poppins_700Bold" },
  chatHeaderRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 2 },
  chatName: { fontSize: 15, fontFamily: "Poppins_700Bold" },
  chatTime: { fontSize: 10 },
  chatMsg: { fontSize: 13, fontFamily: "Poppins_400Regular", marginBottom: 4 },
  chatBook: { fontSize: 11, fontFamily: "Poppins_600SemiBold" },
  unreadBadge: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  unreadText: { color: "#fff", fontSize: 10, fontFamily: "Poppins_700Bold" },
  editFab: { position: "absolute", right: 25, bottom: 100, width: 60, height: 60, borderRadius: 30, elevation: 8, alignItems: "center", justifyContent: "center" },
  fabBtn: { width: "100%", height: "100%", alignItems: "center", justifyContent: "center" },
});
