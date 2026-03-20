import React, { useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  Pressable,
  Image,
  Platform,
  ActivityIndicator,
  Switch,
  KeyboardTypeOptions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import * as Haptics from "expo-haptics";
import * as DocumentPicker from "expo-document-picker";
import * as ExpoLocation from "expo-location";
import { useBooksState, useSessionState } from "@/context/AppContext";
import type { BookCategory, BookCondition } from "@/context/AppContext";
import { useMUI } from "@/components/MaterialUI";
import { optimizeImageForUpload, optimizePdfForUpload } from "@/lib/media-optimizer";
import { detectBookImageApi, updateLocationApi } from "@/lib/mobile-api";
import { requestPreciseLocation } from "@/lib/location-permission";

const CATEGORIES: BookCategory[] = [
  "Fiction",
  "Science",
  "Education",
  "Technology",
  "Literature",
  "Children",
  "History",
  "Self-Help",
  "Softcopy",
];

const CONDITIONS: { value: BookCondition; desc: string }[] = [
  { value: "Like New", desc: "No marks, perfect" },
  { value: "Good", desc: "Minor wear, readable" },
  { value: "Fair", desc: "Some wear, usable" },
  { value: "Used", desc: "Heavy wear" },
];

const SOFTCOPY_FREE_PRICE = 1;
const SOFTCOPY_MIN_PRICE = 9;
const SOFTCOPY_MAX_PRICE = 29;
const IMAGE_UPLOAD_LOCK_MESSAGE = "When you once upload image you cannot re-upload or edit option.";

function countWords(str: string): number {
  return str.trim().split(/\s+/).filter(Boolean).length;
}

function getPrimaryCategory(categories: BookCategory[], softcopy: boolean): BookCategory {
  return categories.find((cat) => cat !== "Softcopy") || (softcopy ? "Softcopy" : categories[0] || "Fiction");
}

function formatPreciseLocation(place: ExpoLocation.LocationGeocodedAddress | null | undefined): string {
  if (!place) return "";
  const parts = [
    place.name,
    place.street,
    place.streetNumber,
    place.city,
    place.district,
    place.subregion,
    place.region,
  ]
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean)
    .filter((part) => !/^nepal$/i.test(part));

  const unique: string[] = [];
  for (const part of parts) {
    const exists = unique.some((added) => added.toLowerCase() === part.toLowerCase());
    if (!exists) unique.push(part);
  }
  return unique.slice(0, 3).join(", ");
}

function formatLocationForDisplay(locationName: string): string {
  const parts = locationName
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .filter((part) => !/^[A-Z0-9]{3,}\+[A-Z0-9]{2,}$/i.test(part))
    .filter((part) => !/^nepal$/i.test(part));
  return parts.slice(0, 2).join(", ");
}

export default function SellScreen() {
  const insets = useSafeAreaInsets();
  const { addBook } = useBooksState();
  const { profile, colors, isLoggedIn } = useSessionState();
  const { showSuccess, showToast, showWarning, showAlert } = useMUI();
  const topInset = Platform.OS === "web" ? 67 : insets.top;
  const tabBarHeight = 56 + insets.bottom;
  const actionBarBottomOffset = tabBarHeight + 8;
  const actionBarPaddingBottom = Platform.OS === "ios" ? 14 : 10;
  const scrollBottomPadding = actionBarBottomOffset + 128;

  const abortControllerRef = React.useRef<AbortController | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [negotiable, setNegotiable] = useState(false);
  const [isSoftcopy, setIsSoftcopy] = useState(false);
  const [verifyingImage, setVerifyingImage] = useState(false);
  const [pdfFile, setPdfFile] = useState<{ name: string; uri: string; size: number; originalSize: number; compressedSize: number } | null>(null);
  const [pickingPdf, setPickingPdf] = useState(false);
  const [selectedCategories, setSelectedCategories] = useState<BookCategory[]>([]);
  const [imageStats, setImageStats] = useState<{ originalKb: number; compressedKb: number } | null>(null);
  const [detectingLocation, setDetectingLocation] = useState(false);
  const [detectedExactLocation, setDetectedExactLocation] = useState("");
  const [secondaryAddress, setSecondaryAddress] = useState("");
  const [showCategoryDropdown, setShowCategoryDropdown] = useState(false);
  const [categorySearchText, setCategorySearchText] = useState("");

  const [form, setForm] = useState({
    title: "",
    author: "",
    price: "",
    originalPrice: "",
    condition: "" as BookCondition | "",
    description: "",
    sellerName: profile.name,
    sellerPhone: profile.phone,
    sellerLocation: profile.location,
  });

  useEffect(() => {
    setForm((f) => ({
      ...f,
      sellerName: profile.name,
      sellerPhone: profile.phone,
      sellerLocation: profile.location,
    }));
    if (profile.location?.trim()) {
      setDetectedExactLocation(profile.location.trim());
    }
  }, [profile]);

  async function detectExactLocation(showStatus = false): Promise<{ latitude: number; longitude: number; locationName: string } | null> {
    setDetectingLocation(true);
    try {
      const locationResult = await requestPreciseLocation();
      if (!locationResult.granted) {
        if (showStatus && locationResult.reason === "insecure_context") {
          showWarning("Location Required", "Location access on web requires HTTPS (or localhost).");
          return null;
        }
        if (showStatus) {
          showWarning("Location Required", "Allow precise location to list a book for nearby buyers.");
        }
        return null;
      }

      const latitude = locationResult.latitude;
      const longitude = locationResult.longitude;
      let locationName = "";
      try {
        const places = await ExpoLocation.reverseGeocodeAsync({ latitude, longitude });
        locationName = formatPreciseLocation(places[0]);
      } catch {
        // Keep coordinate fallback.
      }
      const displayLocation = formatLocationForDisplay(locationName);
      const finalLocation = (displayLocation || locationName || `${latitude}, ${longitude}`).trim();

      setDetectedExactLocation(finalLocation);
      setForm((prev) => ({ ...prev, sellerLocation: finalLocation }));

      return { latitude, longitude, locationName: finalLocation };
    } catch {
      if (showStatus) showWarning("Location Required", "Unable to detect your exact location. Try again and allow GPS.");
      return null;
    } finally {
      setDetectingLocation(false);
    }
  }

  useEffect(() => {
    detectExactLocation(false);
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const isSoftcopyActive = isSoftcopy || selectedCategories.includes("Softcopy");
  const selectedCategoryText = selectedCategories.length
    ? selectedCategories.join(", ")
    : "Select one or more categories";
  const filteredCategories = useMemo(() => {
    const query = categorySearchText.trim().toLowerCase();
    if (!query) return CATEGORIES;
    return CATEGORIES.filter((category) => {
      return category.toLowerCase().includes(query);
    });
  }, [categorySearchText]);

  function toggleCategoryDropdown() {
    setShowCategoryDropdown((prev) => {
      const next = !prev;
      if (!next) setCategorySearchText("");
      return next;
    });
  }

  function handleSoftcopyToggle(value: boolean) {
    setIsSoftcopy(value);
    if (value) {
      setImageUri(null);
      setSelectedCategories((prev) => (prev.includes("Softcopy") ? prev : [...prev, "Softcopy"]));
      setForm((f) => ({
        ...f,
        price: (() => {
          const parsed = Number.parseInt(f.price, 10);
          if (parsed === SOFTCOPY_FREE_PRICE) return String(SOFTCOPY_FREE_PRICE);
          if (parsed >= SOFTCOPY_MIN_PRICE && parsed <= SOFTCOPY_MAX_PRICE) return String(parsed);
          return String(SOFTCOPY_MIN_PRICE);
        })(),
        condition: "Like New",
      }));
      return;
    }

    setPdfFile(null);
    setSelectedCategories((prev) => prev.filter((item) => item !== "Softcopy"));
  }

  function handleCategoryPress(category: BookCategory) {
    const exists = selectedCategories.includes(category);

    if (exists) {
      if (category === "Softcopy" && isSoftcopy) {
        return;
      }
      const next = selectedCategories.filter((item) => item !== category);
      setSelectedCategories(next);
      if (category === "Softcopy") {
        setIsSoftcopy(false);
        setPdfFile(null);
      }
      return;
    }

    const next = [...selectedCategories, category];
    setSelectedCategories(next);

    if (category === "Softcopy") {
      setIsSoftcopy(true);
      setImageUri(null);
      setForm((f) => ({ ...f, price: f.price || String(SOFTCOPY_MIN_PRICE), condition: "Like New" }));
    }
  }

  async function pickPdfFile() {
    if (!isLoggedIn) {
      showWarning("Login Required", "Please login to continue.");
      return;
    }

    setPickingPdf(true);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: "application/pdf",
        copyToCacheDirectory: true,
      });

      if (result.canceled || !result.assets?.length) {
        return;
      }

      const asset = result.assets[0];
      const maxBytes = 5 * 1024 * 1024;
      const optimizedPdf = await optimizePdfForUpload({
        uri: asset.uri,
        name: asset.name || `book-${Date.now()}.pdf`,
      });
      const originalSize = asset.size ?? optimizedPdf.originalSize;
      const fileSize = optimizedPdf.compressedSize || originalSize;
      if (fileSize > maxBytes) {
        showToast("PDF is over 5MB. Suggestion: compress it or remove extra pages, then upload again.", "warning", 4200, "Warning");
        return;
      }

      setPdfFile({
        name: optimizedPdf.name,
        uri: optimizedPdf.uri,
        size: fileSize,
        originalSize,
        compressedSize: fileSize,
      });
      setIsSoftcopy(true);
      setImageUri(null);
      setSelectedCategories((prev) => (prev.includes("Softcopy") ? prev : [...prev, "Softcopy"]));
      setForm((f) => ({
        ...f,
        price: (() => {
          const parsed = Number.parseInt(f.price, 10);
          if (parsed === SOFTCOPY_FREE_PRICE) return String(SOFTCOPY_FREE_PRICE);
          if (parsed >= SOFTCOPY_MIN_PRICE && parsed <= SOFTCOPY_MAX_PRICE) return String(parsed);
          return String(SOFTCOPY_MIN_PRICE);
        })(),
        condition: "Like New",
      }));

      const originalMb = originalSize ? (originalSize / 1024 / 1024).toFixed(2) : "?";
      const optimizedMb = fileSize ? (fileSize / 1024 / 1024).toFixed(2) : originalMb;
      showToast(
        `${optimizedPdf.name} (${originalMb}MB -> ${optimizedMb}MB / 5MB max)`,
        "success",
        3200,
        "PDF Attached",
      );
    } catch {
      showToast("Failed to pick PDF.", "error");
    } finally {
      setPickingPdf(false);
    }
  }

  async function pickImageInternal() {
    if (!isLoggedIn) {
      showWarning("Login Required", "Please login to continue.");
      return;
    }
    if (isSoftcopyActive) return;
    if (imageUri) {
      showAlert({
        title: "Image Upload Locked",
        message: IMAGE_UPLOAD_LOCK_MESSAGE,
        type: "warning",
        confirmText: "OK",
      });
      return;
    }

    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      showWarning("Warning", "Allow photo library access.");
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [3, 4],
      quality: 1,
    });

    if (result.canceled) return;

    setVerifyingImage(true);
    const asset = result.assets[0];

    // Create new abort controller for this specific action
    abortControllerRef.current?.abort();
    abortControllerRef.current = new AbortController();

    try {
      const optimizedImage = await optimizeImageForUpload({
        uri: asset.uri,
        originalSize: asset.fileSize,
        maxWidth: 800,
        compress: 0.7,
        name: asset.fileName || `book-${Date.now()}.jpg`,
      });

      // Step 2: Use compressed image for detection
      const detection = await detectBookImageApi(optimizedImage.uri, abortControllerRef.current.signal);
      if (!detection.isBook) {
        const rejectMessage = detection.message || "Verify your book cover picture and upload a clear image.";
        showToast(rejectMessage, "error", 3200, "Invalid Book Image");
        showAlert({
          title: "Invalid Book Image",
          message: "Verify your book cover picture.",
          type: "error",
          confirmText: "OK",
        });
        return;
      }

      const originalBytes = optimizedImage.originalSize || detection.originalSize || asset.fileSize || 0;
      const compressedBytes = optimizedImage.compressedSize || detection.compressedSize || 0;
      if (originalBytes > 0 && compressedBytes > 0) {
        setImageStats({
          originalKb: Math.max(1, Math.round(originalBytes / 1024)),
          compressedKb: Math.max(1, Math.round(compressedBytes / 1024)),
        });
      }

      setImageUri(optimizedImage.uri);
      showToast(
        "Photo uploaded and optimized.",
        "success",
        2200,
        "Ready",
      );
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        return;
      }
      const message = error instanceof Error ? error.message : "";
      if (message) {
        showToast(message, "error", 3200, "Invalid Book Image");
      } else {
        showToast("Failed to process image.", "error");
      }
      showWarning("Invalid Book Image", "Verify your book cover picture.");
    } finally {
      setVerifyingImage(false);
    }
  }

  function pickImage() {
    if (imageUri) {
      showAlert({
        title: "Image Upload Locked",
        message: IMAGE_UPLOAD_LOCK_MESSAGE,
        type: "warning",
        confirmText: "OK",
      });
      return;
    }
    void pickImageInternal();
  }

  function resetForm() {
    setForm({
      title: "",
      author: "",
      price: "",
      originalPrice: "",
      condition: "" as BookCondition | "",
      description: "",
      sellerName: profile.name,
      sellerPhone: profile.phone,
      sellerLocation: profile.location,
    });
    setSelectedCategories([]);
    setImageUri(null);
    setPdfFile(null);
    setNegotiable(false);
    setIsSoftcopy(false);
    setImageStats(null);
    setSecondaryAddress("");
    setShowCategoryDropdown(false);

    // Abort and clear
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setSubmitting(false);
    setVerifyingImage(false);
    setPickingPdf(false);
  }

  function handleCancel() {
    if (submitting || verifyingImage || pickingPdf) {
      showAlert({
        title: "Cancel Process?",
        message: "Are you sure you want to cancel the current upload and clear the form?",
        type: "warning",
        confirmText: "Yes, Cancel",
        cancelText: "No, Continue",
        onConfirm: () => {
          abortControllerRef.current?.abort();
          resetForm();
          showToast("Process cancelled", "info");
        }
      });
      return;
    }
    resetForm();
  }

  async function handleSubmit() {
    if (!isLoggedIn) {
      showWarning("Login Required", "Please login to continue.");
      return;
    }

    if (!form.title.trim()) {
      showWarning("Missing fields", "Book title is required.");
      return;
    }
    if (form.title.trim().length < 2) {
      showWarning("Missing fields", "Book title must be at least 2 characters.");
      return;
    }

    const isFreeSoftcopy = isSoftcopyActive && form.price.trim() === String(SOFTCOPY_FREE_PRICE);

    if (!form.price.trim()) {
      showWarning("Missing fields", "Price is required.");
      return;
    }

    if (!selectedCategories.length) {
      showWarning("Missing fields", "Please select at least one category.");
      return;
    }

    if (!isSoftcopyActive && !form.condition) {
      showWarning("Missing fields", "Please select book condition.");
      return;
    }

    const wordCount = countWords(form.description);
    if (wordCount < 20) {
      showWarning("Description", `Description must be at least 20 words. Current: ${wordCount} words.`);
      return;
    }

    if (!form.sellerPhone.trim()) {
      showWarning("Phone Required", "Please add your phone number before listing a book. You can still buy books without a phone number.");
      return;
    }

    const locationPayload = await detectExactLocation(true);
    const secondaryPickup = secondaryAddress.trim();
    let displayLocationName = "";

    if (locationPayload && locationPayload.locationName.trim()) {
      const displayLocationNameRaw = formatLocationForDisplay(locationPayload.locationName) || locationPayload.locationName;
      displayLocationName = displayLocationNameRaw.slice(0, 120);
    } else {
      if (!secondaryPickup) {
        showWarning("Secondary Location Required", "Exact location could not be detected. Please add a secondary pickup address.");
        return;
      }
      displayLocationName = secondaryPickup.slice(0, 120);
    }

    if (isSoftcopyActive && !pdfFile) {
      showWarning("PDF Required", "Please upload a PDF for softcopy.");
      return;
    }

    const parsedPrice = Number.parseInt(form.price, 10);
    if (Number.isNaN(parsedPrice)) {
      showWarning("Invalid price", "Please enter a valid price.");
      return;
    }

    if (!isSoftcopyActive && parsedPrice <= 0) {
      showWarning("Invalid price", "Please enter a valid price.");
      return;
    }

    if (isSoftcopyActive && !isFreeSoftcopy && (parsedPrice < SOFTCOPY_MIN_PRICE || parsedPrice > SOFTCOPY_MAX_PRICE)) {
      showWarning("Invalid price", "Softcopy price must be Free (1) or between Rs. 9 and Rs. 29.");
      return;
    }

    setSubmitting(true);

    // Use controller for submission
    abortControllerRef.current?.abort();
    abortControllerRef.current = new AbortController();
    const signal = abortControllerRef.current.signal;

    try {
      const categories = Array.from(
        new Set<BookCategory>(isSoftcopyActive ? [...selectedCategories, "Softcopy"] : selectedCategories),
      );
      const primaryCategory = getPrimaryCategory(categories, isSoftcopyActive);

      // OPTIMIZATION: Only update location if we actually have some NEW location data
      if (locationPayload) {
        try {
          // If we are calling it here, it's fine unless signal aborts
          await updateLocationApi({
            latitude: locationPayload.latitude,
            longitude: locationPayload.longitude,
            locationName: displayLocationName,
          }, signal);
        } catch (err: any) {
          if (err.name === "AbortError") throw err;
          // Do not block listing if profile-location sync fails.
        }
      }

      const normalizedAuthor = form.author.trim().length >= 2 ? form.author.trim() : "";
      const normalizedOriginalPrice = (() => {
        if (isFreeSoftcopy) return SOFTCOPY_FREE_PRICE;
        const parsedOriginal = Number.parseInt(form.originalPrice, 10);
        if (Number.isFinite(parsedOriginal) && parsedOriginal > SOFTCOPY_FREE_PRICE) return parsedOriginal;
        return parsedPrice + 200;
      })();

      await addBook({
        title: form.title.trim(),
        author: normalizedAuthor,
        price: parsedPrice,
        originalPrice: normalizedOriginalPrice,
        category: primaryCategory,
        categories,
        condition: (isSoftcopyActive ? "Like New" : form.condition) as BookCondition,
        description: form.description.trim(),
        sellerName: form.sellerName || "User",
        sellerPhone: form.sellerPhone,
        sellerLocation: displayLocationName || secondaryPickup || form.sellerLocation || "Kathmandu",
        imageUri: isSoftcopyActive ? undefined : imageUri || undefined,
        pdfUri: isSoftcopyActive ? pdfFile?.uri : undefined,
        negotiable,
        isSoftcopy: isSoftcopyActive,
        pickupLocation: secondaryPickup || undefined,
      }, signal);

      if (Platform.OS !== "web") {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }

      showSuccess("Book Listed! 🎉", "Your book is now live and visible to buyers near you.", resetForm);
    } catch (error: any) {
      if (error.name === "AbortError") {
        console.log("Listing submission aborted by user.");
        return;
      }
      const message = error instanceof Error ? error.message : "Something went wrong while listing your book...";
      showToast(message, "error", 3200, "Listing Failed");
    } finally {
      setSubmitting(false);
    }
  }

  function handleListMyBookPress() {
    if (!isFormValid || submitting) return;
    showAlert({
      title: "Before Uploading",
      message: "When you once upload image you cannot re-upload or edit option.",
      type: "warning",
        confirmText: "Continue",
        cancelText: "Cancel",
      onConfirm: () => {
        void handleSubmit();
      },
    });
  }

  const descWordCount = countWords(form.description);
  const isFreeSoftcopySelected = isSoftcopyActive && form.price.trim() === String(SOFTCOPY_FREE_PRICE);
  const requiresSecondaryPickup = !detectedExactLocation.trim();
  const isFormValid = useMemo(
    () =>
      Boolean(
        form.title.trim() &&
        (isFreeSoftcopySelected || form.price.trim()) &&
        selectedCategories.length &&
        descWordCount >= 20 &&
        (isSoftcopyActive || form.condition) &&
        form.sellerPhone.trim() &&
        (!requiresSecondaryPickup || secondaryAddress.trim()) &&
        (!isSoftcopyActive || pdfFile),
      ),
    [form, selectedCategories, descWordCount, isSoftcopyActive, pdfFile, isFreeSoftcopySelected, requiresSecondaryPickup, secondaryAddress],
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={{ paddingTop: topInset + 10, paddingBottom: scrollBottomPadding }}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.headerArea}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>Sell</Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>Turn your old books into someone&apos;s new story.</Text>
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Book Photo</Text>
          {isSoftcopyActive ? (
            <View>
              <Pressable
                style={[
                  styles.photoBox,
                  {
                    backgroundColor: colors.card,
                    borderColor: pdfFile ? colors.success : colors.primary,
                    borderStyle: pdfFile ? "solid" : "dashed",
                  },
                ]}
                onPress={pickPdfFile}
                disabled={pickingPdf}
              >
                {pickingPdf ? (
                  <ActivityIndicator size="large" color={colors.primary} />
                ) : pdfFile ? (
                  <View style={styles.pdfAttached}>
                    <View style={[styles.pdfCover, { backgroundColor: colors.primary }]}>
                      <Ionicons name="document-text" size={38} color="#fff" />
                      <Text numberOfLines={2} style={styles.pdfCoverTitle}>{form.title || "Digital Book"}</Text>
                    </View>
                    <Text style={[styles.pdfFileName, { color: colors.textPrimary }]} numberOfLines={1}>{pdfFile.name}</Text>
                    <Text style={[styles.pdfFileSize, { color: colors.textSecondary }]}>
                      Original: {(pdfFile.originalSize / 1024 / 1024).toFixed(2)} MB
                    </Text>
                    <Text style={[styles.pdfFileSize, { color: colors.textSecondary }]}>
                      Compressed: {(pdfFile.compressedSize / 1024 / 1024).toFixed(2)} MB / 5 MB max
                    </Text>
                    <View style={[styles.pdfChangeTap, { backgroundColor: colors.primary }]}>
                      <Ionicons name="swap-horizontal" size={14} color="#fff" />
                      <Text style={styles.pdfChangeTapText}>Change PDF</Text>
                    </View>
                  </View>
                ) : (
                  <View style={styles.placeholder}>
                    <View style={[styles.pdfIconWrap, { backgroundColor: "#FEE2E2" }]}>
                      <Ionicons name="document-attach-outline" size={44} color={colors.error} />
                    </View>
                    <Text style={[styles.placeholderText, { color: colors.primary }]}>Upload PDF File</Text>
                    <Text style={[styles.placeholderSub, { color: colors.textTertiary }]}>Max size: 5 MB · PDF only</Text>
                  </View>
                )}
              </Pressable>
              <View style={[styles.pdfNote, { backgroundColor: colors.tag }]}>
                <Ionicons name="information-circle-outline" size={14} color={colors.primary} />
                <Text style={[styles.pdfNoteText, { color: colors.primary }]}>A digital cover image will be generated automatically.</Text>
              </View>
            </View>
          ) : (
            <Pressable
              style={[styles.photoBox, { backgroundColor: colors.card, borderColor: verifyingImage ? colors.primary : colors.border }]}
              onPress={pickImage}
            >
              {verifyingImage ? (
                <ActivityIndicator size="large" color={colors.primary} />
              ) : imageUri ? (
                <View style={styles.imageWrap}>
                  <Image source={{ uri: imageUri }} style={styles.image} />
                  <View style={styles.imageOverlay}>
                    <Ionicons name="camera" size={24} color="#fff" />
                    <Text style={styles.changeText}>Image locked</Text>
                  </View>
                  <View style={[styles.compressedTag, { backgroundColor: colors.primary }]}>
                    <Ionicons name="flash" size={12} color="#fff" />
                    <Text style={styles.compressedText}>Optimized</Text>
                  </View>
                  {imageStats && (
                    <View style={[styles.imageStatsWrap, { backgroundColor: "rgba(15,23,42,0.75)" }]}>
                      <Text style={styles.imageStatsText}>
                        Original: {imageStats.originalKb}KB {"->"} Compressed: {imageStats.compressedKb}KB
                      </Text>
                    </View>
                  )}
                </View>
              ) : (
                <View style={styles.placeholder}>
                  <Ionicons name="cloud-upload-outline" size={40} color={colors.primary} />
                  <Text style={[styles.placeholderText, { color: colors.primary }]}>Tap to upload book cover</Text>
                  <Text style={[styles.placeholderSub, { color: colors.textTertiary }]}>JPG, JPEG, PNG, WebP (Max 10MB)</Text>
                </View>
              )}
            </Pressable>
          )}
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Book Details</Text>
          <View style={[styles.formCard, { backgroundColor: colors.card, shadowColor: colors.cardShadow }]}>
            <CustomField
              label="Book Title *"
              value={form.title}
              placeholder="e.g. Muna Madan"
              color={colors}
              onChange={(value) => setForm((f) => ({ ...f, title: value }))}
            />
            <CustomField
              label="Author (optional)"
              value={form.author}
              placeholder="e.g. Laxmi Prasad"
              color={colors}
              onChange={(value) => setForm((f) => ({ ...f, author: value }))}
            />

            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <CustomField
                  label={`Price${isFreeSoftcopySelected ? "" : " *"}${isSoftcopyActive ? " (Free or Rs. 9-29)" : ""}`}
                  value={form.price}
                  placeholder={isSoftcopyActive ? "1 (Free) or 9-29" : "200"}
                  color={colors}
                  onChange={(value) => {
                    const numeric = value.replace(/[^0-9]/g, "");
                    if (isSoftcopyActive) {
                      if (!numeric) {
                        setForm((f) => ({ ...f, price: "" }));
                        return;
                      }
                      const num = Number.parseInt(numeric, 10);
                      if (num <= SOFTCOPY_FREE_PRICE) {
                        setForm((f) => ({ ...f, price: String(SOFTCOPY_FREE_PRICE) }));
                        return;
                      }
                      if (num < SOFTCOPY_MIN_PRICE) {
                        setForm((f) => ({ ...f, price: String(SOFTCOPY_MIN_PRICE) }));
                        return;
                      }
                      if (num > SOFTCOPY_MAX_PRICE) {
                        setForm((f) => ({ ...f, price: String(SOFTCOPY_MAX_PRICE) }));
                        return;
                      }
                    }
                    setForm((f) => ({ ...f, price: numeric }));
                  }}
                  keyboardType="numeric"
                  editable={!isFreeSoftcopySelected}
                />
                {isSoftcopyActive && (
                  <View style={styles.softcopyPricePresets}>
                    <Pressable
                      style={[
                        styles.softcopyPresetBtn,
                        { borderColor: colors.border, backgroundColor: form.price === String(SOFTCOPY_FREE_PRICE) ? colors.primary : colors.card },
                      ]}
                      onPress={() => setForm((f) => ({ ...f, price: String(SOFTCOPY_FREE_PRICE), originalPrice: String(SOFTCOPY_FREE_PRICE) }))}
                    >
                      <Text style={[styles.softcopyPresetText, { color: form.price === String(SOFTCOPY_FREE_PRICE) ? "#fff" : colors.textSecondary }]}>Free</Text>
                    </Pressable>
                    <Pressable
                      style={[
                        styles.softcopyPresetBtn,
                        {
                          borderColor: colors.border,
                          backgroundColor: form.price === String(SOFTCOPY_MIN_PRICE) ? colors.primary : colors.card,
                          opacity: isFreeSoftcopySelected ? 0.45 : 1,
                        },
                      ]}
                      disabled={isFreeSoftcopySelected}
                      onPress={() => setForm((f) => ({ ...f, price: String(SOFTCOPY_MIN_PRICE) }))}
                    >
                      <Text style={[styles.softcopyPresetText, { color: form.price === String(SOFTCOPY_MIN_PRICE) ? "#fff" : colors.textSecondary }]}>Min</Text>
                    </Pressable>
                    <Pressable
                      style={[
                        styles.softcopyPresetBtn,
                        { borderColor: colors.border, backgroundColor: form.price === String(SOFTCOPY_MAX_PRICE) ? colors.primary : colors.card },
                      ]}
                      onPress={() => setForm((f) => ({ ...f, price: String(SOFTCOPY_MAX_PRICE) }))}
                    >
                      <Text style={[styles.softcopyPresetText, { color: form.price === String(SOFTCOPY_MAX_PRICE) ? "#fff" : colors.textSecondary }]}>Max</Text>
                    </Pressable>
                  </View>
                )}
              </View>
              <View style={{ flex: 1 }}>
                <CustomField
                  label="Original Price"
                  value={isFreeSoftcopySelected ? String(SOFTCOPY_FREE_PRICE) : form.originalPrice}
                  placeholder="400"
                  color={colors}
                  onChange={(value) => setForm((f) => ({ ...f, originalPrice: value.replace(/[^0-9]/g, "") }))}
                  keyboardType="numeric"
                  editable={!isFreeSoftcopySelected}
                />
              </View>
            </View>

            <View style={[styles.toggleRow, { borderTopColor: colors.border }]}>
              <View style={styles.toggleItem}>
                <Ionicons name="cash-outline" size={20} color={colors.primary} />
                <Text style={[styles.toggleLabel, { color: colors.textPrimary }]}>Negotiable</Text>
                <Switch value={negotiable} onValueChange={setNegotiable} trackColor={{ false: colors.border, true: colors.primary }} />
              </View>
              <View style={[styles.toggleItem, { marginTop: 15 }]}>
                <Ionicons name="document-text-outline" size={20} color={colors.primary} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.toggleLabel, { color: colors.textPrimary }]}>Softcopy</Text>
                  {isSoftcopyActive && (
                    <Text style={{ fontSize: 10, fontFamily: "Poppins_600SemiBold", color: "#E65100", marginTop: 2 }}>
                      PDF file · Free (1) or Rs. 9-29
                    </Text>
                  )}
                </View>
                <Switch value={isSoftcopyActive} onValueChange={handleSoftcopyToggle} trackColor={{ false: colors.border, true: colors.primary }} />
              </View>
            </View>

            <View style={{ marginTop: 4 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 6 }}>
                <Text style={[{ fontSize: 12, fontFamily: "Poppins_600SemiBold" }, { color: colors.textSecondary }]}>
                  Description * <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 11 }}>(min. 20 words)</Text>
                </Text>
                <Text style={{ fontSize: 11, fontFamily: "Poppins_600SemiBold", color: descWordCount >= 20 ? "#16A34A" : colors.error }}>
                  {descWordCount}/20 words
                </Text>
              </View>
              <TextInput
                style={[
                  fieldStyles.input,
                  {
                    backgroundColor: colors.inputBg,
                    color: colors.textPrimary,
                    borderColor: descWordCount >= 20 ? "#16A34A" : colors.border,
                    height: 90,
                    textAlignVertical: "top",
                  },
                ]}
                value={form.description}
                onChangeText={(value) => setForm((f) => ({ ...f, description: value }))}
                placeholder="Describe the book condition, edition, highlights, and selling reason."
                placeholderTextColor={colors.textTertiary}
                multiline
              />
            </View>
          </View>
        </View>

        <View style={styles.section}>
          <View style={styles.categoryHead}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary, paddingHorizontal: 0, marginBottom: 0 }]}>Category *</Text>
            <Text style={[styles.categoryCount, { color: colors.textSecondary }]}>{selectedCategories.length} selected</Text>
          </View>
          <Pressable
            style={[styles.categoryDropdownInput, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={toggleCategoryDropdown}
          >
            <Text
              style={[
                styles.categoryDropdownText,
                {
                  color: selectedCategories.length ? colors.textPrimary : colors.textTertiary,
                },
              ]}
              numberOfLines={2}
            >
              {selectedCategoryText}
            </Text>
            <Ionicons
              name={showCategoryDropdown ? "chevron-up" : "chevron-down"}
              size={18}
              color={colors.textSecondary}
            />
          </Pressable>

          {showCategoryDropdown && (
            <View style={[styles.categoryOptionList, { backgroundColor: colors.card, borderColor: colors.border, shadowColor: colors.cardShadow }]}>
              <View style={[styles.categorySearchWrap, { borderBottomColor: colors.border }]}>
                <Ionicons name="search-outline" size={16} color={colors.textTertiary} />
                <TextInput
                  style={[styles.categorySearchInput, { color: colors.textPrimary }]}
                  value={categorySearchText}
                  onChangeText={setCategorySearchText}
                  placeholder="Search category..."
                  placeholderTextColor={colors.textTertiary}
                />
              </View>

              <ScrollView style={styles.categoryOptionScroll} nestedScrollEnabled>
                {filteredCategories.length === 0 && (
                  <View style={styles.categoryNoResult}>
                    <Text style={[styles.categoryOptionSub, { color: colors.textSecondary }]}>No matching category found</Text>
                  </View>
                )}

                {filteredCategories.map((category, index) => {
                  const selected = selectedCategories.includes(category);
                  const locked = category === "Softcopy" && isSoftcopy;
                  const isLast = index === filteredCategories.length - 1;
                  return (
                    <Pressable
                      key={category}
                      style={[
                        styles.categoryOptionRow,
                        {
                          borderBottomColor: colors.border,
                          borderBottomWidth: isLast ? 0 : 1,
                          opacity: locked ? 0.7 : 1,
                        },
                      ]}
                      disabled={locked}
                      onPress={() => handleCategoryPress(category)}
                    >
                      <View style={styles.categoryOptionTextWrap}>
                        <Text style={[styles.categoryOptionLabel, { color: colors.textPrimary }]}>
                          {category}
                        </Text>
                        {locked && (
                          <Text style={[styles.categoryOptionSub, { color: colors.textSecondary }]}>
                            Required while Softcopy is enabled
                          </Text>
                        )}
                      </View>
                      <Ionicons
                        name={selected ? "checkmark-circle" : "ellipse-outline"}
                        size={20}
                        color={selected ? colors.primary : colors.textTertiary}
                      />
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          )}
        </View>

        {!isSoftcopyActive && (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Condition *</Text>
            <View style={styles.conditionRow}>
              {CONDITIONS.map((condition) => (
                <Pressable
                  key={condition.value}
                  style={[
                    styles.conditionBtn,
                    {
                      backgroundColor: form.condition === condition.value ? colors.primary : colors.card,
                      borderColor: colors.border,
                    },
                  ]}
                  onPress={() => setForm((f) => ({ ...f, condition: condition.value }))}
                >
                  <Text style={[styles.condVal, { color: form.condition === condition.value ? "#fff" : colors.textPrimary }]}>{condition.value}</Text>
                  <Text
                    style={[
                      styles.condDesc,
                      { color: form.condition === condition.value ? "rgba(255,255,255,0.82)" : colors.textTertiary },
                    ]}
                  >
                    {condition.desc}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Seller Location</Text>
          <View style={[styles.formCard, { backgroundColor: colors.card, shadowColor: colors.cardShadow }]}>
            <CustomField
              label="Exact Location (auto-detected)"
              value={detectedExactLocation}
              placeholder="Tap detect or use secondary pickup address below"
              color={colors}
              onChange={() => { }}
              editable={false}
            />
            <Pressable
              style={[styles.locationDetectBtn, { backgroundColor: colors.primary, opacity: detectingLocation ? 0.7 : 1 }]}
              onPress={() => detectExactLocation(true)}
              disabled={detectingLocation}
            >
              {detectingLocation ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Ionicons name="locate" size={15} color="#fff" />
                  <Text style={styles.locationDetectBtnText}>Detect Exact Location</Text>
                </>
              )}
            </Pressable>
            <CustomField
              label={requiresSecondaryPickup ? "Secondary Pickup Address *" : "Secondary Pickup Address (optional)"}
              value={secondaryAddress}
              placeholder={requiresSecondaryPickup ? "Required when exact location is unavailable" : "e.g. House no., landmark, tole"}
              color={colors}
              onChange={setSecondaryAddress}
            />
          </View>
        </View>

        {!form.sellerPhone.trim() && (
          <View style={[styles.phoneHint, { borderColor: colors.error + "55", backgroundColor: colors.error + "12" }]}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.error} />
            <Text style={[styles.phoneHintText, { color: colors.error }]}>
              Please add your phone number before listing a book. You can still buy books without a phone number.
            </Text>
          </View>
        )}
      </ScrollView>

      <View
        style={[
          styles.bottomPersistent,
          {
            backgroundColor: colors.background,
            borderTopColor: colors.border,
            bottom: actionBarBottomOffset,
            paddingBottom: actionBarPaddingBottom,
          },
        ]}
      >
        <View style={styles.footerButtons}>
          <Pressable
            style={[styles.cancelBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
            onPress={handleCancel}
          >
            <Ionicons name="close-circle-outline" size={20} color={colors.textSecondary} />
            <Text style={[styles.cancelBtnText, { color: colors.textSecondary }]}>Cancel</Text>
          </Pressable>

          <Pressable
            style={[
              styles.submitBtn,
              {
                backgroundColor: isFormValid ? colors.primary : colors.textTertiary,
                opacity: submitting ? 0.7 : 1,
                borderColor: isFormValid ? colors.primary : colors.border,
              },
            ]}
            onPress={handleListMyBookPress}
            disabled={!isFormValid || submitting}
          >
            {submitting ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <>
                <Text style={styles.submitBtnText}>Add to Listing</Text>
              </>
            )}
          </Pressable>
        </View>
      </View>
    </View>
  );
}

interface CustomFieldProps {
  label: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  color: {
    textSecondary: string;
    inputBg: string;
    textPrimary: string;
    border: string;
    textTertiary: string;
  };
  keyboardType?: KeyboardTypeOptions;
  multiline?: boolean;
  editable?: boolean;
}

function CustomField({ label, value, placeholder, onChange, color, keyboardType, multiline, editable = true }: CustomFieldProps) {
  return (
    <View style={fieldStyles.container}>
      <Text style={[fieldStyles.label, { color: color.textSecondary }]}>{label}</Text>
      <TextInput
        style={[
          fieldStyles.input,
          { backgroundColor: editable ? color.inputBg : color.border + "40", color: color.textPrimary, borderColor: color.border },
          multiline && { height: 80, textAlignVertical: "top" },
        ]}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={color.textTertiary}
        keyboardType={keyboardType}
        multiline={multiline}
        editable={editable}
      />
    </View>
  );
}

const fieldStyles = StyleSheet.create({
  container: { marginBottom: 16 },
  label: { fontSize: 12, fontFamily: "Poppins_600SemiBold", marginBottom: 6 },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 14,
    fontFamily: "Poppins_400Regular",
  },
});

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerArea: { paddingHorizontal: 20, marginBottom: 20 },
  title: { fontSize: 26, fontFamily: "Poppins_800ExtraBold" },
  subtitle: { fontSize: 14, fontFamily: "Poppins_400Regular" },
  section: { marginBottom: 25 },
  sectionTitle: { fontSize: 16, fontFamily: "Poppins_700Bold", paddingHorizontal: 20, marginBottom: 12 },
  photoBox: {
    height: 220,
    marginHorizontal: 20,
    borderRadius: 24,
    borderStyle: "dashed",
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  imageWrap: { width: "100%", height: "100%" },
  image: { width: "100%", height: "100%" },
  imageOverlay: {
    position: "absolute",
    bottom: 0,
    width: "100%",
    height: "30%",
    backgroundColor: "rgba(0,0,0,0.4)",
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  changeText: { color: "#fff", fontFamily: "Poppins_700Bold" },
  compressedTag: {
    position: "absolute",
    top: 12,
    right: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  compressedText: { color: "#fff", fontSize: 10, fontFamily: "Poppins_700Bold" },
  imageStatsWrap: {
    position: "absolute",
    left: 10,
    right: 10,
    top: 12,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 2,
  },
  imageStatsText: { color: "#fff", fontSize: 11, fontFamily: "Poppins_500Medium" },
  placeholder: { alignItems: "center", gap: 4 },
  placeholderText: { fontSize: 16, fontFamily: "Poppins_700Bold" },
  placeholderSub: { fontSize: 12 },
  formCard: { marginHorizontal: 20, borderRadius: 24, padding: 20, elevation: 4 },
  row: { flexDirection: "row", gap: 12 },
  softcopyPricePresets: { flexDirection: "row", gap: 8, marginTop: -6, marginBottom: 8 },
  softcopyPresetBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  softcopyPresetText: { fontSize: 11, fontFamily: "Poppins_700Bold" },
  toggleRow: { borderTopWidth: 1, paddingTop: 16, marginTop: 4, marginBottom: 12 },
  toggleItem: { flexDirection: "row", alignItems: "center", gap: 12 },
  toggleLabel: { flex: 1, fontSize: 14, fontFamily: "Poppins_600SemiBold" },
  categoryHead: {
    paddingHorizontal: 20,
    marginBottom: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  categoryCount: { fontSize: 12, fontFamily: "Poppins_500Medium" },
  categoryDropdownInput: {
    marginHorizontal: 20,
    minHeight: 52,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  categoryDropdownText: { flex: 1, fontSize: 13, fontFamily: "Poppins_500Medium" },
  categoryOptionList: {
    marginHorizontal: 20,
    marginTop: 8,
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
    elevation: 3,
  },
  categorySearchWrap: {
    minHeight: 44,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderBottomWidth: 1,
  },
  categorySearchInput: { flex: 1, fontSize: 13, fontFamily: "Poppins_500Medium", paddingVertical: 8 },
  categoryOptionScroll: { maxHeight: 230 },
  categoryNoResult: { paddingHorizontal: 14, paddingVertical: 14 },
  categoryOptionRow: {
    minHeight: 54,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  categoryOptionTextWrap: { flex: 1 },
  categoryOptionLabel: { fontSize: 14, fontFamily: "Poppins_600SemiBold" },
  categoryOptionSub: { fontSize: 11, fontFamily: "Poppins_400Regular", marginTop: 2 },
  categoryGridWrap: {
    marginHorizontal: 20,
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 10,
  },
  gridChip: {
    width: "23.5%",
    borderWidth: 1,
    borderRadius: 14,
    minHeight: 62,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
    paddingVertical: 8,
    position: "relative",
  },
  gridChipText: { fontSize: 12, fontFamily: "Poppins_700Bold", textAlign: "center" },
  gridCheck: { position: "absolute", top: 5, right: 5 },
  conditionRow: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 20, gap: 12 },
  conditionBtn: { width: "48%", padding: 14, borderRadius: 18, borderWidth: 1 },
  condVal: { fontSize: 15, fontFamily: "Poppins_700Bold" },
  condDesc: { fontSize: 11, fontFamily: "Poppins_400Regular", marginTop: 2 },
  bottomPersistent: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 20,
    paddingTop: 15,
    paddingBottom: Platform.OS === "ios" ? 40 : 25,
    borderTopWidth: 1,
    elevation: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
  },
  footerButtons: {
    flexDirection: "row",
    gap: 12,
  },
  cancelBtn: {
    flex: 0.45,
    paddingVertical: 18,
    borderRadius: 20,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  cancelBtnText: {
    fontSize: 16,
    fontFamily: "Poppins_700Bold",
  },
  submitBtn: {
    flex: 1,
    paddingVertical: 18,
    borderRadius: 20,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    elevation: 6,
  },
  submitBtnText: { color: "#fff", fontSize: 16, fontFamily: "Poppins_700Bold" },
  locationDetectBtn: {
    borderRadius: 10,
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginBottom: 12,
  },
  locationDetectBtnText: { color: "#fff", fontSize: 12, fontFamily: "Poppins_700Bold" },
  phoneHint: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    marginHorizontal: 20,
    marginBottom: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  phoneHintText: { flex: 1, fontSize: 12, fontFamily: "Poppins_600SemiBold", lineHeight: 18 },
  pdfAttached: { alignItems: "center", gap: 8, paddingHorizontal: 20 },
  pdfIconWrap: { width: 80, height: 80, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  pdfCover: {
    width: 128,
    height: 150,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
    gap: 8,
  },
  pdfCoverTitle: { color: "#fff", fontSize: 12, fontFamily: "Poppins_700Bold", textAlign: "center" },
  pdfFileName: { fontSize: 14, fontFamily: "Poppins_600SemiBold", textAlign: "center", maxWidth: 240 },
  pdfFileSize: { fontSize: 12, fontFamily: "Poppins_400Regular" },
  pdfChangeTap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 20,
    marginTop: 4,
  },
  pdfChangeTapText: { color: "#fff", fontSize: 12, fontFamily: "Poppins_700Bold" },
  pdfNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 20,
    marginTop: 8,
    padding: 10,
    borderRadius: 12,
  },
  pdfNoteText: { flex: 1, fontSize: 12, fontFamily: "Poppins_500Medium" },
});
