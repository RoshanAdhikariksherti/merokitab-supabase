import React, { useEffect, useRef, useState } from "react";
import {
  View, Text, StyleSheet, ScrollView, Pressable, Platform, TextInput, Modal, Linking, ActivityIndicator, useWindowDimensions,
} from "react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, router } from "expo-router";
import { safeBack } from "@/lib/navigation";
import { useResponsive, centeredContent } from "@/lib/responsive";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { useBooksState, useCartState, useChatsState, useSessionState } from "@/context/AppContext";
import { useMUI } from "@/components/MaterialUI";
import { formatBookPriceLabel } from "@/lib/book-price";
import { recordInterestSignal } from "@/lib/discovery";
import { resolveSoftcopyPlan } from "@/lib/softcopy-access";
import { optimizeImageForUpload, optimizePdfForUpload } from "@/lib/media-optimizer";
import { runRewardedAd } from "@/lib/ads-util";
import { getSimilarBooks, getSoftcopyDownloadUrl, getSoftcopyPreviewUrl } from "@/lib/supabase-data";
import { BookCard } from "@/components/BookCard";
import { ShimmerBookDetail } from "@/components/Shimmer";
import {
  isPremiumFeatureActive,
  PREMIUM_FEATURE_DURATIONS_MS,
  unlockPremiumFeature,
} from "@/lib/premium-features";

const CONDITION_COLOR: Record<string, string> = {
  "Like New": "#2E7D32", "Good": "#1565C0", "Fair": "#E65100", "Used": "#6B6B6B",
};
const EDITABLE_CONDITIONS = ["Like New", "Good", "Fair", "Used"] as const;
const MAX_PDF_UPLOAD_BYTES = 5 * 1024 * 1024;

export default function BookDetailScreen() {
  const { id, edit } = useLocalSearchParams<{ id: string; edit?: string }>();
  const insets = useSafeAreaInsets();
  const { books, booksLoading, updateBook, toggleFavorite, isFavorite } = useBooksState();
  const { cart, addToCart } = useCartState();
  const { startChat } = useChatsState();
  const { colors, profile, isLoggedIn } = useSessionState();
  const r = useResponsive();
  const { showWarning, showSuccess, showToast } = useMUI();
  const [adding, setAdding] = useState(false);
  const [showFullDescription, setShowFullDescription] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [freePdfUnlocked, setFreePdfUnlocked] = useState(false);
  const [autoEditHandled, setAutoEditHandled] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [pickingEditImage, setPickingEditImage] = useState(false);
  const [pickingEditPdf, setPickingEditPdf] = useState(false);
  const [editDraft, setEditDraft] = useState({
    title: "",
    author: "",
    price: "",
    description: "",
    condition: "Good",
    imageUri: "",
    pdfUri: "",
  });
  const [similarBooks, setSimilarBooks] = useState<any[]>([]);
  const topInset = Platform.OS === "web" ? 67 : insets.top;
  const bottomInset = Platform.OS === "web" ? 34 : insets.bottom;

  // Responsive footer: the action bar adapts to the actual viewport width so the
  // Chat / Add to Cart / Buy Now labels never overflow or wrap on small phones.
  const { width: winWidth } = useWindowDimensions();
  const compact = winWidth < 380;
  const veryCompact = winWidth < 340;

  const book = books.find(b => b.id === id);
  const preIsOwnListing = Boolean(
    book &&
    (book.sellerPhone === profile.id ||
      book.sellerPhone === profile.userId ||
      book.sellerPhone === profile.phone),
  );

  useEffect(() => {
    setAutoEditHandled(false);
  }, [id]);

  // Behaviour signal: opening a listing teaches the recommender which categories/topics to favour.
  // Only the category and title words leave the screen — no personal data is stored.
  const recordedViewRef = useRef<string | null>(null);
  useEffect(() => {
    if (!book || recordedViewRef.current === book.id) return;
    recordedViewRef.current = book.id;
    void recordInterestSignal({
      categories: [book.category, ...(book.categories || [])],
      keywords: [book.title],
      weight: 1,
    });
  }, [book]);

  useEffect(() => {
    let active = true;
    if (id) {
      getSimilarBooks(id, 8)
        .then(res => {
          if (active && res.books) setSimilarBooks(res.books);
        })
        .catch(() => {
          // Non-blocking similar books fetch - fallback silently
        });
    }
    return () => {
      active = false;
    };
  }, [id]);

  useEffect(() => {
    if (edit === "1" && preIsOwnListing && !autoEditHandled && book) {
      void openEditListing();
      setAutoEditHandled(true);
    }
  }, [edit, preIsOwnListing, autoEditHandled, book, openEditListing]);

  useEffect(() => {
    let active = true;
    void (async () => {
      if (!book || !book.isSoftcopy || Number(book.price) > 1) {
        if (active) setFreePdfUnlocked(false);
        return;
      }
      const unlocked = await isPremiumFeatureActive("free_pdf_unlock");
      if (active) setFreePdfUnlocked(unlocked);
    })();
    return () => {
      active = false;
    };
  }, [book, book?.id, book?.isSoftcopy, book?.price]);

  if (!book) {
    if (booksLoading) {
      return (
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          <ShimmerBookDetail topInset={topInset} colors={colors} />
        </View>
      );
    }
    return (
      <View style={[styles.notFound, { paddingTop: topInset, backgroundColor: colors.background }]}>
        <Ionicons name="book-outline" size={56} color={colors.border} />
        <Text style={[styles.notFoundText, { color: colors.textSecondary }]}>Book not found</Text>
        <Pressable style={[styles.backBtnAlt, { backgroundColor: colors.primary }]} onPress={() => safeBack()}>
          <Text style={styles.backBtnText}>Go Back</Text>
        </Pressable>
      </View>
    );
  }

  const currentBook = book;
  const isOwnListing =
    currentBook.sellerPhone === profile.id ||
    currentBook.sellerPhone === profile.userId ||
    currentBook.sellerPhone === profile.phone;
  const displayAuthor = currentBook.sellerName;
  const descPreviewLength = Math.max(120, Math.floor((currentBook.description || "").length * 0.3));
  const isLongDescription = (currentBook.description || "").length > descPreviewLength;
  const descriptionText = showFullDescription || !isLongDescription
    ? currentBook.description
    : `${(currentBook.description || "").slice(0, descPreviewLength).trim()}...`;

  const inCart = cart.some(c => c.bookId === currentBook.id);
  const discount =
    currentBook.originalPrice > 0
      ? Math.max(
        0,
        Math.round(
          ((currentBook.originalPrice - currentBook.price) /
            currentBook.originalPrice) *
          100,
        ),
      )
      : 0;
  const isFreeSoftcopy = Boolean(currentBook.isSoftcopy && Number(currentBook.price) <= 1);
  const displayBookPrice = formatBookPriceLabel(currentBook.price, currentBook.isSoftcopy);

  async function handleBuyNow() {
    // Login check disabled — allow guest buy flow.
    if (currentBook.isSold) return;
    showWarning(
      "Purchase Warning",
      "Verify book details and seller info before purchase.",
      async () => {
        setAdding(true);
        try {
          if (!inCart) {
            await addToCart(currentBook.id);
          }
          if (Platform.OS !== "web") await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          router.push("/checkout");
        } catch (error) {
          const message = error instanceof Error ? error.message : "Unable to add this listing to cart.";
          showWarning("Cart Update", message);
        } finally {
          setAdding(false);
        }
      }
    );
  }

  async function handleAddToCart() {
    // Login check disabled — allow guest add-to-cart.
    if (currentBook.isSold) return;
    showWarning(
      "Purchase Warning",
      "Verify book details and seller info before purchase.",
      async () => {
        setAdding(true);
        try {
          await addToCart(currentBook.id);
          if (Platform.OS !== "web") await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          showSuccess(
            "Added to Cart!",
            `${currentBook.title} has been added to your cart.`,
            () => router.push("/cart")
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : "Unable to add this listing to cart.";
          showWarning("Cart Update", message);
        } finally {
          setAdding(false);
        }
      }
    );
  }

  async function handleStartChat() {
    // Login check disabled — allow guest chat.
    if (isOwnListing) return;
    try {
      // Navigate directly to the dedicated chat screen.
      const chatThread = await startChat(currentBook.id, currentBook.sellerPhone, currentBook.sellerName);
      router.push({ pathname: "/chat/[id]", params: { id: chatThread.id } });
    } catch (error) {
      // Previously an offline/failed request surfaced as an unhandled rejection and a dead button.
      showToast(
        error instanceof Error ? error.message : "Could not open the chat. Please try again.",
        "error",
      );
    }
  }

  function openEditModal() {
    setEditDraft({
      title: currentBook.title || "",
      author: currentBook.author || "",
      price: String(currentBook.price || ""),
      description: currentBook.description || "",
      condition: (EDITABLE_CONDITIONS.includes(currentBook.condition as any) ? currentBook.condition : "Good") as string,
      imageUri: currentBook.imageUri || "",
      pdfUri: currentBook.pdfUri || "",
    });
    setShowEditModal(true);
  }

  async function openEditListing() {
    if (!isOwnListing) return;
    const hasUnlock = await isPremiumFeatureActive("edit_media_unlock");
    if (!hasUnlock) {
      const unlocked = await unlockEditMediaViaAd();
      if (!unlocked) return;
    }
    openEditModal();
  }

  async function ensureMediaUpdateUnlocked(mediaType: "image" | "pdf"): Promise<boolean> {
    const hasUnlock = await isPremiumFeatureActive("edit_media_unlock");
    if (hasUnlock) return true;
    return unlockEditMediaViaAd(mediaType);
  }

  async function unlockEditMediaViaAd(mediaType?: "image" | "pdf"): Promise<boolean> {
    const result = await runRewardedAd();
    if (result === true) {
      await unlockPremiumFeature("edit_media_unlock", PREMIUM_FEATURE_DURATIONS_MS.edit_media_unlock);
      showToast(
        mediaType
          ? `${mediaType.toUpperCase()} update unlocked for 24 hours.`
          : "Editing unlocked for 24 hours.",
        "success",
      );
      return true;
    }
    if (result === "SDK_MISSING") {
      showWarning("AdMob Unavailable", "Rewarded ads are unavailable in this build. Please use a development build.");
      return false;
    }
    if (result === "TIMEOUT") {
      showWarning("Ad Timeout", "Ad loading took too long. Please try again.");
      return false;
    }
    showWarning("Ad Failed", "Could not load reward video right now. Please try again.");
    return false;
  }

  async function handlePickEditImage(skipUnlockCheck = false) {
    if (currentBook.isSoftcopy) return;
    if (!skipUnlockCheck) {
      const allowed = await ensureMediaUpdateUnlocked("image");
      if (!allowed) return;
    }
    setPickingEditImage(true);
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (permission.status !== "granted") {
        showWarning("Permission Needed", "Please allow photo library access to update book image.");
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [3, 4],
        quality: 0.75,
      });
      if (result.canceled || !result.assets?.length) return;
      const asset = result.assets[0];
      const optimizedImage = await optimizeImageForUpload({
        uri: asset.uri,
        originalSize: asset.fileSize,
        maxWidth: 800,
        compress: 0.7,
        name: asset.fileName || `book-update-${Date.now()}.jpg`,
      });
      setEditDraft((prev) => ({ ...prev, imageUri: optimizedImage.uri }));
      showToast(
        `Book image optimized: ${(optimizedImage.originalSize / 1024).toFixed(0)}KB -> ${(optimizedImage.compressedSize / 1024).toFixed(0)}KB`,
        "info",
      );
    } finally {
      setPickingEditImage(false);
    }
  }

  async function handlePickEditPdf(skipUnlockCheck = false) {
    if (!currentBook.isSoftcopy) return;
    if (!skipUnlockCheck) {
      const allowed = await ensureMediaUpdateUnlocked("pdf");
      if (!allowed) return;
    }
    setPickingEditPdf(true);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: "application/pdf",
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets?.length) return;
      const asset = result.assets[0];
      const optimizedPdf = await optimizePdfForUpload({
        uri: asset.uri,
        name: asset.name || `book-update-${Date.now()}.pdf`,
      });
      if (optimizedPdf.compressedSize > MAX_PDF_UPLOAD_BYTES) {
        showWarning("PDF Too Large", "PDF must be 5MB or smaller after optimization.");
        return;
      }
      setEditDraft((prev) => ({ ...prev, pdfUri: optimizedPdf.uri }));
      showToast(
        `PDF optimized: ${(optimizedPdf.originalSize / 1024 / 1024).toFixed(2)}MB -> ${(optimizedPdf.compressedSize / 1024 / 1024).toFixed(2)}MB`,
        "info",
      );
    } finally {
      setPickingEditPdf(false);
    }
  }

  async function handleSaveEditListing() {
    const title = editDraft.title.trim();
    const description = editDraft.description.trim();
    const parsedPrice = Number.parseInt(editDraft.price, 10);
    const minAllowedPrice = currentBook.isSoftcopy ? 1 : 1;
    const effectivePrice = isFreeSoftcopy ? 1 : parsedPrice;

    if (title.length < 2) {
      showWarning("Invalid Title", "Book title must be at least 2 characters.");
      return;
    }
    if (!Number.isFinite(effectivePrice) || effectivePrice < minAllowedPrice) {
      showWarning("Invalid Price", currentBook.isSoftcopy ? "Softcopy price must be at least 1." : "Price must be greater than 0.");
      return;
    }
    if (!description) {
      showWarning("Missing Description", "Please add a short description.");
      return;
    }

    setSavingEdit(true);
    try {
      const nextImageUri = editDraft.imageUri.trim();
      const nextPdfUri = editDraft.pdfUri.trim();
      const currentImageUri = (currentBook.imageUri || "").trim();
      const currentPdfUri = (currentBook.pdfUri || "").trim();
      const changedImageUri = nextImageUri && nextImageUri !== currentImageUri ? nextImageUri : undefined;
      const changedPdfUri = nextPdfUri && nextPdfUri !== currentPdfUri ? nextPdfUri : undefined;

      await updateBook(currentBook.id, {
        title,
        author: editDraft.author.trim() || "",
        price: effectivePrice,
        description,
        condition: (currentBook.isSoftcopy ? currentBook.condition : editDraft.condition) as any,
        imageUri: currentBook.isSoftcopy ? undefined : changedImageUri,
        pdfUri: currentBook.isSoftcopy ? changedPdfUri : undefined,
      });
      setShowEditModal(false);
      showSuccess("Listing Updated", "Your book details have been updated.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to update this listing.";
      showWarning("Update Failed", message);
    } finally {
      setSavingEdit(false);
    }
  }

  function resolvePdfUrl(rawUri: string) {
    const value = String(rawUri || "").trim();
    if (!value) return "";
    // books.pdf_url is seller-controlled, and this is the fallback for a row that predates the
    // signed-grant flow. Only a web URL is accepted: handing Linking.openURL a `file:` or
    // `content:` value from the database would let a seller aim the app at a local resource.
    if (/^https?:\/\//i.test(value)) {
      return value;
    }

    return "";
  }

  function requireSignIn(action: string): boolean {
    if (isLoggedIn) return true;
    showWarning("Sign in required", `Sign in to ${action}.`);
    router.push("/login");
    return false;
  }

  /** Opens an entitlement-checked signed URL. Never receives a public bucket URL. */
  async function openSignedPdf(kind: "full" | "preview") {
    const grant =
      kind === "full"
        ? await getSoftcopyDownloadUrl(currentBook.id)
        : await getSoftcopyPreviewUrl(currentBook.id);
    if (!grant?.url) {
      throw new Error(kind === "full" ? "No downloadable copy is available for this listing." : "This listing has no preview yet.");
    }
    await Linking.openURL(grant.url);
    return grant;
  }

  /**
   * Access rules:
   *   - any PDF action requires a signed-in user,
   *   - free softcopies open the full file for any signed-in user,
   *   - paid softcopies open the full file only for the seller or a buyer with a completed order;
   *     everyone else gets the 20% preview that was generated at upload time.
   */
  async function handleUnlockFreePdf() {
    if (!isFreeSoftcopy) return;
    if (!requireSignIn("read this free softcopy")) return;

    setFreePdfUnlocked(true);
    try {
      await openSignedPdf("full");
    } catch (error) {
      // Legacy rows may still point at a public URL; only used when the signed grant fails.
      const legacyUrl = resolvePdfUrl(currentBook.pdfUri || "");
      if (legacyUrl) {
        await Linking.openURL(legacyUrl);
        return;
      }
      showWarning(
        "Download unavailable",
        error instanceof Error ? error.message : "Could not open this PDF right now.",
      );
    }
  }

  async function openPdfFile() {
    const plan = resolveSoftcopyPlan({
      isSoftcopy: Boolean(currentBook.isSoftcopy),
      isLoggedIn: Boolean(isLoggedIn),
      price: Number(currentBook.price),
    });

    if (plan === "unavailable") return;
    if (plan === "signin") {
      requireSignIn("open this PDF");
      return;
    }
    if (plan === "full") {
      await handleUnlockFreePdf();
      return;
    }

    // Paid listing: buyers and the seller get the whole file…
    try {
      await openSignedPdf("full");
      return;
    } catch {
      // …everyone else gets the 20% preview (table-of-contents style), never the full PDF.
    }

    try {
      const preview = (await openSignedPdf("preview")) as {
        previewPages?: number;
        totalPages?: number;
      };
      showToast(
        "Preview opened — " +
          (preview.previewPages && preview.totalPages
            ? preview.previewPages + " of " + preview.totalPages + " pages."
            : "first 20% of the book.") +
          " Purchase to read everything.",
        "info",
        4200,
        "Preview only",
      );
      return;
    } catch (error) {
      showWarning(
        "Preview unavailable",
        error instanceof Error
          ? error.message
          : "This listing has no preview yet. Purchase the book to read it.",
      );
    }
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
          <ScrollView contentContainerStyle={{ paddingBottom: 120 + bottomInset, ...centeredContent(r.width) }} showsVerticalScrollIndicator={false}>
        <View style={[styles.imageSection, { paddingTop: topInset, backgroundColor: colors.gradientLight }]}>
          <Pressable style={[styles.headerBack, { top: topInset + 12 }]} onPress={() => safeBack()}>
            <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
          </Pressable>
            <Pressable style={[styles.headerFavorite, { top: topInset + 12 }]} onPress={() => toggleFavorite(currentBook.id)}>
              <Ionicons name={isFavorite(currentBook.id) ? "heart" : "heart-outline"} size={22} color={isFavorite(currentBook.id) ? "#E53935" : colors.textPrimary} />
            </Pressable>
          {currentBook.imageUri ? (
            <Image source={{ uri: currentBook.imageUri }} style={styles.bookImage} contentFit="cover" cachePolicy="memory-disk" transition={150} />
          ) : (
            <View style={[styles.imageFallback, { backgroundColor: colors.gradientLight }]}>
              <Ionicons name="book" size={80} color={colors.primary} />
            </View>
          )}
          {currentBook.isSoftcopy ? (
            <View style={[styles.condBadge, { backgroundColor: "#7C3AED" }]}>
              <Text style={styles.condBadgeText}>📄 Softcopy</Text>
            </View>
          ) : (
            <View style={[styles.condBadge, { backgroundColor: CONDITION_COLOR[currentBook.condition] }]}>
              <Text style={styles.condBadgeText}>{currentBook.condition}</Text>
            </View>
          )}
          {discount > 0 && (
            <View style={[styles.discountBadge, { backgroundColor: colors.error }]}>
              <Text style={styles.discountText}>{discount}% OFF</Text>
            </View>
          )}
          {currentBook.isSold && (
            <View style={styles.soldOverlay}>
              <Text style={styles.soldOverlayText}>SOLD</Text>
            </View>
          )}
        </View>

        <View style={styles.infoSection}>
          <Text style={[styles.bookTitle, { color: colors.textPrimary }]}>{currentBook.title}</Text>
          <Text style={[styles.bookAuthor, { color: colors.textSecondary }]}>by {displayAuthor}</Text>

          <View style={styles.priceRow}>
            <Text style={[styles.price, { color: colors.primary }]}>{displayBookPrice}</Text>
            {!isFreeSoftcopy && currentBook.originalPrice > currentBook.price && (
              <Text style={[styles.originalPrice, { color: colors.textTertiary }]}>Rs. {currentBook.originalPrice}</Text>
            )}
            {!isFreeSoftcopy && discount > 0 && (
              <View style={[styles.saveBadge, { backgroundColor: colors.tag }]}>
                <Text style={[styles.saveText, { color: colors.success }]}>Save Rs. {currentBook.originalPrice - currentBook.price}</Text>
              </View>
            )}
          </View>

          {currentBook.isSoftcopy && (
            <View style={[styles.pdfSection, { backgroundColor: colors.gradientLight, borderColor: colors.border }]}>
              <View style={styles.pdfHeader}>
                <Ionicons name="document-attach" size={22} color="#7C3AED" />
                <Text style={[styles.pdfTitle, { color: colors.textPrimary }]}>PDF Softcopy</Text>
                <View style={[styles.pdfLockBadge, { backgroundColor: "#EDE9FE" }]}>
                  <Ionicons name={isFreeSoftcopy && freePdfUnlocked ? "checkmark-circle" : "lock-closed"} size={11} color="#7C3AED" />
                  <Text style={styles.pdfLockText}>
                    {isFreeSoftcopy
                      ? (freePdfUnlocked ? "Unlocked" : "Locked")
                      : "Full file locked"}
                  </Text>
                </View>
              </View>
              <Text style={[styles.pdfDesc, { color: colors.textSecondary }]}>
                {isFreeSoftcopy
                  ? "This softcopy is free. Sign in and you can read, download or print the full PDF."
                  : "Read the first 20% free. The full PDF unlocks after purchase."}
              </Text>
              {isFreeSoftcopy ? (
                <Pressable
                  style={[styles.pdfPreviewBtn, { backgroundColor: "#16A34A" }]}
                  onPress={handleUnlockFreePdf}
                >
                  <Ionicons name="document-text-outline" size={16} color="#fff" />
                  <Text style={styles.pdfPreviewBtnText}>{isLoggedIn ? "Read Full PDF" : "Sign in to Read"}</Text>
                </Pressable>
              ) : (
                <Pressable
                  style={[styles.pdfPreviewBtn, { backgroundColor: "#7C3AED" }]}
                  onPress={() => { void openPdfFile(); }}
                >
                  <Ionicons name="eye-outline" size={16} color="#fff" />
                  <Text style={styles.pdfPreviewBtnText}>{isLoggedIn ? "Preview 20%" : "Sign in to Preview"}</Text>
                </Pressable>
              )}
            </View>
          )}

          {currentBook.negotiable && (
            <View style={[styles.negotiableTag, { backgroundColor: colors.warning + "20" }]}>
              <Ionicons name="pricetag" size={14} color={colors.warning} />
              <Text style={[styles.negotiableTagText, { color: colors.warning }]}>Price is negotiable</Text>
            </View>
          )}

          <View style={[styles.divider, { backgroundColor: colors.border }]} />

          <Text style={[styles.sectionHeading, { color: colors.textPrimary }]}>Description</Text>
          <Text style={[styles.description, { color: colors.textSecondary }]}>{descriptionText}</Text>
          {isLongDescription && (
            <Pressable onPress={() => setShowFullDescription((prev) => !prev)} style={styles.seeMoreBtn}>
              <Text style={[styles.seeMoreText, { color: colors.primary }]}>{showFullDescription ? "See less" : "See more"}</Text>
            </Pressable>
          )}
          {!!currentBook.pickupLocation && (
            <View style={[styles.pickupTag, { backgroundColor: colors.tag }]}>
              <Ionicons name="pin-outline" size={14} color={colors.primary} />
              <Text style={[styles.pickupTagText, { color: colors.primary }]}>Pickup: {currentBook.pickupLocation}</Text>
            </View>
          )}

          <View style={[styles.divider, { backgroundColor: colors.border }]} />

          <Text style={[styles.sectionHeading, { color: colors.textPrimary }]}>Seller Info</Text>
          <View style={[styles.sellerCard, { backgroundColor: colors.card, shadowColor: colors.cardShadow }]}>
            <View style={[styles.sellerAvatar, { backgroundColor: colors.primary }]}>
              {currentBook.sellerAvatar ? (
                <Image source={{ uri: currentBook.sellerAvatar }} style={styles.sellerAvatarImage} contentFit="cover" cachePolicy="memory-disk" />
              ) : (
                <Text style={styles.sellerAvatarText}>{currentBook.sellerName.charAt(0).toUpperCase()}</Text>
              )}
            </View>
            <View style={styles.sellerInfo}>
              <Text style={[styles.sellerName, { color: colors.textPrimary }]}>{currentBook.sellerName}</Text>
              <View style={styles.sellerMeta}>
                <Ionicons name="location-outline" size={13} color={colors.textSecondary} />
                <Text style={[styles.sellerLocation, { color: colors.textSecondary }]}>{currentBook.sellerLocation}</Text>
              </View>
            </View>
          </View>

          <View style={styles.sellerActionRow}>
            {isOwnListing && (
              <Pressable
                style={[styles.chatWithSellerBtn, { backgroundColor: colors.card, borderColor: colors.primary }]}
                onPress={openEditListing}
              >
                <Ionicons name="create-outline" size={20} color={colors.primary} />
                <Text style={[styles.chatWithSellerText, { color: colors.primary }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>Edit Listing</Text>
              </Pressable>
            )}
            {!isOwnListing && (
              <Pressable
                style={[styles.chatWithSellerBtn, { backgroundColor: colors.card, borderColor: colors.primary }]}
                onPress={handleStartChat}
              >
                <Ionicons name="chatbubble-ellipses-outline" size={20} color={colors.primary} />
                <Text style={[styles.chatWithSellerText, { color: colors.primary }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>Chat with Seller</Text>
              </Pressable>
            )}
            <Pressable
              testID="view-seller-profile-btn"
              style={[styles.chatWithSellerBtn, { backgroundColor: colors.primary, borderColor: colors.primary }]}
              onPress={() => {
                if (isOwnListing) {
                  router.push({ pathname: "/profile", params: { tab: "listings" } });
                  return;
                }
                // Seller id is withheld while logged out, so send them to sign in first.
                if (!isLoggedIn) {
                  router.push("/login");
                  return;
                }
                const sellerId = String(currentBook.sellerPhone || "").trim();
                if (!sellerId) {
                  showToast("Seller profile is unavailable for this listing.", "warning");
                  return;
                }
                router.push({ pathname: "/seller/[id]", params: { id: sellerId } });
              }}
            >
              <Ionicons name="person-circle-outline" size={20} color="#fff" />
              <Text style={[styles.chatWithSellerText, { color: "#fff" }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>View Seller Profile</Text>
            </Pressable>
          </View>

          <View style={[styles.divider, { backgroundColor: colors.border }]} />

          <View style={styles.paymentInfoRow}>
            <Text style={[styles.paymentInfoLabel, { color: colors.textSecondary }]}>Accepted Payments:</Text>
            <View style={styles.paymentMethods}>
              <View style={[styles.payMethod, { backgroundColor: "#60BB46" }]}>
                <Text style={styles.payMethodText}>eSewa</Text>
              </View>
              <View style={[styles.payMethod, { backgroundColor: "#5C2D91" }]}>
                <Text style={styles.payMethodText}>Khalti</Text>
              </View>
            </View>
          </View>

          {/* Warning banner */}
          <View style={[styles.warningBanner, { borderColor: colors.warning, backgroundColor: `${colors.warning}18` }]}>
            <Ionicons name="warning-outline" size={16} color={colors.warning} />
            <Text style={[styles.warningText, { color: colors.warning }]}>Verify book condition and seller details before payment.</Text>
          </View>

          {/* Similar Books Section */}
          {similarBooks.length > 0 && (
            <View style={styles.similarSection}>
              <View style={styles.sectionHeader}>
                <Text style={[styles.sectionHeading, { color: colors.textPrimary, paddingHorizontal: 0, marginBottom: 0 }]}>Similar Books</Text>
                <Pressable onPress={() => router.push({ pathname: "/browse", params: { category: currentBook.category } })}>
                  <Text style={[styles.seeMoreText, { color: colors.primary }]}>See All</Text>
                </Pressable>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalRail}>
                {similarBooks.map((item, idx) => (
                  <View key={item.id || "sim-" + idx} style={styles.horizontalRailItem}>
                    <BookCard book={item} colors={colors} />
                  </View>
                ))}
              </ScrollView>
            </View>
          )}
        </View>
      </ScrollView>

      {/* Footer */}
      {!currentBook.isSold && (
        <View
          style={[
            styles.footer,
            {
              paddingBottom: bottomInset + 12,
              backgroundColor: colors.surface,
              borderTopColor: colors.border,
              paddingHorizontal: compact ? 12 : 16,
              gap: veryCompact ? 6 : compact ? 8 : 10,
            },
          ]}
        >
          <View style={[styles.footerPriceWrap, { flexGrow: 0, flexShrink: 1, minWidth: 0 }]}>
            <Text
              style={[styles.footerPrice, { color: colors.primary, fontSize: veryCompact ? 18 : compact ? 20 : 22 }]}
              numberOfLines={1}
            >
              {displayBookPrice}
            </Text>
          </View>
          {!isOwnListing && (
            <Pressable
              style={[
                styles.chatBtnSmall,
                { backgroundColor: colors.card, borderColor: colors.primary, width: veryCompact ? 40 : 44, height: veryCompact ? 40 : 44 },
              ]}
              onPress={handleStartChat}
              accessibilityLabel="Chat with seller"
            >
              <Ionicons name="chatbubble-outline" size={veryCompact ? 17 : 18} color={colors.primary} />
            </Pressable>
          )}
          {isOwnListing ? (
            <Pressable
              style={[styles.cartBtn, { backgroundColor: colors.primary, paddingHorizontal: veryCompact ? 12 : compact ? 16 : 20, minWidth: 0 }]}
              onPress={openEditListing}
            >
              {!veryCompact && <Ionicons name="create-outline" size={veryCompact ? 16 : 18} color="#fff" />}
              <Text
                style={[styles.cartBtnText, { fontSize: veryCompact ? 12 : compact ? 13 : 14 }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
              >
                Edit Listing
              </Text>
            </Pressable>
          ) : inCart ? (
            <Pressable
              style={[styles.cartBtn, { backgroundColor: colors.primary, paddingHorizontal: veryCompact ? 12 : compact ? 16 : 20, minWidth: 0 }]}
              onPress={() => router.push("/cart")}
            >
              {!veryCompact && <Ionicons name="cart" size={veryCompact ? 16 : 18} color="#fff" />}
              <Text
                style={[styles.cartBtnText, { fontSize: veryCompact ? 12 : compact ? 13 : 14 }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
              >
                View Cart
              </Text>
            </Pressable>
          ) : (
            <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, flexDirection: "row", gap: veryCompact ? 6 : 8 }}>
              <Pressable
                style={({ pressed }) => [
                  styles.cartBtn,
                  {
                    flex: 1,
                    minWidth: 0,
                    backgroundColor: colors.background,
                    borderWidth: 1,
                    borderColor: colors.primary,
                    paddingHorizontal: veryCompact ? 10 : compact ? 12 : 16,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
                onPress={handleAddToCart}
                disabled={adding}
              >
                {adding ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <>
                    {!veryCompact && <Ionicons name="cart-outline" size={veryCompact ? 16 : 18} color={colors.primary} />}
                    <Text
                      style={[styles.cartBtnText, { color: colors.primary, fontSize: veryCompact ? 12 : compact ? 13 : 14 }]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                    >
                      Add to Cart
                    </Text>
                  </>
                )}
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  styles.cartBtn,
                  {
                    flex: 1,
                    minWidth: 0,
                    backgroundColor: colors.primary,
                    paddingHorizontal: veryCompact ? 10 : compact ? 12 : 16,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
                onPress={handleBuyNow}
                disabled={adding}
              >
                {adding ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    {!veryCompact && <Ionicons name="flash-outline" size={veryCompact ? 16 : 18} color="#fff" />}
                    <Text
                      style={[styles.cartBtnText, { fontSize: veryCompact ? 12 : compact ? 13 : 14 }]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                    >
                      Buy Now
                    </Text>
                  </>
                )}
              </Pressable>
            </View>
          )}
        </View>
      )}
      {currentBook.isSold && (
        <View style={[styles.footer, { paddingBottom: bottomInset + 12, backgroundColor: colors.surface, borderTopColor: colors.border }]}>
          <View style={styles.soldFooter}>
            <Ionicons name="checkmark-circle" size={20} color={colors.textSecondary} />
            <Text style={[styles.soldFooterText, { color: colors.textSecondary }]}>This book has been sold</Text>
          </View>
        </View>
      )}
      <EditListingModal
        visible={showEditModal}
        draft={editDraft}
        setDraft={setEditDraft}
        isSoftcopy={currentBook.isSoftcopy}
        isFreeSoftcopy={isFreeSoftcopy}
        saving={savingEdit}
        pickingImage={pickingEditImage}
        pickingPdf={pickingEditPdf}
        onPickImage={handlePickEditImage}
        onPickPdf={handlePickEditPdf}
        onClose={() => setShowEditModal(false)}
        onSave={handleSaveEditListing}
        colors={colors}
      />
    </View>
  );
}

function EditListingModal({
  visible,
  draft,
  setDraft,
  isSoftcopy,
  isFreeSoftcopy,
  saving,
  pickingImage,
  pickingPdf,
  onPickImage,
  onPickPdf,
  onClose,
  onSave,
  colors,
}: any) {
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={editStyles.overlay}>
        <View style={[editStyles.sheet, { backgroundColor: colors.background }]}>
          <View style={[editStyles.header, { borderBottomColor: colors.border }]}>
            <Text style={[editStyles.title, { color: colors.textPrimary }]}>Edit Listing</Text>
            <Pressable onPress={onClose} style={editStyles.closeBtn}>
              <Ionicons name="close" size={20} color={colors.textPrimary} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={editStyles.content} keyboardShouldPersistTaps="handled">
            <Text style={[editStyles.label, { color: colors.textSecondary }]}>Book Title</Text>
            <TextInput
              style={[editStyles.input, { backgroundColor: colors.inputBg, color: colors.textPrimary, borderColor: colors.border }]}
              value={draft.title}
              onChangeText={(value) => setDraft((prev: any) => ({ ...prev, title: value }))}
              placeholder="Book title"
              placeholderTextColor={colors.textTertiary}
            />

            <Text style={[editStyles.label, { color: colors.textSecondary }]}>Author</Text>
            <TextInput
              style={[editStyles.input, { backgroundColor: colors.inputBg, color: colors.textPrimary, borderColor: colors.border }]}
              value={draft.author}
              onChangeText={(value) => setDraft((prev: any) => ({ ...prev, author: value }))}
              placeholder="Author"
              placeholderTextColor={colors.textTertiary}
            />

            <Text style={[editStyles.label, { color: colors.textSecondary }]}>Price</Text>
            <TextInput
              style={[
                editStyles.input,
                {
                  backgroundColor: isFreeSoftcopy ? colors.border + "35" : colors.inputBg,
                  color: colors.textPrimary,
                  borderColor: colors.border,
                },
              ]}
              value={draft.price}
              keyboardType="numeric"
              onChangeText={(value) => setDraft((prev: any) => ({ ...prev, price: value.replace(/[^0-9]/g, "") }))}
              placeholder="Price"
              placeholderTextColor={colors.textTertiary}
              editable={!isFreeSoftcopy}
            />
            {isFreeSoftcopy && (
              <Text style={[editStyles.mediaFile, { color: colors.textSecondary }]}>
                Free softcopy price is locked at 1.
              </Text>
            )}

            {!isSoftcopy && (
              <>
                <Text style={[editStyles.label, { color: colors.textSecondary }]}>Condition</Text>
                <View style={editStyles.conditionRow}>
                  {EDITABLE_CONDITIONS.map((condition) => {
                    const selected = draft.condition === condition;
                    return (
                      <Pressable
                        key={condition}
                        style={[
                          editStyles.conditionBtn,
                          {
                            backgroundColor: selected ? colors.primary : colors.card,
                            borderColor: selected ? colors.primary : colors.border,
                          },
                        ]}
                        onPress={() => setDraft((prev: any) => ({ ...prev, condition }))}
                      >
                        <Text style={{ color: selected ? "#fff" : colors.textPrimary, fontFamily: "Poppins_600SemiBold", fontSize: 12 }}>{condition}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </>
            )}

            <Text style={[editStyles.label, { color: colors.textSecondary }]}>Description</Text>
            <TextInput
              style={[editStyles.input, editStyles.descInput, { backgroundColor: colors.inputBg, color: colors.textPrimary, borderColor: colors.border }]}
              value={draft.description}
              onChangeText={(value) => setDraft((prev: any) => ({ ...prev, description: value }))}
              placeholder="Describe the book condition and details"
              placeholderTextColor={colors.textTertiary}
              multiline
              textAlignVertical="top"
            />

            <View style={[editStyles.mediaBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={editStyles.mediaHeader}>
                <Text style={[editStyles.mediaTitle, { color: colors.textPrimary }]}>
                  {isSoftcopy ? "Softcopy PDF Update" : "Book Image Update"}
                </Text>
                <Text style={[editStyles.mediaSub, { color: colors.textSecondary }]}>Watch ad only when changing media</Text>
              </View>
              <View style={editStyles.mediaActionRow}>
                {isSoftcopy ? (
                  <Pressable
                    style={[editStyles.mediaBtn, { backgroundColor: "#7C3AED" }]}
                    onPress={onPickPdf}
                    disabled={saving || pickingPdf}
                  >
                    {pickingPdf ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <>
                        <Ionicons name="document-outline" size={14} color="#fff" />
                        <Text style={editStyles.mediaBtnText}>Change PDF</Text>
                      </>
                    )}
                  </Pressable>
                ) : (
                  <Pressable
                    style={[editStyles.mediaBtn, { backgroundColor: colors.primary }]}
                    onPress={onPickImage}
                    disabled={saving || pickingImage}
                  >
                    {pickingImage ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <>
                        <Ionicons name="image-outline" size={14} color="#fff" />
                        <Text style={editStyles.mediaBtnText}>Change Image</Text>
                      </>
                    )}
                  </Pressable>
                )}
              </View>
              {isSoftcopy ? (
                <Text style={[editStyles.mediaFile, { color: colors.textSecondary }]} numberOfLines={1}>
                  PDF: {draft.pdfUri ? "Selected" : "Keep current"}
                </Text>
              ) : (
                <Text style={[editStyles.mediaFile, { color: colors.textSecondary }]} numberOfLines={1}>
                  Image: {draft.imageUri ? "Selected" : "Keep current"}
                </Text>
              )}
            </View>
          </ScrollView>

          <View style={[editStyles.footer, { borderTopColor: colors.border }]}>
            <Pressable style={[editStyles.footerBtn, { backgroundColor: colors.card, borderColor: colors.border }]} onPress={onClose} disabled={saving}>
              <Text style={[editStyles.footerBtnText, { color: colors.textPrimary }]}>Cancel</Text>
            </Pressable>
            <Pressable style={[editStyles.footerBtn, { backgroundColor: colors.primary }]} onPress={onSave} disabled={saving}>
              {saving ? <ActivityIndicator size="small" color="#fff" /> : <Text style={[editStyles.footerBtnText, { color: "#fff" }]}>Save Changes</Text>}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  imageSection: { position: "relative", alignItems: "center", paddingBottom: 24, paddingTop: 16 },
  headerBack: { position: "absolute", left: 16, width: 40, height: 40, borderRadius: 12, backgroundColor: "rgba(255,255,255,0.8)", alignItems: "center", justifyContent: "center", zIndex: 10 },
  headerFavorite: { position: "absolute", right: 16, width: 40, height: 40, borderRadius: 12, backgroundColor: "rgba(255,255,255,0.8)", alignItems: "center", justifyContent: "center", zIndex: 10 },
  bookImage: { width: 180, height: 240, borderRadius: 12 },
  imageFallback: { width: 180, height: 240, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  condBadge: { position: "absolute", top: 70, right: 24, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  condBadgeText: { fontSize: 11, fontFamily: "Poppins_700Bold", color: "#fff" },
  discountBadge: { position: "absolute", top: 70, left: 24, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  discountText: { fontSize: 11, fontFamily: "Poppins_700Bold", color: "#fff" },
  soldOverlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.4)", alignItems: "center", justifyContent: "center" },
  soldOverlayText: { fontSize: 32, fontFamily: "Poppins_700Bold", color: "#fff", letterSpacing: 4 },
  infoSection: { padding: 20 },
  categoryTag: { alignSelf: "flex-start", paddingHorizontal: 12, paddingVertical: 5, borderRadius: 8, marginBottom: 10 },
  categoryTagText: { fontSize: 12, fontFamily: "Poppins_600SemiBold" },
  bookTitle: { fontSize: 24, fontFamily: "Poppins_700Bold", lineHeight: 32 },
  bookAuthor: { fontSize: 15, fontFamily: "Poppins_400Regular", marginTop: 4, marginBottom: 14 },
  priceRow: { flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" },
  price: { fontSize: 26, fontFamily: "Poppins_700Bold" },
  originalPrice: { fontSize: 16, fontFamily: "Poppins_400Regular", textDecorationLine: "line-through" },
  saveBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  saveText: { fontSize: 11, fontFamily: "Poppins_600SemiBold" },
  pdfSection: { borderRadius: 16, borderWidth: 1, padding: 14, marginTop: 14, gap: 8 },
  pdfHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  pdfTitle: { flex: 1, fontSize: 15, fontFamily: "Poppins_700Bold" },
  pdfLockBadge: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  pdfLockText: { fontSize: 10, fontFamily: "Poppins_600SemiBold", color: "#7C3AED" },
  pdfDesc: { fontSize: 12, fontFamily: "Poppins_400Regular", lineHeight: 18 },
  pdfPreviewBtn: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 16, paddingVertical: 9, borderRadius: 12, alignSelf: "flex-start" },
  pdfPreviewBtnText: { color: "#fff", fontSize: 13, fontFamily: "Poppins_700Bold" },
  negotiableTag: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, marginTop: 10 },
  negotiableTagText: { fontSize: 13, fontFamily: "Poppins_600SemiBold" },
  divider: { height: 1, marginVertical: 16 },
  sectionHeading: { fontSize: 15, fontFamily: "Poppins_700Bold", marginBottom: 8 },
  description: { fontSize: 14, fontFamily: "Poppins_400Regular", lineHeight: 22 },
  seeMoreBtn: { alignSelf: "flex-start", marginTop: 8 },
  seeMoreText: { fontSize: 13, fontFamily: "Poppins_700Bold" },
  pickupTag: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 10, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 },
  pickupTagText: { fontSize: 12, fontFamily: "Poppins_600SemiBold", flex: 1 },
  sellerCard: { flexDirection: "row", borderRadius: 14, padding: 14, gap: 12, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 1, shadowRadius: 6, elevation: 2 },
  sellerAvatar: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  sellerAvatarImage: { width: "100%", height: "100%", borderRadius: 24 },
  sellerAvatarText: { fontSize: 20, fontFamily: "Poppins_700Bold", color: "#fff" },
  sellerInfo: { flex: 1, gap: 3 },
  sellerName: { fontSize: 15, fontFamily: "Poppins_700Bold" },
  sellerMeta: { flexDirection: "row", alignItems: "center", gap: 4 },
  sellerLocation: { fontSize: 12, fontFamily: "Poppins_400Regular" },
  sellerActionRow: { flexDirection: "row", gap: 10, marginTop: 12 },
  chatWithSellerBtn: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 12, borderRadius: 12, borderWidth: 1.5 },
  chatWithSellerText: { fontSize: 14, fontFamily: "Poppins_700Bold", flexShrink: 1 },
  paymentInfoRow: { flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" },
  paymentInfoLabel: { fontSize: 13, fontFamily: "Poppins_500Medium" },
  paymentMethods: { flexDirection: "row", gap: 8 },
  payMethod: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 8 },
  payMethodText: { fontSize: 11, fontFamily: "Poppins_700Bold", color: "#fff" },
  warningBanner: { flexDirection: "row", alignItems: "center", gap: 10, padding: 14, borderRadius: 12, marginTop: 16, borderWidth: 1 },
  warningText: { flex: 1, fontSize: 12, fontFamily: "Poppins_500Medium", lineHeight: 18 },
  footer: { position: "absolute", bottom: 0, left: 0, right: 0, flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 14, gap: 10, borderTopWidth: 1 },
  footerPriceWrap: { flex: 1 },
  footerLabel: { fontSize: 11, fontFamily: "Poppins_400Regular" },
  footerPrice: { fontSize: 22, fontFamily: "Poppins_700Bold" },
  chatBtnSmall: { width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center", borderWidth: 1.5 },
  cartBtn: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 20, paddingVertical: 14, borderRadius: 14 },
  cartBtnText: { fontSize: 14, fontFamily: "Poppins_700Bold", color: "#fff" },
  soldFooter: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  soldFooterText: { fontSize: 15, fontFamily: "Poppins_600SemiBold" },
  notFound: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  notFoundText: { fontSize: 18, fontFamily: "Poppins_600SemiBold" },
  backBtnAlt: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: 12 },
  backBtnText: { fontSize: 14, fontFamily: "Poppins_600SemiBold", color: "#fff" },
  similarSection: { marginTop: 24 },
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 16 },
  horizontalRail: { paddingHorizontal: 0 },
  horizontalRailItem: { marginRight: 16, width: 150 },
});

const editStyles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" },
  sheet: { maxHeight: "90%", borderTopLeftRadius: 20, borderTopRightRadius: 20, overflow: "hidden" },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1 },
  title: { fontSize: 16, fontFamily: "Poppins_700Bold" },
  closeBtn: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  content: { padding: 16, gap: 8 },
  label: { fontSize: 12, fontFamily: "Poppins_600SemiBold", marginTop: 8 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, fontFamily: "Poppins_400Regular" },
  descInput: { minHeight: 100 },
  mediaBox: { borderWidth: 1, borderRadius: 12, padding: 12, marginTop: 8, gap: 8 },
  mediaHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  mediaTitle: { fontSize: 13, fontFamily: "Poppins_700Bold" },
  mediaSub: { fontSize: 11, fontFamily: "Poppins_500Medium" },
  mediaActionRow: { flexDirection: "row", gap: 10 },
  mediaBtn: { flex: 1, minHeight: 38, borderRadius: 10, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  mediaBtnText: { color: "#fff", fontSize: 12, fontFamily: "Poppins_700Bold" },
  mediaFile: { fontSize: 11, fontFamily: "Poppins_400Regular" },
  conditionRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 6 },
  conditionBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1 },
  footer: { flexDirection: "row", gap: 10, padding: 14, borderTopWidth: 1 },
  footerBtn: { flex: 1, minHeight: 44, borderRadius: 12, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  footerBtnText: { fontSize: 14, fontFamily: "Poppins_700Bold" },
});
