import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  TextInput,
  ActivityIndicator,
  Platform,
  KeyboardAvoidingView,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import { safeBack } from "@/lib/navigation";
import { useSessionState } from "@/context/AppContext";
import { useMUI } from "@/components/MaterialUI";
import { normalizePhoneToE164 } from "@/lib/phone-verification";

type VerificationMode = "whatsapp" | "sms";

export default function VerifyPhoneScreen() {
  const insets = useSafeAreaInsets();
  const {
    profile,
    colors,
    isLoggedIn,
    verifyPhoneSendCode,
    verifyPhoneCheckCode,
    verifyWhatsAppSendCode,
    verifyWhatsAppCheckCode,
  } = useSessionState();
  const { showToast, showSuccess, showWarning } = useMUI();
  const topInset = Platform.OS === "web" ? 67 : insets.top;

  const [mode, setMode] = useState<VerificationMode>("whatsapp");
  const [phoneNumber, setPhoneNumber] = useState(
    profile.phone ? profile.phone.replace(/^\+977/, "") : ""
  );
  const [countryCode] = useState("+977");
  const [step, setStep] = useState<"input" | "verify">("input");
  const [code, setCode] = useState(["", "", "", "", "", ""]);
  const [loading, setLoading] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [inlineError, setInlineError] = useState("");
  const inputRefs = useRef<(TextInput | null)[]>([]);
  const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function handleModeSwitch(nextMode: VerificationMode) {
    if (nextMode === mode || loading) return;
    setMode(nextMode);
    setStep("input");
    setCode(["", "", "", "", "", ""]);
    setCountdown(0);
    setInlineError("");
  }

  // Clear the post-verify redirect if the user leaves first — prevents a stale safeBack("/login").
  useEffect(
    () => () => {
      if (navTimerRef.current) clearTimeout(navTimerRef.current);
    },
    [],
  );

  const isAlreadyVerified = Boolean(profile.phoneVerified && profile.phone);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    if (countdown > 0) {
      timer = setTimeout(() => setCountdown(countdown - 1), 1000);
    }
    return () => clearTimeout(timer);
  }, [countdown]);

  const fullPhone = `${countryCode}${phoneNumber.trim()}`;

  async function handleSendCode() {
    setInlineError("");
    if (!isLoggedIn) {
      showWarning("Sign In Required", "Please sign in to verify your phone number.");
      return;
    }
    const rawNumber = phoneNumber.trim();
    if (!rawNumber) {
      showWarning("Phone Required", "Please enter your mobile phone number.");
      return;
    }

    const normalized = normalizePhoneToE164(fullPhone);
    if (!normalized) {
      showWarning(
        "Invalid Number",
        "Please enter a valid phone number (e.g. 98XXXXXXXX for Nepal)."
      );
      return;
    }

    setLoading(true);
    try {
      if (mode === "whatsapp") {
        const result = await verifyWhatsAppSendCode(normalized);
        if (result.ok) {
          if (Platform.OS !== "web") {
            await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          }
          setCode(["", "", "", "", "", ""]);
          setStep("verify");
          setCountdown(60);
          setTimeout(() => inputRefs.current[0]?.focus(), 120);
          showSuccess(
            "WhatsApp Code Sent",
            result.message || "A 6-digit verification code has been sent to your WhatsApp."
          );
        } else {
          setInlineError(result.message || "Unable to send WhatsApp code.");
          showWarning("Verification Notice", result.message || "Unable to send WhatsApp code.");
        }
      } else {
        const result = await verifyPhoneSendCode(normalized);
        if (result.ok) {
          if (Platform.OS !== "web") {
            await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          }
          setCode(["", "", "", "", "", ""]);
          setStep("verify");
          setCountdown(60);
          setTimeout(() => inputRefs.current[0]?.focus(), 120);
          showSuccess("SMS Sent", "A 6-digit SMS verification code has been sent.");
        } else {
          setInlineError(result.message || "Unable to send SMS code.");
          showWarning("SMS Notice", result.message || "Unable to send SMS code.");
        }
      }
    } catch (err: any) {
      setInlineError(err?.message || "Failed to initiate verification.");
      showToast(err?.message || "Failed to initiate verification.", "error");
    } finally {
      setLoading(false);
    }
  }

  function handleCodeChange(text: string, index: number) {
    if (inlineError) setInlineError("");
    const digits = text.replace(/\D/g, "");
    if (!digits) {
      const next = [...code];
      next[index] = "";
      setCode(next);
      return;
    }
    // Support pasting a full/partial OTP code directly into any digit box.
    if (digits.length > 1) {
      const next = [...code];
      let lastFilled = index;
      for (let i = 0; i < digits.length && index + i < 6; i++) {
        next[index + i] = digits[i];
        lastFilled = index + i;
      }
      setCode(next);
      inputRefs.current[Math.min(5, lastFilled)]?.focus();
      return;
    }

    const newCode = [...code];
    newCode[index] = digits;
    setCode(newCode);

    // Auto-advance to next input
    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  }

  function handleKeyPress(e: any, index: number) {
    if (e.nativeEvent.key === "Backspace" && !code[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  }

  async function handleVerifyCode() {
    const enteredCode = code.join("");
    if (enteredCode.length !== 6) {
      showWarning("Incomplete Code", "Please enter the full 6-digit verification code.");
      return;
    }

    const normalized = normalizePhoneToE164(fullPhone);
    if (!normalized) {
      showWarning("Error", "Invalid phone number reference.");
      return;
    }

    setLoading(true);
    try {
      let result;
      if (mode === "whatsapp") {
        result = await verifyWhatsAppCheckCode(enteredCode, normalized);
      } else {
        result = await verifyPhoneCheckCode(enteredCode, normalized);
      }

      if (result.ok) {
        if (Platform.OS !== "web") {
          await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        }
        // Sync profile state with verified phone
        showSuccess(
          "Verified!",
          `Your phone number ${normalized} has been successfully verified via ${
            mode === "whatsapp" ? "WhatsApp" : "SMS"
          }.`
        );

        navTimerRef.current = setTimeout(() => {
          safeBack("/login");
        }, 2000);
      } else {
        if (Platform.OS !== "web") {
          await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        }
        setInlineError(result.message || "Invalid verification code.");
        showWarning("Verification Failed", result.message || "Invalid verification code.");
      }
    } catch (err: any) {
      setInlineError(err?.message || "Failed to verify code.");
      showToast(err?.message || "Failed to verify code.", "error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.background }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={{ paddingBottom: 60 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Header */}
        <LinearGradient
          colors={[colors.gradient1, colors.gradient2]}
          style={[styles.header, { paddingTop: topInset + 10 }]}
        >
          <View style={styles.headerRow}>
            <Pressable style={styles.backBtn} onPress={() => safeBack("/login")}>
              <Ionicons name="arrow-back" size={20} color="#fff" />
            </Pressable>
            <Text style={styles.headerTitle}>Phone & WhatsApp Verification</Text>
            <View style={{ width: 36 }} />
          </View>

          <View style={styles.headerInfo}>
            <View style={styles.waBadgeLarge}>
              <Ionicons name="logo-whatsapp" size={32} color="#25D366" />
            </View>
            <Text style={styles.headerSubtitle}>
              {isAlreadyVerified
                ? "Your phone number is verified"
                : "Secure your MeroKitab account"}
            </Text>
            <Text style={styles.headerDescription}>
              Verified phone numbers get verified seller badges, fast checkout, and direct buyer connections.
            </Text>
          </View>
        </LinearGradient>

        <View style={styles.content}>
          {/* Current Status Card */}
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.statusRow}>
              <View style={styles.statusLeft}>
                <Ionicons
                  name={isAlreadyVerified ? "checkmark-circle" : "alert-circle"}
                  size={24}
                  color={isAlreadyVerified ? "#25D366" : "#E5A93C"}
                />
                <View>
                  <Text style={[styles.statusTitle, { color: colors.textPrimary }]}>
                    {isAlreadyVerified ? "Verified Account" : "Phone Unverified"}
                  </Text>
                  <Text style={[styles.statusSubtitle, { color: colors.textSecondary }]}>
                    {profile.phone ? profile.phone : "No phone number added"}
                  </Text>
                </View>
              </View>
              {isAlreadyVerified && (
                <View style={styles.verifiedTag}>
                  <Text style={styles.verifiedTagText}>Active</Text>
                </View>
              )}
            </View>
          </View>

          {/* Mode Selector */}
          <View style={[styles.modeToggleContainer, { backgroundColor: colors.card }]}>
            <Pressable
              style={[
                styles.modeBtn,
                mode === "whatsapp" && { backgroundColor: "#25D366" },
              ]}
              onPress={() => handleModeSwitch("whatsapp")}
            >
              <Ionicons
                name="logo-whatsapp"
                size={18}
                color={mode === "whatsapp" ? "#fff" : colors.textSecondary}
              />
              <Text
                style={[
                  styles.modeBtnText,
                  { color: mode === "whatsapp" ? "#fff" : colors.textSecondary },
                ]}
              >
                WhatsApp (Instant)
              </Text>
            </Pressable>

            <Pressable
              style={[
                styles.modeBtn,
                mode === "sms" && { backgroundColor: colors.primary },
              ]}
              onPress={() => handleModeSwitch("sms")}
            >
              <Ionicons
                name="chatbubble-ellipses-outline"
                size={18}
                color={mode === "sms" ? "#fff" : colors.textSecondary}
              />
              <Text
                style={[
                  styles.modeBtnText,
                  { color: mode === "sms" ? "#fff" : colors.textSecondary },
                ]}
              >
                SMS OTP
              </Text>
            </Pressable>
          </View>

          {/* Step 1: Input Phone */}
          {step === "input" && (
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.sectionHeading, { color: colors.textPrimary }]}>
                {mode === "whatsapp" ? "Enter your WhatsApp Number" : "Enter your Phone Number"}
              </Text>
              <Text style={[styles.sectionSub, { color: colors.textTertiary }]}>
                {mode === "whatsapp"
                  ? "We will send a 6-digit verification code to your WhatsApp number."
                  : "We will send an SMS with a 6-digit verification code."}
              </Text>

              <View style={styles.phoneInputRow}>
                <View
                  style={[
                    styles.countryCodeBox,
                    { backgroundColor: colors.inputBg, borderColor: colors.border },
                  ]}
                >
                  <Text style={[styles.countryCodeText, { color: colors.textPrimary }]}>
                    🇳🇵 {countryCode}
                  </Text>
                </View>

                <View
                  style={[
                    styles.phoneBox,
                    { backgroundColor: colors.inputBg, borderColor: colors.border },
                  ]}
                >
                  <TextInput
                    style={[styles.phoneTextInput, { color: colors.textPrimary }]}
                    placeholder="98XXXXXXXX"
                    placeholderTextColor={colors.textTertiary}
                    value={phoneNumber}
                    onChangeText={setPhoneNumber}
                    keyboardType="phone-pad"
                    maxLength={15}
                  />
                </View>
              </View>

              <Pressable
                style={[
                  styles.actionButton,
                  {
                    backgroundColor: mode === "whatsapp" ? "#25D366" : colors.primary,
                    opacity: loading ? 0.7 : 1,
                  },
                ]}
                onPress={handleSendCode}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons
                      name={mode === "whatsapp" ? "logo-whatsapp" : "send"}
                      size={18}
                      color="#fff"
                    />
                    <Text style={styles.actionButtonText}>
                      {mode === "whatsapp" ? "Verify with WhatsApp" : "Send SMS Code"}
                    </Text>
                  </>
                )}
              </Pressable>
            </View>
          )}

          {/* Step 2: Verify Code */}
          {step === "verify" && (
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.stepHeader}>
                <Text style={[styles.sectionHeading, { color: colors.textPrimary }]}>
                  Enter Verification Code
                </Text>
                <Pressable onPress={() => { setStep("input"); setCode(["", "", "", "", "", ""]); setInlineError(""); }} hitSlop={10}>
                  <Text style={[styles.changeNumberText, { color: colors.primary }]}>Change</Text>
                </Pressable>
              </View>

              <Text style={[styles.sectionSub, { color: colors.textTertiary }]}>
                Sent to <Text style={{ fontFamily: "Poppins_600SemiBold" }}>{fullPhone}</Text> via{" "}
                {mode === "whatsapp" ? "WhatsApp" : "SMS"}.
              </Text>

              {/* 6-digit Code Inputs */}
              <View style={styles.codeRow}>
                {code.map((digit, index) => (
                  <TextInput
                    key={index}
                    ref={(ref) => {
                      inputRefs.current[index] = ref;
                    }}
                    style={[
                      styles.codeBox,
                      {
                        backgroundColor: colors.inputBg,
                        borderColor: digit ? (mode === "whatsapp" ? "#25D366" : colors.primary) : colors.border,
                        color: colors.textPrimary,
                      },
                    ]}
                    value={digit}
                    onChangeText={(text) => handleCodeChange(text, index)}
                    onKeyPress={(e) => handleKeyPress(e, index)}
                    keyboardType="number-pad"
                    maxLength={6}
                    selectTextOnFocus
                  />
                ))}
              </View>

              {inlineError ? (
                <Text style={{ color: colors.error || "#EF4444", fontSize: 12, fontFamily: "Poppins_500Medium", textAlign: "center", marginBottom: 12, marginTop: -10 }}>
                  {inlineError}
                </Text>
              ) : null}

              {/* Verify Button */}
              <Pressable
                style={[
                  styles.actionButton,
                  {
                    backgroundColor: mode === "whatsapp" ? "#25D366" : colors.primary,
                    opacity: loading ? 0.7 : 1,
                  },
                ]}
                onPress={handleVerifyCode}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="checkmark-done-circle" size={20} color="#fff" />
                    <Text style={styles.actionButtonText}>Confirm & Verify</Text>
                  </>
                )}
              </Pressable>

              {/* Resend Countdown */}
              <View style={styles.resendRow}>
                {countdown > 0 ? (
                  <Text style={[styles.countdownText, { color: colors.textTertiary }]}>
                    Resend code in {countdown}s
                  </Text>
                ) : (
                  <Pressable onPress={handleSendCode} disabled={loading}>
                    <Text style={[styles.resendBtnText, { color: colors.primary }]}>
                      Didn&apos;t get code? Resend
                    </Text>
                  </Pressable>
                )}
              </View>
            </View>
          )}

          {/* Benefits Info Box */}
          <View style={[styles.benefitsBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.benefitsTitle, { color: colors.textPrimary }]}>
              Why verify on WhatsApp?
            </Text>
            <View style={styles.benefitItem}>
              <Ionicons name="shield-checkmark" size={16} color="#25D366" />
              <Text style={[styles.benefitText, { color: colors.textSecondary }]}>
                Instant verified badge displayed next to all your book listings.
              </Text>
            </View>
            <View style={styles.benefitItem}>
              <Ionicons name="flash" size={16} color="#25D366" />
              <Text style={[styles.benefitText, { color: colors.textSecondary }]}>
                Faster order notifications and buyer communications directly.
              </Text>
            </View>
            <View style={styles.benefitItem}>
              <Ionicons name="lock-closed" size={16} color="#25D366" />
              <Text style={[styles.benefitText, { color: colors.textSecondary }]}>
                Protects your account against unauthorized access with Supabase security.
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingBottom: 24, paddingHorizontal: 16 },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    fontSize: 16,
    fontFamily: "Poppins_700Bold",
    color: "#fff",
  },
  headerInfo: {
    alignItems: "center",
    paddingHorizontal: 16,
  },
  waBadgeLarge: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
    elevation: 3,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
  },
  headerSubtitle: {
    fontSize: 18,
    fontFamily: "Poppins_700Bold",
    color: "#fff",
    textAlign: "center",
  },
  headerDescription: {
    fontSize: 12,
    fontFamily: "Poppins_400Regular",
    color: "rgba(255,255,255,0.88)",
    textAlign: "center",
    marginTop: 4,
    lineHeight: 18,
  },
  content: {
    padding: 16,
    gap: 16,
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
  },
  card: {
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    elevation: 1,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  statusLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  statusTitle: {
    fontSize: 14,
    fontFamily: "Poppins_600SemiBold",
  },
  statusSubtitle: {
    fontSize: 12,
    fontFamily: "Poppins_400Regular",
  },
  verifiedTag: {
    backgroundColor: "#25D36620",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#25D366",
  },
  verifiedTagText: {
    color: "#25D366",
    fontSize: 11,
    fontFamily: "Poppins_600SemiBold",
  },
  modeToggleContainer: {
    flexDirection: "row",
    borderRadius: 12,
    padding: 4,
    gap: 6,
  },
  modeBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 10,
    borderRadius: 10,
  },
  modeBtnText: {
    fontSize: 12,
    fontFamily: "Poppins_600SemiBold",
  },
  sectionHeading: {
    fontSize: 15,
    fontFamily: "Poppins_700Bold",
    marginBottom: 4,
  },
  sectionSub: {
    fontSize: 12,
    fontFamily: "Poppins_400Regular",
    lineHeight: 18,
    marginBottom: 14,
  },
  phoneInputRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 16,
  },
  countryCodeBox: {
    borderRadius: 12,
    borderWidth: 1.5,
    paddingHorizontal: 12,
    justifyContent: "center",
    alignItems: "center",
    height: 48,
  },
  countryCodeText: {
    fontSize: 13,
    fontFamily: "Poppins_600SemiBold",
  },
  phoneBox: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1.5,
    paddingHorizontal: 12,
    justifyContent: "center",
    height: 48,
  },
  phoneTextInput: {
    fontSize: 15,
    fontFamily: "Poppins_500Medium",
  },
  actionButton: {
    height: 48,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  actionButtonText: {
    color: "#fff",
    fontSize: 14,
    fontFamily: "Poppins_700Bold",
  },
  stepHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  changeNumberText: {
    fontSize: 12,
    fontFamily: "Poppins_600SemiBold",
  },
  waHelperBox: {
    backgroundColor: "#25D36615",
    borderWidth: 1,
    borderColor: "#25D36640",
    borderRadius: 12,
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
  },
  waHelperTitle: {
    fontSize: 12,
    fontFamily: "Poppins_700Bold",
    color: "#25D366",
  },
  waHelperSub: {
    fontSize: 11,
    fontFamily: "Poppins_500Medium",
    color: "#128C7E",
    marginTop: 2,
  },
  openWaBtn: {
    backgroundColor: "#25D366",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  openWaBtnText: {
    color: "#fff",
    fontSize: 11,
    fontFamily: "Poppins_700Bold",
  },
  codeRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 20,
    gap: 6,
  },
  codeBox: {
    flex: 1,
    height: 52,
    borderRadius: 10,
    borderWidth: 1.5,
    textAlign: "center",
    fontSize: 20,
    fontFamily: "Poppins_700Bold",
  },
  resendRow: {
    alignItems: "center",
    marginTop: 14,
  },
  countdownText: {
    fontSize: 12,
    fontFamily: "Poppins_400Regular",
  },
  resendBtnText: {
    fontSize: 12,
    fontFamily: "Poppins_600SemiBold",
  },
  benefitsBox: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  benefitsTitle: {
    fontSize: 13,
    fontFamily: "Poppins_700Bold",
    marginBottom: 4,
  },
  benefitItem: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  benefitText: {
    flex: 1,
    fontSize: 12,
    fontFamily: "Poppins_400Regular",
    lineHeight: 17,
  },
});
