import React, { useEffect, useRef, useState } from "react";
import {
  View, Text, StyleSheet, TextInput, Pressable, Platform,
  KeyboardAvoidingView, ScrollView, ActivityIndicator,
} from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { useSessionState } from "@/context/AppContext";
import { useMUI } from "@/components/MaterialUI";
import { trackButtonClick, trackFunnelStep } from "@/lib/analytics";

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
        autoCapitalize={autoCapitalize ?? "none"} autoCorrect={false}
      />
      {rightIcon && (
        <Pressable onPress={onRightIcon} hitSlop={10}>
          <Ionicons name={rightIcon} size={18} color={colors.textSecondary} />
        </Pressable>
      )}
    </View>
  );
}

export default function LoginScreen() {
  const { login, googleLogin, colors } = useSessionState();
  const { showToast } = useMUI();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [gLoading, setGLoading] = useState(false);
  const loginCompletedRef = useRef(false);

  useEffect(() => {
    void trackFunnelStep("login", "screen_enter", { screenName: "/login" });
    return () => {
      if (!loginCompletedRef.current) {
        void trackFunnelStep("login", "drop_off", { reason: "left_login_screen" });
      }
    };
  }, []);

  async function handleLogin() {
    void trackButtonClick("login_submit_tap", { screenName: "/login" });
    if (!email.trim() || !password.trim()) {
      void trackFunnelStep("login", "validation_failed_ui", { reason: "missing_credentials" });
      showToast("Please enter email and password.", "warning");
      return;
    }
    setLoading(true);
    try {
      const ok = await login(email.trim(), password);
      if (ok) {
        loginCompletedRef.current = true;
        router.replace("/(tabs)");
        return;
      }
      showToast("Invalid email or password.", "error");
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Login failed";
      if (msg.includes("Cannot reach server") || msg.includes("Network request failed")) {
        showToast("Cannot connect to server. Make sure the server is running.", "error");
      } else if (msg.includes("Too many")) {
        showToast("Too many login attempts. Please wait a moment and try again.", "error");
      } else {
        // A wrong password, an address with no account here and an unconfirmed address all
        // read the same. Any wording that separated them would tell an attacker which of
        // its guesses is a real account (user enumeration).
        showToast("Invalid email or password.", "error");
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogle() {
    void trackButtonClick("login_google_tap", { screenName: "/login" });
    setGLoading(true);
    try {
      const ok = await googleLogin();
      if (ok) {
        loginCompletedRef.current = true;
        router.replace("/(tabs)");
        return;
      }
      // Don't show error — the useEffect auto-complete in AppContext may still handle the redirect
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Google login failed";
      showToast(msg, "error");
    } finally {
      setGLoading(false);
    }
  }
  return (
    <View testID="login-screen" style={[s.container, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>

          {/* Compact gradient header */}
          <LinearGradient colors={[colors.gradient1, colors.gradient2]} style={s.header}>
            <View style={[s.logoCircle, { backgroundColor: "rgba(255,255,255,0.2)" }]}>
              <Image source={require("../assets/images/icon.png")} style={s.appLogo} contentFit="contain" />
            </View>
            <Text style={s.logoTitle}>Mero Kitab</Text>
            <Text style={s.logoSub}>Buy & Sell Books</Text>
          </LinearGradient>

          <View style={s.form}>
            <Text style={[s.title, { color: colors.textPrimary }]}>Welcome Back</Text>
            <Text style={[s.subtitle, { color: colors.textSecondary }]}>Log in to access your books</Text>

            <Text style={[s.label, { color: colors.textSecondary }]}>Email</Text>
            <Field icon="mail-outline" placeholder="name@email.com" value={email} onChangeText={setEmail}
              keyboardType="email-address" autoCapitalize="none" colors={colors} inputTestID="login-email-input" />

            <Text style={[s.label, { color: colors.textSecondary }]}>Password</Text>
            <Field icon="lock-closed-outline" placeholder="Min. 6 characters" value={password} onChangeText={setPassword}
              secureTextEntry={!showPw} rightIcon={showPw ? "eye-off-outline" : "eye-outline"}
              onRightIcon={() => setShowPw(v => !v)} colors={colors} inputTestID="login-password-input" />

            <Pressable
              onPress={() => {
                void trackButtonClick("login_forgot_password", { screenName: "/login" });
                router.push("/reset-password");
              }}
              style={s.forgotRow}
            >
              <Text style={[s.forgotText, { color: colors.primary }]}>Forgot Password?</Text>
            </Pressable>

            <Pressable
              testID="login-submit-button"
              style={({ pressed }) => [s.btn, { backgroundColor: colors.primary, opacity: loading || pressed ? 0.85 : 1 }]}
              onPress={handleLogin} disabled={loading}
            >
              {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>Login</Text>}
            </Pressable>

            <View style={s.dividerRow}>
              <View style={[s.divLine, { backgroundColor: colors.border }]} />
              <Text style={[s.divText, { color: colors.textTertiary }]}>or continue with</Text>
              <View style={[s.divLine, { backgroundColor: colors.border }]} />
            </View>

            {/* Social Login Section */}
            <View style={s.socialRow}>
              <Pressable
                testID="login-google-button"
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

            <View style={s.signupRow}>
              <Text style={[s.signupLabel, { color: colors.textSecondary }]}>Don&apos;t have an account? </Text>
              <Pressable
                testID="login-go-signup-button"
                onPress={() => {
                  void trackButtonClick("login_go_signup", { screenName: "/login" });
                  router.push("/signup");
                }}
              >
                <Text style={[s.signupLink, { color: colors.primary }]}>Create Account</Text>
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
const s = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingTop: Platform.OS === "web" ? 50 : 68, paddingBottom: 24, alignItems: "center", borderBottomLeftRadius: 30, borderBottomRightRadius: 30, elevation: 4 },
  logoCircle: { width: 64, height: 64, borderRadius: 32, alignItems: "center", justifyContent: "center", marginBottom: 8, borderWidth: 1, borderColor: "rgba(255,255,255,0.35)" },
  appLogo: { width: 46, height: 46, borderRadius: 10 },
  logoTitle: { fontSize: 24, fontFamily: "Poppins_800ExtraBold", color: "#fff", letterSpacing: 0.3 },
  logoSub: { fontSize: 11, fontFamily: "Poppins_500Medium", color: "rgba(255,255,255,0.9)", marginTop: 2 },
  form: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 28, width: "100%", maxWidth: 480, alignSelf: "center" },
  title: { fontSize: 20, fontFamily: "Poppins_700Bold" },
  subtitle: { fontSize: 12, fontFamily: "Poppins_400Regular", marginBottom: 14 },
  label: { fontSize: 11, fontFamily: "Poppins_600SemiBold", marginBottom: 4 },
  forgotRow: { alignSelf: "flex-end", marginBottom: 12, marginTop: 2 },
  forgotText: { fontSize: 12, fontFamily: "Poppins_600SemiBold" },
  btn: { borderRadius: 12, paddingVertical: 13, alignItems: "center", elevation: 3, boxShadow: "0px 2px 5px rgba(0,0,0,0.12)" },
  btnText: { fontSize: 15, fontFamily: "Poppins_700Bold", color: "#fff" },
  dividerRow: { flexDirection: "row", alignItems: "center", marginVertical: 13 },
  divLine: { flex: 1, height: 1 },
  divText: { marginHorizontal: 10, fontSize: 11, fontFamily: "Poppins_500Medium" },
  socialRow: { flexDirection: "row", gap: 10, marginBottom: 16 },
  socialBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 12, paddingVertical: 11, borderWidth: 1.5, elevation: 1 },
  socialText: { fontSize: 13, fontFamily: "Poppins_600SemiBold" },
  signupRow: { flexDirection: "row", justifyContent: "center", alignItems: "center" },
  signupLabel: { fontSize: 13, fontFamily: "Poppins_400Regular" },
  signupLink: { fontSize: 13, fontFamily: "Poppins_700Bold" },
});
