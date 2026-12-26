import React, { useState, useEffect, useRef } from "react";
import {
  View, Text, StyleSheet, ScrollView, Pressable, TextInput, Platform,
  Modal, FlatList, ActivityIndicator,
} from "react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import * as ImagePicker from "expo-image-picker";
import * as Haptics from "expo-haptics";
import * as ExpoLocation from "expo-location";
import Constants from "expo-constants";
import { router } from "expo-router";
import { safeBack } from "@/lib/navigation";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSessionState } from "@/context/AppContext";
import { useMUI } from "@/components/MaterialUI";
import { optimizeImageForUpload } from "@/lib/media-optimizer";
import { updateLocation } from "@/lib/supabase-data";
import { requestPreciseLocation } from "@/lib/location-permission";

const GENDER_OPTIONS = ["Male", "Female", "Other", "Prefer not to say"];
const INTEREST_OPTIONS = ["Fiction", "Science", "Technology", "History", "Self-Help", "Literature", "Children's Books", "Education", "Comics", "Biography"];
const NEPAL_UNIVERSITIES = [
  "Tribhuvan University (TU)", "Kathmandu University (KU)", "Pokhara University (PU)", "Purbanchal University",
  "Lumbini Buddhist University", "Agriculture and Forestry University (AFU)", "Mid-Western University",
  "Far-Western University", "Nepal Sanskrit University", "Rajarshi Janak University",
  "Madan Bhandari University of Science and Technology", "Other (mention below)",
];
const PROFILE_IMAGE_CHANGED_AT_KEY = "mk_profile_image_changed_at";
const PROFILE_IMAGE_CHANGE_LOCK_DAYS = 60;

// ── Compact field ──────────────────────────────────────────────────────────────
function Field({ label, icon, value, onChangeText, placeholder, keyboardType, colors, multiline, editable = true }: any) {
  return (
    <View style={f.wrap}>
      <Text style={[f.label, { color: colors.textSecondary }]}>{label}</Text>
      <View style={[f.row, { backgroundColor: editable ? colors.inputBg : colors.background, borderColor: colors.border, opacity: editable ? 1 : 0.7 }]}>
        <Ionicons name={icon} size={15} color={colors.primary} />
        <TextInput
          style={[f.input, { color: colors.textPrimary }, multiline && { minHeight: 64 }]}
          value={value} onChangeText={onChangeText} placeholder={placeholder}
          placeholderTextColor={colors.textTertiary}
          keyboardType={keyboardType ?? "default"}
          multiline={multiline} textAlignVertical={multiline ? "top" : "center"}
          editable={editable}
        />
      </View>
    </View>
  );
}

function SectionTitle({ icon, title, colors }: any) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 14, marginBottom: 6, paddingHorizontal: 2 }}>
      <Ionicons name={icon} size={13} color={colors.primary} />
      <Text style={{ fontSize: 11, fontFamily: "Poppins_700Bold", letterSpacing: 0.4, textTransform: "uppercase", color: colors.textSecondary }}>{title}</Text>
    </View>
  );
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

export default function EditProfileScreen() {
  const insets = useSafeAreaInsets();
  const { profile, updateProfile, refreshProfile, colors } = useSessionState();
  const { showToast, showSuccess } = useMUI();
  const topInset = Platform.OS === "web" ? 67 : insets.top;

  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [name, setName] = useState(profile.name || "");
  const [email] = useState(profile.email || "");
  const [phone, setPhone] = useState(profile.phone || "");
  const [address, setAddress] = useState(profile.location || "");
  const [bio, setBio] = useState(profile.bio || "");
  const [imageUri, setImageUri] = useState(profile.imageUri || "");
  const [gender, setGender] = useState(profile.gender || "");
  const [university, setUniversity] = useState(profile.university || "");
  const [customUniversity, setCustomUniversity] = useState(profile.customUniversity || "");
  const [school, setSchool] = useState(profile.school || "");
  const [interests, setInterests] = useState<string[]>(profile.interests || []);
  const [hobbies, setHobbies] = useState(profile.hobbies || "");
  const [locating, setLocating] = useState(false);
  const [exactLocation, setExactLocation] = useState(profile.location || "");
  const [coordinatesLabel, setCoordinatesLabel] = useState(
    Number.isFinite(profile.latitude) && Number.isFinite(profile.longitude)
      ? `${profile.latitude}, ${profile.longitude}`
      : "",
  );
  const [detectedCoords, setDetectedCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [deviceInfo, setDeviceInfo] = useState("");
  // FIXED: university picker is a proper Modal now — not inline in scroll
  const [showUnivModal, setShowUnivModal] = useState(false);
  const locationRequestInFlightRef = useRef(false);
  const autoLocationAttemptedRef = useRef(false);
  const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Clear the post-save redirect if the user navigates back first — prevents a stale safeBack.
  useEffect(
    () => () => {
      if (navTimerRef.current) clearTimeout(navTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    void refreshProfile?.().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem("mk_profile_extras").then(d => {
      if (!active || !d) return;
      try {
        const p = JSON.parse(d);
        if (!profile.gender && p.gender) setGender(p.gender);
        if (!profile.university && p.university) setUniversity(p.university);
        if (!profile.customUniversity && p.customUniversity) setCustomUniversity(p.customUniversity);
        if (!profile.school && p.school) setSchool(p.school);
        if (!(profile.interests?.length) && Array.isArray(p.interests)) setInterests(p.interests);
        if (!profile.hobbies && p.hobbies) setHobbies(p.hobbies);
      } catch {
        // Ignore malformed local cache.
      }
    }).catch(() => {});
    return () => { active = false; };
  }, [profile.gender, profile.university, profile.customUniversity, profile.school, profile.interests, profile.hobbies]);

  useEffect(() => {
    if (profile.gender) setGender(prev => prev || profile.gender || "");
    if (profile.university) setUniversity(prev => prev || profile.university || "");
    if (profile.customUniversity) setCustomUniversity(prev => prev || profile.customUniversity || "");
    if (profile.school) setSchool(prev => prev || profile.school || "");
    if (profile.interests?.length) setInterests(prev => prev.length ? prev : (profile.interests || []));
    if (profile.hobbies) setHobbies(prev => prev || profile.hobbies || "");
  }, [profile.gender, profile.university, profile.customUniversity, profile.school, profile.interests, profile.hobbies]);

  const profileImageUri = (profile as any).imageUri || "";

  useEffect(() => {
    if (profileImageUri && !imageUri) setImageUri(profileImageUri);
  }, [profileImageUri, imageUri]);

  useEffect(() => {
    const modelName =
      Constants.platform?.android?.model ||
      Constants.platform?.ios?.model ||
      Constants.deviceName ||
      `${Platform.OS} device`;
    setDeviceInfo(String(modelName || "Unknown device"));
  }, []);

  useEffect(() => {
    if (profile.location && !exactLocation) {
      setExactLocation(profile.location);
    }
  }, [profile.location, exactLocation]);

  async function detectCurrentLocation(showStatus = true) {
    // Guard against overlapping requests: the button can be tapped while the mount-time
    // detection is still running, and a second permission prompt/spinner would be confusing.
    if (locationRequestInFlightRef.current) return;
    locationRequestInFlightRef.current = true;
    // The silent mount-time attempt must not leave the "Use Current Exact Location" button
    // spinning on page load; only a user-initiated attempt shows the busy state.
    const showSpinner = showStatus;
    if (showSpinner) setLocating(true);
    try {
      const locationResult = await requestPreciseLocation();
      if (!locationResult.granted) {
        if (showStatus && locationResult.reason === "insecure_context") {
          showToast("Location access on web requires HTTPS (or localhost).", "warning");
          return;
        }
        if (showStatus) showToast("Location permission is required to detect exact area.", "warning");
        return;
      }
      const latitude = locationResult.latitude;
      const longitude = locationResult.longitude;
      setCoordinatesLabel(`${latitude}, ${longitude}`);
      setDetectedCoords({ latitude, longitude });

      let precise = "";
      try {
        const places = await ExpoLocation.reverseGeocodeAsync({ latitude, longitude });
        precise = formatPreciseLocation(places[0]);
      } catch {
        // Use coordinate fallback below.
      }
      const finalLocation = (precise || `${latitude}, ${longitude}`).trim();
      if (precise) {
        setExactLocation(finalLocation);
        setAddress(finalLocation);
      } else {
        setExactLocation(finalLocation);
        setAddress(finalLocation);
      }
    } catch {
      if (showStatus) showToast("Unable to detect precise location right now.", "warning");
    } finally {
      locationRequestInFlightRef.current = false;
      if (showSpinner) setLocating(false);
    }
  }

  useEffect(() => {
    // Run exactly once on mount. This used to depend on detectCurrentLocation, which is a new
    // function on every render, so the effect re-ran forever: the permission prompt reopened and
    // the "Use Current Exact Location" button spun every time the screen re-rendered.
    if (autoLocationAttemptedRef.current) return;
    autoLocationAttemptedRef.current = true;
    void detectCurrentLocation(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function toggleInterest(item: string) {
    setInterests(prev => prev.includes(item) ? prev.filter(i => i !== item) : [...prev, item]);
  }

  async function pickPhoto() {
    const serverChangedAt = profile.avatarUpdatedAt ? Date.parse(profile.avatarUpdatedAt) : NaN;
    const localChangedAtRaw = await AsyncStorage.getItem(PROFILE_IMAGE_CHANGED_AT_KEY);
    const localChangedAt = localChangedAtRaw ? Number(localChangedAtRaw) : NaN;
    const changedAt = Number.isFinite(serverChangedAt) ? serverChangedAt : localChangedAt;
    if (Number.isFinite(changedAt)) {
      const elapsedDays = (Date.now() - changedAt) / (1000 * 60 * 60 * 24);
      if (elapsedDays < PROFILE_IMAGE_CHANGE_LOCK_DAYS) {
        const daysLeft = Math.ceil(PROFILE_IMAGE_CHANGE_LOCK_DAYS - elapsedDays);
        showToast(`You can change your profile image again in ${daysLeft} day${daysLeft > 1 ? "s" : ""}.`, "warning");
        return;
      }
    }

    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") { showToast("Allow photo library access.", "warning"); return; }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 1,
    });
    if (res.canceled) return;
    setUploading(true);
    try {
      const orig = res.assets[0];
      const optimizedImage = await optimizeImageForUpload({
        uri: orig.uri,
        originalSize: orig.fileSize,
        maxWidth: 400,
        maxHeight: 400,
        compress: 0.6,
        name: orig.fileName || `avatar-${Date.now()}.jpg`,
      });
      setImageUri(optimizedImage.uri);
      const originalKb = optimizedImage.originalSize
        ? Math.round(optimizedImage.originalSize / 1024)
        : "?";
      showToast(
        `Photo ready! ${originalKb}KB -> ${Math.round(optimizedImage.compressedSize / 1024)}KB`,
        "success",
      );
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "Could not process selected photo. Please try another image.",
        "error",
      );
    } finally { setUploading(false); }
  }

  async function handleSave() {
    if (saving) return;
    if (!name.trim()) { showToast("Name is required.", "warning"); return; }
    setSaving(true);
    try {
      const locationToSave = (address || exactLocation).trim();
      const result = await updateProfile({
        ...profile,
        name: name.trim(),
        phone: phone.trim(),
        location: locationToSave,
        bio: bio.trim(),
        gender,
        university,
        customUniversity: customUniversity.trim(),
        school: school.trim(),
        interests,
        hobbies: hobbies.trim(),
        imageUri,
        email: email.trim(),
      });
      if (result?.ok === false) {
        // Do not claim success (or persist the extras) when the server rejected the update.
        showToast(result.error || "Profile could not be saved. Please try again.", "error");
        return;
      }
      let locationSyncFailed = false;
      if (detectedCoords) {
        try {
          await updateLocation({
            latitude: detectedCoords.latitude,
            longitude: detectedCoords.longitude,
            locationName: locationToSave || undefined,
          });
        } catch {
          locationSyncFailed = true;
        }
      }
      if (result.avatarUploaded) {
        await AsyncStorage.setItem(PROFILE_IMAGE_CHANGED_AT_KEY, String(Date.now()));
      }
      if (result.avatarError) {
        showToast(result.avatarError, "warning");
      } else if (locationSyncFailed) {
        showToast("Profile saved, but GPS coordinates could not be synced right now.", "warning");
      }
      await AsyncStorage.setItem("mk_profile_extras", JSON.stringify({ gender, university, customUniversity, school, interests, hobbies }));
      void refreshProfile?.().catch(() => {});
      if (Platform.OS !== "web") await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showSuccess(
        "Profile Updated!",
        result.avatarError
          ? "Profile details saved. Avatar update was blocked for now."
          : "Your profile has been saved successfully.",
      );
      navTimerRef.current = setTimeout(() => safeBack(), 2200);
    } catch { showToast("Failed to update profile.", "error"); }
    finally { setSaving(false); }
  }

  const displayUniv = university === "Other (mention below)" ? (customUniversity || "Other") : university;

  return (
    <View style={[s.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={{ paddingBottom: 100 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {/* Header */}
        <LinearGradient colors={[colors.gradient1, colors.gradient2]} style={[s.header, { paddingTop: topInset + 10 }]}>
          <View style={s.headerRow}>
            <Pressable style={s.backBtn} onPress={() => safeBack()}>
              <Ionicons name="arrow-back" size={20} color="#fff" />
            </Pressable>
            <Text style={s.headerTitle}>Edit Profile</Text>
            <Pressable style={[s.saveBtn, { opacity: saving ? 0.7 : 1 }]} onPress={handleSave} disabled={saving}>
              {saving ? <ActivityIndicator size="small" color="#fff" /> : <Text style={s.saveBtnText}>Save</Text>}
            </Pressable>
          </View>

          {/* Avatar */}
          <View style={{ alignItems: "center", paddingBottom: 4 }}>
            <Pressable testID="edit-profile-avatar-button" style={s.avatarWrap} onPress={pickPhoto} disabled={uploading}>
              {imageUri
                ? <Image source={{ uri: imageUri }} style={s.avatar} contentFit="cover" cachePolicy="memory-disk" />
                : <View style={[s.avatar, { backgroundColor: "rgba(255,255,255,0.25)", alignItems: "center", justifyContent: "center" }]}>
                  <Text style={s.avatarLetter}>{(name || "U").charAt(0).toUpperCase()}</Text>
                </View>
              }
              <View style={s.cameraBtn}>
                {uploading ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="camera" size={14} color="#fff" />}
              </View>
            </Pressable>
            <Text style={s.changePhotoText}>Tap to change photo</Text>
          </View>
        </LinearGradient>

        <View style={s.content}>
          {/* ── Basic Info ── */}
          <SectionTitle icon="person" title="Basic Information" colors={colors} />
          <View style={[s.card, { backgroundColor: colors.card }]}>
            <Field label="Full Name *" icon="person-outline" value={name} onChangeText={setName} placeholder="Your full name" colors={colors} />
            <Field label="Email Address (read-only)" icon="mail-outline" value={email} onChangeText={() => { }} placeholder="name@email.com" keyboardType="email-address" editable={false} colors={colors} />
            <Field label="Phone Number *" icon="call-outline" value={phone} onChangeText={setPhone} placeholder="+977-XXXXXXXXXX" keyboardType="phone-pad" colors={colors} />
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: -4, marginBottom: 10, paddingHorizontal: 4 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                <Ionicons name={profile.phoneVerified ? "checkmark-circle" : "shield-outline"} size={14} color={profile.phoneVerified ? "#25D366" : colors.textTertiary} />
                <Text style={{ fontSize: 11, fontFamily: "Poppins_500Medium", color: profile.phoneVerified ? "#25D366" : colors.textTertiary }}>
                  {profile.phoneVerified ? "WhatsApp Verified" : "Unverified Phone"}
                </Text>
              </View>
              <Pressable
                style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: profile.phoneVerified ? "#25D36615" : "#25D366", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 }}
                onPress={() => router.push("/verify-phone" as any)}
              >
                <Ionicons name="logo-whatsapp" size={13} color={profile.phoneVerified ? "#25D366" : "#fff"} />
                <Text style={{ fontSize: 11, fontFamily: "Poppins_600SemiBold", color: profile.phoneVerified ? "#25D366" : "#fff" }}>
                  {profile.phoneVerified ? "Manage" : "Verify on WhatsApp"}
                </Text>
              </Pressable>
            </View>
            <Field label="Address / City" icon="location-outline" value={address} onChangeText={setAddress} placeholder="e.g. Imadol, Gwarko, Lalitpur" colors={colors} />
            <Field label="Detected Exact Location" icon="navigate-circle-outline" value={exactLocation || "Not detected yet"} onChangeText={() => { }} editable={false} colors={colors} />
            <Field label="Coordinates" icon="locate-outline" value={coordinatesLabel || "Not detected yet"} onChangeText={() => { }} editable={false} colors={colors} />
            <Field label="Device Model" icon="phone-portrait-outline" value={deviceInfo || "Unknown"} onChangeText={() => { }} editable={false} colors={colors} />
            {/* Retry path: detection also runs on mount, but a denied permission or a failed
                reverse-geocode left the user with no way to try again. */}
            <Pressable
                style={[s.locationBtn, { backgroundColor: colors.primary, opacity: locating ? 0.7 : 1 }]}
                onPress={() => detectCurrentLocation(true)}
                disabled={locating}
              >
                {locating ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="locate" size={15} color="#fff" />
                    <Text style={s.locationBtnText}>Use Current Exact Location</Text>
                  </>
                )}
              </Pressable>
            <Field label="About You" icon="document-text-outline" value={bio} onChangeText={setBio} placeholder="Tell buyers/sellers about yourself..." colors={colors} multiline />
          </View>

          {/* ── Gender ── */}
          <SectionTitle icon="male-female" title="Gender" colors={colors} />
          <View style={[s.card, { backgroundColor: colors.card }]}>
            <View style={s.chips}>
              {GENDER_OPTIONS.map(g => (
                <Pressable key={g} style={[s.chip, { borderColor: gender === g ? colors.primary : colors.border, backgroundColor: gender === g ? colors.primary : colors.background }]} onPress={() => setGender(g)}>
                  <Text style={[s.chipText, { color: gender === g ? "#fff" : colors.textSecondary }]}>{g}</Text>
                </Pressable>
              ))}
            </View>
          </View>

          {/* ── Education ── */}
          <SectionTitle icon="school" title="Education" colors={colors} />
          <View style={[s.card, { backgroundColor: colors.card }]}>
            <Text style={[f.label, { color: colors.textSecondary }]}>College / University</Text>
            {/* FIXED: tap opens a proper Modal — NOT inline below school input */}
            <Pressable
              style={[s.pickerTrigger, { backgroundColor: colors.inputBg, borderColor: colors.border }]}
              onPress={() => setShowUnivModal(true)}
            >
              <Ionicons name="school-outline" size={15} color={colors.primary} />
              <Text style={[s.pickerTriggerText, { color: displayUniv ? colors.textPrimary : colors.textTertiary, flex: 1 }]} numberOfLines={1}>
                {displayUniv || "Select your university"}
              </Text>
              <Ionicons name="chevron-down" size={14} color={colors.textTertiary} />
            </Pressable>

            {university === "Other (mention below)" && (
              <Field label="Specify University" icon="create-outline" value={customUniversity} onChangeText={setCustomUniversity} placeholder="Enter university name" colors={colors} />
            )}

            <Field label="School" icon="library-outline" value={school} onChangeText={setSchool} placeholder="e.g. XYZ Secondary School" colors={colors} />
          </View>

          {/* ── Interests ── */}
          <SectionTitle icon="heart" title="Book Interests" colors={colors} />
          <View style={[s.card, { backgroundColor: colors.card }]}>
            <Text style={[s.subLabel, { color: colors.textTertiary }]}>Select genres you love</Text>
            <View style={s.chips}>
              {INTEREST_OPTIONS.map(item => (
                <Pressable key={item} style={[s.chip, { borderColor: interests.includes(item) ? colors.primary : colors.border, backgroundColor: interests.includes(item) ? colors.primary : colors.background }]} onPress={() => toggleInterest(item)}>
                  <Text style={[s.chipText, { color: interests.includes(item) ? "#fff" : colors.textSecondary }]}>{item}</Text>
                </Pressable>
              ))}
            </View>
            <View style={{ marginTop: 10 }}>
              <Field label="Other Hobbies" icon="musical-notes-outline" value={hobbies} onChangeText={setHobbies} placeholder="e.g. Reading, Photography..." colors={colors} />
            </View>
          </View>

          {/* Phone notice */}
          <View style={[s.notice, { backgroundColor: colors.primary + "12", borderColor: colors.primary + "40" }]}>
            <Ionicons name="information-circle" size={16} color={colors.primary} />
            <Text style={[s.noticeText, { color: colors.primary }]}>Phone number is required to sell books. You can still buy books without adding a phone number.</Text>
          </View>
        </View>
      </ScrollView>

      {/* ── University Picker Modal — PROPER MODAL, not inline ── */}
      <Modal visible={showUnivModal} transparent animationType="slide" onRequestClose={() => setShowUnivModal(false)}>
        <View style={s.modalOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setShowUnivModal(false)} />
          <View style={[s.modalSheet, { backgroundColor: colors.surface }]}>
            <View style={[s.modalHeader, { borderBottomColor: colors.border }]}>
              <Text style={[s.modalTitle, { color: colors.textPrimary }]}>Select University</Text>
              <Pressable onPress={() => setShowUnivModal(false)} hitSlop={10}>
                <Ionicons name="close" size={20} color={colors.textPrimary} />
              </Pressable>
            </View>
            <FlatList
              data={NEPAL_UNIVERSITIES}
              keyExtractor={i => i}
              showsVerticalScrollIndicator={false}
              renderItem={({ item }) => (
                <Pressable
                  style={[s.modalItem, { borderBottomColor: colors.border, backgroundColor: university === item ? colors.primary + "12" : "transparent" }]}
                  onPress={() => { setUniversity(item); setShowUnivModal(false); }}
                >
                  <Text style={[s.modalItemText, { color: university === item ? colors.primary : colors.textPrimary }]} numberOfLines={2}>{item}</Text>
                  {university === item && <Ionicons name="checkmark-circle" size={16} color={colors.primary} />}
                </Pressable>
              )}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const f = StyleSheet.create({
  wrap: { marginBottom: 10 },
  label: { fontSize: 11, fontFamily: "Poppins_600SemiBold", marginBottom: 5 },
  row: { flexDirection: "row", alignItems: "flex-start", gap: 9, borderRadius: 10, borderWidth: 1.5, paddingHorizontal: 12, paddingVertical: 9, minHeight: 42 },
  input: { flex: 1, fontSize: 13, fontFamily: "Poppins_400Regular" },
});
const s = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingBottom: 20 },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 18, paddingBottom: 14 },
  backBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 17, fontFamily: "Poppins_700Bold", color: "#fff" },
  saveBtn: { backgroundColor: "rgba(255,255,255,0.25)", borderRadius: 18, paddingHorizontal: 16, paddingVertical: 7 },
  saveBtnText: { color: "#fff", fontFamily: "Poppins_700Bold", fontSize: 13 },
  avatarWrap: { position: "relative", marginBottom: 5 },
  avatar: { width: 82, height: 82, borderRadius: 41, borderWidth: 2.5, borderColor: "#fff" },
  avatarLetter: { fontSize: 32, fontFamily: "Poppins_700Bold", color: "#fff" },
  cameraBtn: { position: "absolute", bottom: 0, right: 0, backgroundColor: "rgba(0,0,0,0.65)", width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  changePhotoText: { color: "rgba(255,255,255,0.85)", fontSize: 11, fontFamily: "Poppins_400Regular" },
  content: { padding: 14, gap: 2, width: "100%", maxWidth: 520, alignSelf: "center" },
  card: { borderRadius: 14, padding: 14, marginBottom: 2, elevation: 1, shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.04, shadowRadius: 3 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 18, borderWidth: 1.5 },
  chipText: { fontSize: 12, fontFamily: "Poppins_600SemiBold" },
  subLabel: { fontSize: 11, fontFamily: "Poppins_400Regular", marginBottom: 8 },
  pickerTrigger: { flexDirection: "row", alignItems: "center", gap: 9, borderRadius: 10, borderWidth: 1.5, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 10 },
  pickerTriggerText: { fontSize: 13, fontFamily: "Poppins_400Regular" },
  locationBtn: {
    marginBottom: 10,
    borderRadius: 10,
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 12,
  },
  locationBtnText: { color: "#fff", fontFamily: "Poppins_700Bold", fontSize: 12 },
  notice: { flexDirection: "row", alignItems: "flex-start", gap: 8, padding: 12, borderRadius: 12, borderWidth: 1, marginTop: 6 },
  noticeText: { flex: 1, fontSize: 12, fontFamily: "Poppins_500Medium", lineHeight: 17 },
  // Modal
  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" },
  modalSheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: "70%", elevation: 20, paddingBottom: 30 },
  modalHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 16, borderBottomWidth: 1 },
  modalTitle: { fontSize: 16, fontFamily: "Poppins_700Bold" },
  modalItem: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 18, paddingVertical: 13, borderBottomWidth: 1 },
  modalItemText: { fontSize: 13, fontFamily: "Poppins_500Medium", flex: 1, marginRight: 8 },
});
