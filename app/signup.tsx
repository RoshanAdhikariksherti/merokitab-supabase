import React, { useEffect, useState, useRef } from "react";
import {
  View, Text, StyleSheet, TextInput, Pressable, Platform,
  KeyboardAvoidingView, ScrollView, ActivityIndicator, Animated,
} from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router, useLocalSearchParams } from "expo-router";
import { useSessionState } from "@/context/AppContext";
import { useMUI } from "@/components/MaterialUI";
import { trackButtonClick, trackFunnelStep } from "@/lib/analytics";
import { useAnimatedValue } from "@/hooks/useAnimatedValue";

const NATIVE_DRIVER = Platform.OS !== "web";

function Field({ icon, placeholder, value, onChangeText, secureTextEntry, keyboardType, autoCapitalize, rightIcon, onRightIcon, colors, inputTestID }: any) {
  return (
    <View style={[fld.wrap, { backgroundColor: colors.inputBg, borderColor: colors.border }]}>
      <Ionicons name={icon} size={18} color={colors.primary} />
      <TextInput
        testID={inputTestID}
        style={[fld.input, { color: colors.textPrimary }]}
        placeholder={placeholder} placeholderTextColor={colors.textTertiary}
        value={value} onChangeText={onChangeText}
        secureTextEntry={secureTextEntry} keyboardType={keyboardType ?? "default"}
        autoCapitalize={autoCapitalize ?? "sentences"} autoCorrect={false}
      />
      {rightIcon && (
        <Pressable onPress={onRightIcon} hitSlop={10}>
          <Ionicons name={rightIcon} size={18} color={colors.textSecondary} />
        </Pressable>
      )}
    </View>
  );
}

// Supabase email OTPs are 6 digits as configured in supabase/config.toml
const OTP_LENGTH = 6;

function OtpInput({ value, onChange, colors }: { value: string; onChange: (v: string) => void; colors: any }) {
  const refs = useRef<(TextInput | null)[]>([]);
  const digits = value.padEnd(OTP_LENGTH, " ").split("").slice(0, OTP_LENGTH);
  function handleKey(idx: number, char: string) {
    const clean = char.replace(/[^0-9]/g, "").slice(-1);
    const arr = value.padEnd(OTP_LENGTH, "").split("");
    if (clean) {
      arr[idx] = clean;
      onChange(arr.join("").replace(/ /g, ""));
      if (idx < OTP_LENGTH - 1) refs.current[idx + 1]?.focus();
    } else {
      arr[idx] = "";
      onChange(arr.join("").replace(/ /g, ""));
      if (idx > 0) refs.current[idx - 1]?.focus();
    }
  }
  return (
    <View style={otp.row}>
      {digits.map((d, i) => (
        <TextInput key={i} ref={el => { refs.current[i] = el; }}
          style={[otp.box, { borderColor: d.trim() ? colors.primary : colors.border, backgroundColor: colors.inputBg, color: colors.textPrimary }]}
          value={d.trim()} onChangeText={c => handleKey(i, c)}
          maxLength={1} keyboardType="numeric" textAlign="center" />
      ))}
    </View>
  );
}

type Step = "form" | "verify";

export default function SignupScreen() {
  const params = useLocalSearchParams<{ token?: string; email?: string }>();
  // Only the address may be carried in by a link. A link must never hand over the code as
  // well: `?email=<attacker>&token=<their code>` would then verify the attacker's account
  // on this device and hand the victim a session for it (login CSRF / session fixation).
  // The code is always typed by whoever holds the mailbox, and the verify step is reached
  // only from a signup started here.
  const prefilledEmail = typeof params.email === "string" ? params.email.trim() : "";
  const { signup, googleLogin, verifySignupOtp, resendSignupCode, colors } = useSessionState();
  const { showToast, showSuccess } = useMUI();
  const [name, setName] = useState(""); const [email, setEmail] = useState(prefilledEmail); const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPw, setShowPw] = useState(false); const [showConfirmPw, setShowConfirmPw] = useState(false); const [loading, setLoading] = useState(false);
  const [gLoading, setGLoading] = useState(false);
  const [step, setStep] = useState<Step>("form");
  const [otp, setOtp] = useState(""); const [verifying, setVerifying] = useState(false); const [resending, setResending] = useState(false);
  const slideX = useAnimatedValue(0);
  const signupCompletedRef = useRef(false);
  const verificationCompletedRef = useRef(false);
  const stepRef = useRef<Step>("form");
  const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Clear the post-verification redirect if the user leaves the screen first, so a stale
  // navigation can't fire against an unmounted screen (double-nav / wrong route).
  useEffect(
    () => () => {
      if (navTimerRef.current) clearTimeout(navTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    stepRef.current = step;
  }, [step]);

  useEffect(() => {
    void trackFunnelStep("signup", "screen_enter", {
      screenName: "/signup",
      ...(params.email ? { source: "deep_link" } : {}),
    });
    return () => {
      if (!signupCompletedRef.current) {
        void trackFunnelStep("signup", "drop_off", { reason: "left_signup_screen", step: stepRef.current });
      }
      if (stepRef.current === "verify" && !verificationCompletedRef.current) {
        void trackFunnelStep("signup_verification", "drop_off", { reason: "left_verification_screen" });
      }
    };
  }, []);

  function animToStep(s: Step) {
    const dir = s === "verify" ? 300 : -300;
    slideX.setValue(dir);
    setStep(s);
    Animated.spring(slideX, { toValue: 0, useNativeDriver: NATIVE_DRIVER, tension: 60, friction: 9 }).start();
    if (s === "verify") {
      void trackFunnelStep("signup_verification", "started", { source: "post_signup" });
    }
  }

  async function handleSignup() {
    void trackButtonClick("signup_submit_tap", { screenName: "/signup" });
    if (!name.trim() || !email.trim() || !password.trim() || !confirmPassword.trim()) {
      void trackFunnelStep("signup", "validation_failed_ui", { reason: "missing_fields" });
      showToast("Please fill in all fields.", "warning");
      return;
    }
    if (password.length < 8) {
      void trackFunnelStep("signup", "validation_failed_ui", { reason: "weak_password" });
      showToast("Password must be at least 8 characters.", "warning");
      return;
    }
    if (password !== confirmPassword) {
      void trackFunnelStep("signup", "validation_failed_ui", { reason: "password_mismatch" });
      showToast("Passwords do not match.", "warning");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      void trackFunnelStep("signup", "validation_failed_ui", { reason: "invalid_email" });
      showToast("Please enter a valid email address.", "warning");
      return;
    }
    setLoading(true);
    try {
      const ok = await signup(name.trim(), email.trim(), password);
      if (ok) {
        signupCompletedRef.current = true;
        showToast("Verification code sent. Verify email to create account.", "success");
        animToStep("verify");
      }
      else showToast("Could not create account. Email may already be in use.", "error");
    } finally { setLoading(false); }
  }

  async function handleVerify() {
    void trackButtonClick("signup_verify_submit", { screenName: "/signup" });
    if (otp.length < 6) {
      void trackFunnelStep("signup_verification", "validation_failed", { reason: "otp_too_short" });
      showToast("Enter the code from your email.", "warning");
      return;
    }
    setVerifying(true);
    try {
      const result = await verifySignupOtp(email.trim(), otp);
      if (!result.ok) throw new Error(result.message || "Verification failed");
      verificationCompletedRef.current = true;
      void trackFunnelStep("signup_verification", "success");
      showSuccess("Verified! 🎉", "Your email is confirmed. Welcome to Mero Kitab!");
      navTimerRef.current = setTimeout(() => router.replace("/(tabs)"), 2200);
    } catch {
      void trackFunnelStep("signup_verification", "failed", { reason: "invalid_or_expired_code" });
      showToast("Invalid or expired code. Try again.", "error");
    }
    finally { setVerifying(false); }
  }

  async function handleResend() {
    void trackButtonClick("signup_resend_code", { screenName: "/signup" });
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      void trackFunnelStep("signup_verification", "validation_failed", { reason: "invalid_email_for_resend" });
      showToast("Enter your email first, then resend code.", "warning");
      return;
    }
    setResending(true);
    try {
      const result = await resendSignupCode(email.trim());
      if (!result.ok) throw new Error(result.message || "Could not resend verification code.");
      showToast("Code resent to " + email, "info");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not resend verification code.";
      showToast(message, "error");
    } finally {
      setResending(false);
    }
  }

  async function handleGoogle() {
    void trackButtonClick("signup_google_tap", { screenName: "/signup" });
    setGLoading(true);
    try {
      const ok = await googleLogin();
      if (ok) {
        router.replace("/(tabs)");
        return;
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Google sign-up failed";
      showToast(msg, "error");
    } finally {
      setGLoading(false);
    }
  }

  if (step === "verify") {
    return (
      <View testID="signup-verify-screen" style={[s.container, { backgroundColor: colors.background }]}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <LinearGradient colors={[colors.gradient1, colors.gradient2]} style={s.verifyHdr}>
              <View style={[s.verifyIconWrap, { backgroundColor: "rgba(255,255,255,0.2)" }]}>
                <Ionicons name="mail" size={36} color="#fff" />
              </View>
              <Text style={s.verifyHdrTitle}>Verify Email</Text>
            </LinearGradient>
            <Animated.View style={[s.verifyCard, { backgroundColor: colors.card, transform: [{ translateX: slideX }] }]}>
              <Text style={[s.verifyTitle, { color: colors.textPrimary }]}>Check Your Inbox</Text>
              <Text style={[s.verifySub, { color: colors.textSecondary }]}>
                {email ? (
                  <>
                    We sent a verification code to{"\n"}
                    <Text style={[s.verifyEmailText, { color: colors.primary }]}>{email}</Text>
                  </>
                ) : "Enter the verification code from your email."}
              </Text>
              <OtpInput value={otp} onChange={setOtp} colors={colors} />
              <Pressable style={[s.btn, { backgroundColor: colors.primary, opacity: verifying ? 0.8 : 1 }]} onPress={handleVerify} disabled={verifying}>
                {verifying ? <ActivityIndicator color="#fff" size="small" /> : <Text style={s.btnText}>Verify Email</Text>}
              </Pressable>
              <View style={s.resendRow}>
                <Text style={[s.resendLabel, { color: colors.textSecondary }]}>Didn&apos;t receive it? </Text>
                <Pressable onPress={handleResend} disabled={resending}>
                  <Text style={[s.resendLink, { color: colors.primary }]}>{resending ? "Sending..." : "Resend Code"}</Text>
                </Pressable>
              </View>
              <Pressable
                style={s.backRow}
                onPress={() => {
                  void trackButtonClick("signup_back_to_form", { screenName: "/signup" });
                  animToStep("form");
                }}
              >
                <Ionicons name="arrow-back" size={13} color={colors.textTertiary} />
                <Text style={[s.backText, { color: colors.textTertiary }]}>Back to sign up</Text>
              </Pressable>
            </Animated.View>
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    );
  }

  return (
    <View testID="signup-screen" style={[s.container, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
          <LinearGradient colors={[colors.gradient1, colors.gradient2]} style={s.header}>
            <View style={[s.logoCircle, { backgroundColor: "rgba(255,255,255,0.2)" }]}>
              <Image source={require("../assets/images/icon.png")} style={s.appLogo} contentFit="contain" />
            </View>
            <Text style={s.logoTitle}>Join Mero Kitab</Text>
            <Text style={s.logoSub}>Nepal&apos;s biggest book community</Text>
          </LinearGradient>

          <View style={s.form}>
            <Text style={[s.title, { color: colors.textPrimary }]}>Create Account</Text>
            <Text style={[s.subtitle, { color: colors.textSecondary }]}>Takes only a minute</Text>

            <Text style={[s.label, { color: colors.textSecondary }]}>Full Name</Text>
            <Field icon="person-outline" placeholder="Your full name" value={name} onChangeText={setName} colors={colors} autoCapitalize="words" inputTestID="signup-name-input" />

            <Text style={[s.label, { color: colors.textSecondary }]}>Email</Text>
            <Field icon="mail-outline" placeholder="name@email.com" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" colors={colors} inputTestID="signup-email-input" />

            <Text style={[s.label, { color: colors.textSecondary }]}>Password</Text>
            <Field icon="lock-closed-outline" placeholder="Min. 8 characters" value={password} onChangeText={setPassword}
              secureTextEntry={!showPw} rightIcon={showPw ? "eye-off-outline" : "eye-outline"} onRightIcon={() => setShowPw(v => !v)} colors={colors} inputTestID="signup-password-input" />
            <Text style={[s.label, { color: colors.textSecondary }]}>Confirm Password</Text>
            <Field icon="shield-checkmark-outline" placeholder="Re-enter password" value={confirmPassword} onChangeText={setConfirmPassword}
              secureTextEntry={!showConfirmPw} rightIcon={showConfirmPw ? "eye-off-outline" : "eye-outline"} onRightIcon={() => setShowConfirmPw(v => !v)} colors={colors} inputTestID="signup-confirm-password-input" />

            <Pressable testID="signup-submit-button" style={({ pressed }) => [s.btn, { backgroundColor: colors.primary, opacity: loading || pressed ? 0.85 : 1 }]} onPress={handleSignup} disabled={loading}>
              {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>Sign Up</Text>}
            </Pressable>

            <View style={s.dividerRow}>
              <View style={[s.divLine, { backgroundColor: colors.border }]} />
              <Text style={[s.divText, { color: colors.textTertiary }]}>or continue with</Text>
              <View style={[s.divLine, { backgroundColor: colors.border }]} />
            </View>

            <View style={s.socialRow}>
              <Pressable
                testID="signup-google-button"
                style={({ pressed }) => [
                  s.socialBtn,
                  {
                    borderColor: colors.border,
                    backgroundColor: colors.surface,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
                onPress={handleGoogle}
                disabled={gLoading}
              >
                <Ionicons name="logo-google" size={18} color="#EA4335" />
                <Text style={[s.socialText, { color: colors.textPrimary }]}>
                  {gLoading ? "..." : "Google"}
                </Text>
              </Pressable>
            </View>

            <View style={s.loginRow}>
              <Text style={[s.loginLabel, { color: colors.textSecondary }]}>Already have an account? </Text>
              <Pressable
                testID="signup-go-login-button"
                onPress={() => {
                  void trackButtonClick("signup_go_login", { screenName: "/signup" });
                  router.push("/login");
                }}
              >
                <Text style={[s.loginLink, { color: colors.primary }]}>Log In</Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const fld = StyleSheet.create({
  wrap: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 12, borderWidth: 1.5, paddingHorizontal: 14, height: 46, marginBottom: 10 },
  input: { flex: 1, fontSize: 14, fontFamily: "Poppins_500Medium", height: "100%" },
});
const otp = StyleSheet.create({
  row: { flexDirection: "row", gap: 10, justifyContent: "center", marginVertical: 20 },
  box: { width: 44, height: 52, borderRadius: 12, borderWidth: 2, fontSize: 22, fontFamily: "Poppins_700Bold" },
});
const s = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingTop: Platform.OS === "web" ? 50 : 68, paddingBottom: 24, alignItems: "center", borderBottomLeftRadius: 30, borderBottomRightRadius: 30 },
  logoCircle: { width: 64, height: 64, borderRadius: 32, alignItems: "center", justifyContent: "center", marginBottom: 8, borderWidth: 1, borderColor: "rgba(255,255,255,0.35)" },
  appLogo: { width: 46, height: 46, borderRadius: 10 },
  logoTitle: { fontSize: 22, fontFamily: "Poppins_800ExtraBold", color: "#fff" },
  logoSub: { fontSize: 11, fontFamily: "Poppins_400Regular", color: "rgba(255,255,255,0.85)", marginTop: 2 },
  form: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 28, width: "100%", maxWidth: 480, alignSelf: "center" },
  title: { fontSize: 20, fontFamily: "Poppins_700Bold" },
  subtitle: { fontSize: 12, fontFamily: "Poppins_400Regular", marginBottom: 14 },
  label: { fontSize: 11, fontFamily: "Poppins_600SemiBold", marginBottom: 4 },
  btn: { borderRadius: 12, paddingVertical: 13, alignItems: "center", elevation: 3, boxShadow: "0px 2px 5px rgba(0,0,0,0.12)", marginTop: 4, marginBottom: 2 },
  btnText: { fontSize: 15, fontFamily: "Poppins_700Bold", color: "#fff" },
  dividerRow: { flexDirection: "row", alignItems: "center", marginVertical: 12 },
  divLine: { flex: 1, height: 1 },
  divText: { marginHorizontal: 10, fontSize: 11, fontFamily: "Poppins_500Medium" },
  socialRow: { flexDirection: "row", gap: 10, marginBottom: 16 },
  socialBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 12, paddingVertical: 11, borderWidth: 1.5, elevation: 1 },
  socialText: { fontSize: 13, fontFamily: "Poppins_600SemiBold" },
  loginRow: { flexDirection: "row", justifyContent: "center", alignItems: "center", marginTop: 2 },
  loginLabel: { fontSize: 13, fontFamily: "Poppins_400Regular" },
  loginLink: { fontSize: 13, fontFamily: "Poppins_700Bold" },
  // Verify
  verifyHdr: { paddingTop: Platform.OS === "web" ? 56 : 80, paddingBottom: 36, alignItems: "center", borderBottomLeftRadius: 36, borderBottomRightRadius: 36 },
  verifyIconWrap: { width: 76, height: 76, borderRadius: 38, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,0.4)", marginBottom: 10 },
  verifyHdrTitle: { fontSize: 20, fontFamily: "Poppins_700Bold", color: "#fff" },
  verifyCard: { margin: 18, borderRadius: 22, padding: 22, elevation: 4, boxShadow: "0px 2px 8px rgba(0,0,0,0.08)" },
  verifyTitle: { fontSize: 20, fontFamily: "Poppins_700Bold", textAlign: "center" },
  verifySub: { fontSize: 13, fontFamily: "Poppins_400Regular", textAlign: "center", lineHeight: 20, marginTop: 6 },
  verifyEmailText: { fontFamily: "Poppins_600SemiBold" },
  resendRow: { flexDirection: "row", justifyContent: "center", marginTop: 14 },
  resendLabel: { fontSize: 13, fontFamily: "Poppins_400Regular" },
  resendLink: { fontSize: 13, fontFamily: "Poppins_700Bold" },
  backRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, marginTop: 18 },
  backText: { fontSize: 12, fontFamily: "Poppins_500Medium" },
});




