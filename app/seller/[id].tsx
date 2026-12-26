import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Platform,
  Modal,
  TextInput,
  ActivityIndicator,
} from "react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, router, useFocusEffect } from "expo-router";
import { safeBack } from "@/lib/navigation";
import { useResponsive, centeredContent } from "@/lib/responsive";
import { LinearGradient } from "expo-linear-gradient";
import { useBooksState, useChatsState, useSessionState } from "@/context/AppContext";
import { BookCard } from "@/components/BookCard";
import { ShimmerSellerReviews } from "@/components/Shimmer";
import { useMUI } from "@/components/MaterialUI";
import { getSellerReviews, submitReport, submitSellerReview } from "@/lib/supabase-data";

type SellerReview = {
  id: string;
  reviewerId: string;
  rating: number;
  comment: string;
  reviewerName: string;
  createdAt: string;
};

function mapReview(raw: Record<string, unknown>): SellerReview {
  return {
    id: String(raw.id || ""),
    reviewerId: String(raw.reviewer_id || ""),
    rating: Number(raw.rating || 0),
    comment: String(raw.comment || ""),
    reviewerName: String(raw.reviewer_name || "User"),
    createdAt: String(raw.created_at || new Date().toISOString()),
  };
}

export default function SellerProfileScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { books, setCatalogActive } = useBooksState();
  const { startChat } = useChatsState();
  const { colors, profile } = useSessionState();
  const r = useResponsive();

  // Seller page shows that seller's listings (filtered from the shared catalog), so it joins the
  // focus-gated catalog poll; when blurred only realtime keeps it current.
  useFocusEffect(
    useCallback(() => {
      setCatalogActive?.(true);
      return () => setCatalogActive?.(false);
    }, [setCatalogActive])
  );
  const { showToast, showAlert } = useMUI();
  const topInset = Platform.OS === "web" ? 67 : insets.top;
  const bottomInset = Platform.OS === "web" ? 34 : insets.bottom;

  const [reviews, setReviews] = useState<SellerReview[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(false);
  const [feedbackVisible, setFeedbackVisible] = useState(false);
  const [reviewComment, setReviewComment] = useState("");
  // The star row used to be decorative and every review was stored as 5/5.
  const [reviewRating, setReviewRating] = useState(5);
  const [submittingReview, setSubmittingReview] = useState(false);
  const [showAllFeedback, setShowAllFeedback] = useState(false);
  const [reportVisible, setReportVisible] = useState(false);
  const [reportType, setReportType] = useState("suspicious_listing");
  const [reportDescription, setReportDescription] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);
  const isOwnSeller =
    id === profile.id ||
    id === profile.userId ||
    id === profile.phone;

  const sellerInfo = useMemo(() => {
    const book = books.find((b) => b.sellerPhone === id);
    if (!book) return null;
    return {
      name: book.sellerName,
      phone: book.sellerPhone,
      location: book.sellerLocation,
      avatar: book.sellerAvatar,
    };
  }, [id, books]);

  const sellerBooks = useMemo(() => books.filter((b) => b.sellerPhone === id && !b.isSold), [id, books]);
  const soldBooks = useMemo(() => books.filter((b) => b.sellerPhone === id && b.isSold), [id, books]);
  const myReview = useMemo(
    () => reviews.find((item) => item.reviewerId === profile.id),
    [reviews, profile.id],
  );

  useEffect(() => {
    if (!isOwnSeller) return;
    router.replace({ pathname: "/profile", params: { tab: "listings" } });
  }, [isOwnSeller]);

  useEffect(() => {
    let active = true;
    async function loadReviews() {
      if (!id || isOwnSeller) return;
      setLoadingReviews(true);
      try {
        const response = await getSellerReviews(id);
        if (!active) return;
        setReviews((response.reviews || []).map((item) => mapReview(item as Record<string, unknown>)));
      } catch {
        if (active) setReviews([]);
      } finally {
        if (active) setLoadingReviews(false);
      }
    }
    loadReviews();
    return () => {
      active = false;
    };
  }, [id, isOwnSeller]);

  const averageRating = useMemo(() => {
    if (!reviews.length) return 0;
    const total = reviews.reduce((sum, review) => sum + review.rating, 0);
    return Math.round((total / reviews.length) * 10) / 10;
  }, [reviews]);
  const visibleReviews = useMemo(
    () => (showAllFeedback ? reviews : reviews.slice(0, 5)),
    [reviews, showAllFeedback],
  );

  if (isOwnSeller) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]} />
    );
  }

  if (!sellerInfo) {
    return (
      <View style={[styles.notFound, { paddingTop: topInset, backgroundColor: colors.background }]}>
        <Ionicons name="person-outline" size={56} color={colors.border} />
        <Text style={[styles.notFoundText, { color: colors.textSecondary }]}>Seller not found</Text>
        <Pressable style={[styles.backBtnAlt, { backgroundColor: colors.primary }]} onPress={() => safeBack()}>
          <Text style={styles.backBtnText}>Go Back</Text>
        </Pressable>
      </View>
    );
  }

  async function handleChat() {
    if (!sellerInfo) return;
    const refBook = sellerBooks[0] || soldBooks[0];
    if (!refBook) return;
    try {
      const chatThread = await startChat(refBook.id, sellerInfo.phone, sellerInfo.name);
      router.push({ pathname: "/chat/[id]", params: { id: chatThread.id } });
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "Could not open the chat. Please try again.",
        "error",
      );
    }
  }

  async function handleSubmitReview() {
    if (!id) return;

    setSubmittingReview(true);
    try {
      const safeRating = Math.min(5, Math.max(1, Math.round(reviewRating)));
      await submitSellerReview({
        userId: id,
        bookId: sellerBooks[0]?.id || soldBooks[0]?.id,
        rating: safeRating,
        comment: reviewComment.trim(),
      });

      const response = await getSellerReviews(id);
      setReviews((response.reviews || []).map((item) => mapReview(item as Record<string, unknown>)));

      setFeedbackVisible(false);
      setReviewComment("");
      showToast(myReview ? "Feedback updated." : "Feedback submitted.", "success", 2200, "Thank You");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not submit review.";
      showAlert({ title: "Review Failed", message, type: "error", confirmText: "OK" });
    } finally {
      setSubmittingReview(false);
    }
  }

  async function handleSubmitReport() {
    if (!id) return;
    if (!reportDescription.trim()) {
      showAlert({ title: "Details Required", message: "Please describe the issue before submitting.", type: "warning", confirmText: "OK" });
      return;
    }
    setSubmittingReport(true);
    try {
      await submitReport({
        reportedUserId: id,
        reportType,
        description: reportDescription.trim(),
      });
      setReportVisible(false);
      setReportDescription("");
      setReportType("suspicious_listing");
      showToast("Report submitted. Our team will review this seller.", "success", 2400, "Report Sent");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not submit report.";
      showAlert({ title: "Report Failed", message, type: "error", confirmText: "OK" });
    } finally {
      setSubmittingReport(false);
    }
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}> 
        <ScrollView contentContainerStyle={{ paddingBottom: bottomInset + 20, ...centeredContent(r.width) }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <LinearGradient
          colors={[colors.gradient1, colors.gradient2]}
          style={[styles.header, { paddingTop: topInset + 20 }]}
        >
          <Pressable style={styles.backBtn} onPress={() => safeBack()}>
            <Ionicons name="arrow-back" size={24} color="#fff" />
          </Pressable>

          <View style={styles.profileInfo}>
            <View style={[styles.avatar, { backgroundColor: colors.card }]}>
              {sellerInfo.avatar ? (
                <Image source={{ uri: sellerInfo.avatar }} style={styles.avatarImg} contentFit="cover" cachePolicy="memory-disk" />
              ) : (
                <Text style={[styles.avatarText, { color: colors.primary }]}>{sellerInfo.name.charAt(0)}</Text>
              )}
            </View>
            <Text style={styles.name}>{sellerInfo.name}</Text>
            <View style={styles.metaRow}>
              <Ionicons name="location" size={14} color="rgba(255,255,255,0.8)" />
              <Text style={styles.metaText}>{sellerInfo.location}</Text>
            </View>
            <View style={styles.statsRow}>
              <View style={styles.stat}>
                <Text style={styles.statValue}>{sellerBooks.length}</Text>
                <Text style={styles.statLabel}>Active</Text>
              </View>
              <View style={styles.statDivider} />
              <View style={styles.stat}>
                <Text style={styles.statValue}>{soldBooks.length}</Text>
                <Text style={styles.statLabel}>Sold</Text>
              </View>
              <View style={styles.statDivider} />
              <View style={styles.stat}>
                <Text style={styles.statValue}>{averageRating > 0 ? averageRating.toFixed(1) : "-"}</Text>
                <Text style={styles.statLabel}>Rating</Text>
              </View>
            </View>
          </View>
        </LinearGradient>

        <View style={styles.content}>
          <View style={styles.actionRow}>
            {!isOwnSeller && (
              <Pressable
                style={({ pressed }) => [styles.chatBtn, { backgroundColor: colors.primary, opacity: pressed ? 0.9 : 1 }]}
                onPress={handleChat}
              >
                <Ionicons name="chatbubble-ellipses" size={20} color="#fff" />
                <Text style={styles.chatBtnText}>Chat with Seller</Text>
              </Pressable>
            )}
            <View style={styles.feedbackReportRow}>
              <Pressable
                style={({ pressed }) => [styles.feedbackBtn, { borderColor: colors.primary, opacity: pressed ? 0.85 : 1 }]}
                onPress={() => {
                  // Seed the sheet with the existing review so editing shows (and keeps) its rating.
                  setReviewComment(myReview?.comment || "");
                  setReviewRating(
                    myReview?.rating && myReview.rating >= 1
                      ? Math.min(5, Math.round(myReview.rating))
                      : 5,
                  );
                  setFeedbackVisible(true);
                }}
              >
                <Ionicons name="star-outline" size={18} color={colors.primary} />
                <Text style={[styles.feedbackBtnText, { color: colors.primary }]}>{myReview ? "Edit Feedback" : "Give Feedback"}</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.reportBtn, { borderColor: colors.error, opacity: pressed ? 0.85 : 1 }]}
                onPress={() => setReportVisible(true)}
              >
                <Ionicons name="flag-outline" size={18} color={colors.error} />
                <Text style={[styles.reportBtnText, { color: colors.error }]}>Report Seller</Text>
              </Pressable>
            </View>
          </View>

          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Books by {sellerInfo.name}</Text>

          <View style={styles.booksGrid}>
            {sellerBooks.map((book) => (
              <View key={book.id} style={styles.bookCardWrap}>
                <BookCard book={book} fullWidth colors={colors} />
              </View>
            ))}
          </View>

          {soldBooks.length > 0 && (
            <>
              <Text style={[styles.sectionTitle, { color: colors.textSecondary, marginTop: 20 }]}>Partially Sold</Text>
              <View style={styles.booksGrid}>
                {soldBooks.map((book) => (
                  <View key={book.id} style={[styles.bookCardWrap, { opacity: 0.6 }]}>
                    <BookCard book={book} fullWidth colors={colors} />
                  </View>
                ))}
              </View>
            </>
          )}

          <View style={styles.reviewsWrap}>
            <Text style={[styles.reviewInfoText, { color: colors.textSecondary }]}>Feedback from buyers shown on this profile</Text>
            <View style={styles.reviewHead}>
              <Text style={[styles.sectionTitle, { color: colors.textPrimary, marginBottom: 0 }]}>Seller Feedback</Text>
              <Text style={[styles.reviewCount, { color: colors.textSecondary }]}>{reviews.length} reviews</Text>
            </View>

            {loadingReviews ? (
              <View style={styles.reviewLoading}>
                <ShimmerSellerReviews count={3} colors={colors} />
              </View>
            ) : reviews.length === 0 ? (
              <View style={[styles.reviewEmpty, { borderColor: colors.border, backgroundColor: colors.card }]}>
                <Text style={{ color: colors.textSecondary }}>No reviews yet. Be the first to rate this seller.</Text>
              </View>
            ) : (
              <View style={styles.reviewList}>
                {visibleReviews.map((review) => (
                  <View key={review.id} style={[styles.reviewCard, { borderColor: colors.border, backgroundColor: colors.card }]}> 
                    <View style={styles.reviewTop}>
                      <Text style={[styles.reviewName, { color: colors.textPrimary }]}>{review.reviewerName}</Text>
                      <View style={styles.reviewStars}>
                        {[1, 2, 3, 4, 5].map((star) => (
                          <Ionicons
                            key={`${review.id}-star-${star}`}
                            name={star <= review.rating ? "star" : "star-outline"}
                            size={12}
                            color={star <= review.rating ? "#F59E0B" : colors.textTertiary}
                          />
                        ))}
                      </View>
                    </View>
                    {!!review.comment && (
                      <Text style={[styles.reviewComment, { color: colors.textSecondary }]}>{review.comment}</Text>
                    )}
                  </View>
                ))}
                {reviews.length > 5 && (
                  <Pressable
                    onPress={() => setShowAllFeedback((prev) => !prev)}
                    style={({ pressed }) => [{ opacity: pressed ? 0.8 : 1 }, styles.seeMoreFeedbackBtn]}
                  >
                    <Text style={[styles.seeMoreFeedbackText, { color: colors.primary }]}>
                      {showAllFeedback ? "See less feedback" : "See more feedback"}
                    </Text>
                  </Pressable>
                )}
              </View>
            )}
          </View>

          {sellerBooks.length === 0 && soldBooks.length === 0 && (
            <View style={styles.empty}>
              <Text style={{ color: colors.textTertiary }}>No books listed by this seller.</Text>
            </View>
          )}
        </View>
      </ScrollView>

      <Modal visible={feedbackVisible} transparent animationType="fade" onRequestClose={() => setFeedbackVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: colors.background }]}> 
            <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>{myReview ? "Edit Your Feedback" : "Rate This Seller"}</Text>
            <Text style={[styles.modalSub, { color: colors.textSecondary }]}>Tap a star to rate this seller.</Text>

            <View style={styles.modalStars}>
              {[1, 2, 3, 4, 5].map((star) => (
                <Pressable
                  key={`modal-star-${star}`}
                  style={{ padding: 4 }}
                  onPress={() => setReviewRating(star)}
                  disabled={submittingReview}
                  accessibilityRole="button"
                  accessibilityLabel={`Rate ${star} out of 5`}
                  accessibilityState={{ selected: star === reviewRating }}
                >
                  <Ionicons
                    name={star <= reviewRating ? "star" : "star-outline"}
                    size={32}
                    color="#F59E0B"
                  />
                </Pressable>
              ))}
            </View>

            <TextInput
              style={[styles.modalInput, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.inputBg }]}
              placeholder="Write feedback (optional)"
              placeholderTextColor={colors.textTertiary}
              multiline
              value={reviewComment}
              onChangeText={setReviewComment}
            />

            <View style={styles.modalActions}>
              <Pressable
                style={[styles.modalBtn, { borderColor: colors.border }]}
                onPress={() => setFeedbackVisible(false)}
                disabled={submittingReview}
              >
                <Text style={[styles.modalBtnText, { color: colors.textSecondary }]}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.modalBtn, { backgroundColor: colors.primary, borderColor: colors.primary }]}
                onPress={handleSubmitReview}
                disabled={submittingReview}
              >
                {submittingReview ? <ActivityIndicator color="#fff" /> : <Text style={[styles.modalBtnText, { color: "#fff" }]}>{myReview ? "Update" : "Submit"}</Text>}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={reportVisible} transparent animationType="fade" onRequestClose={() => setReportVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: colors.background }]}>
            <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>Report Seller</Text>
            <Text style={[styles.modalSub, { color: colors.textSecondary }]}>Tell us what happened so we can review and take action.</Text>

            <View style={styles.reportTypeRow}>
              {[
                { key: "suspicious_listing", label: "Suspicious Listing" },
                { key: "scam", label: "Scam/Fraud" },
                { key: "abuse", label: "Abusive Behavior" },
              ].map((type) => (
                <Pressable
                  key={type.key}
                  onPress={() => setReportType(type.key)}
                  style={[
                    styles.reportTypeBtn,
                    {
                      borderColor: reportType === type.key ? colors.error : colors.border,
                      backgroundColor: reportType === type.key ? colors.error + "12" : colors.inputBg,
                    },
                  ]}
                >
                  <Text style={{ color: reportType === type.key ? colors.error : colors.textSecondary, fontFamily: "Poppins_600SemiBold", fontSize: 11 }}>
                    {type.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            <TextInput
              style={[styles.modalInput, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.inputBg }]}
              placeholder="Describe the issue..."
              placeholderTextColor={colors.textTertiary}
              multiline
              value={reportDescription}
              onChangeText={setReportDescription}
            />

            <View style={styles.modalActions}>
              <Pressable
                style={[styles.modalBtn, { borderColor: colors.border }]}
                onPress={() => setReportVisible(false)}
                disabled={submittingReport}
              >
                <Text style={[styles.modalBtnText, { color: colors.textSecondary }]}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.modalBtn, { backgroundColor: colors.error, borderColor: colors.error }]}
                onPress={handleSubmitReport}
                disabled={submittingReport}
              >
                {submittingReport ? <ActivityIndicator color="#fff" /> : <Text style={[styles.modalBtnText, { color: "#fff" }]}>Submit Report</Text>}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingBottom: 40, alignItems: "center", borderBottomLeftRadius: 30, borderBottomRightRadius: 30 },
  backBtn: { position: "absolute", left: 16, top: 50, zIndex: 10 },
  profileInfo: { alignItems: "center", gap: 8 },
  avatar: {
    width: 90,
    height: 90,
    borderRadius: 45,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 5,
  },
  avatarImg: { width: "100%", height: "100%", borderRadius: 45 },
  avatarText: { fontSize: 40, fontFamily: "Poppins_700Bold" },
  name: { fontSize: 22, fontFamily: "Poppins_700Bold", color: "#fff", marginTop: 10 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  metaText: { fontSize: 14, fontFamily: "Poppins_400Regular", color: "rgba(255,255,255,0.8)" },
  statsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 20,
    marginTop: 20,
    backgroundColor: "rgba(255,255,255,0.15)",
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 20,
  },
  stat: { alignItems: "center" },
  statValue: { fontSize: 18, fontFamily: "Poppins_700Bold", color: "#fff" },
  statLabel: { fontSize: 11, fontFamily: "Poppins_400Regular", color: "rgba(255,255,255,0.8)" },
  statDivider: { width: 1, height: 20, backgroundColor: "rgba(255,255,255,0.2)" },
  content: { padding: 20 },
  actionRow: { marginBottom: 20, gap: 10 },
  feedbackReportRow: { flexDirection: "row", gap: 10 },
  chatBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 16,
    borderRadius: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 3,
  },
  chatBtnText: { fontSize: 16, fontFamily: "Poppins_700Bold", color: "#fff" },
  feedbackBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 13,
    borderRadius: 14,
    borderWidth: 1.2,
  },
  feedbackBtnText: { fontSize: 14, fontFamily: "Poppins_700Bold" },
  reportBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 13,
    borderRadius: 14,
    borderWidth: 1.2,
  },
  reportBtnText: { fontSize: 14, fontFamily: "Poppins_700Bold" },
  sectionTitle: { fontSize: 18, fontFamily: "Poppins_700Bold", marginBottom: 16 },
  booksGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  bookCardWrap: { width: "48%" },
  reviewsWrap: { marginTop: 22 },
  reviewInfoText: { fontSize: 12, fontFamily: "Poppins_500Medium", marginBottom: 8 },
  reviewHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 },
  reviewCount: { fontSize: 12, fontFamily: "Poppins_500Medium" },
  reviewLoading: { paddingVertical: 18, alignItems: "center" },
  reviewEmpty: { borderWidth: 1, borderRadius: 12, padding: 14 },
  reviewList: { gap: 10 },
  seeMoreFeedbackBtn: { alignItems: "center", paddingVertical: 4 },
  seeMoreFeedbackText: { fontSize: 13, fontFamily: "Poppins_600SemiBold" },
  reviewCard: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 6 },
  reviewTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  reviewName: { fontSize: 13, fontFamily: "Poppins_700Bold" },
  reviewStars: { flexDirection: "row", gap: 2 },
  reviewComment: { fontSize: 13, fontFamily: "Poppins_400Regular", lineHeight: 18 },
  empty: { padding: 40, alignItems: "center" },
  notFound: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  notFoundText: { fontSize: 18, fontFamily: "Poppins_600SemiBold" },
  backBtnAlt: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: 12 },
  backBtnText: { fontSize: 14, fontFamily: "Poppins_600SemiBold", color: "#fff" },
  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", padding: 20 },
  modalCard: { borderRadius: 18, padding: 18 },
  modalTitle: { fontSize: 18, fontFamily: "Poppins_700Bold" },
  modalSub: { fontSize: 13, fontFamily: "Poppins_400Regular", marginTop: 4 },
  modalStars: { flexDirection: "row", justifyContent: "center", marginVertical: 14, gap: 4 },
  modalInput: {
    minHeight: 90,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    textAlignVertical: "top",
    fontSize: 14,
    fontFamily: "Poppins_400Regular",
  },
  modalActions: { flexDirection: "row", gap: 10, marginTop: 14 },
  reportTypeRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12, marginBottom: 12 },
  reportTypeBtn: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  modalBtn: { flex: 1, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center", paddingVertical: 12 },
  modalBtnText: { fontSize: 14, fontFamily: "Poppins_700Bold" },
});
