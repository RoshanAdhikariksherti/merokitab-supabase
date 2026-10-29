import React, { useState } from "react";
import {
  View, Text, StyleSheet, TextInput, Pressable, Platform, KeyboardAvoidingView, ScrollView, ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router, useLocalSearchParams } from "expo-router";
import { useSessionState } from "@/context/AppContext";
import { useMUI } from "@/components/MaterialUI";
import {
  sendPasswordReset,
  updatePassword,
  verifyEmailOtp,
  verifyRecoveryTokenHash,
} from "@/lib/supabase-auth";

export default function ResetPasswordScreen() {
  const { colors } = useSessionState();
  const { showAlert, showSuccess } = useMUI();
  const params = useLocalSearchParams<{ token?: string }>();
  const initialToken = typeof params.token === "string" ? params.token : "";
  const [email, setEmail] = useState("");
  const [token] = useState(initialToken);
  const [resetCode, setResetCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const tokenMode = !!token;
  const canSubmitNewPassword = tokenMode || codeSent;

  async function handleReset() {
    if (!canSubmitNewPassword) {
      if (!email.trim() || !email.includes("@")) {
        showAlert({ title: "Invalid Email", message: "Please enter a valid email address.", type: "warning", confirmText: "OK" });
        return;
      }
      setLoading(true);
      try {
        const result = await sendPasswordReset(email.trim());
        if (!result.ok) throw new Error(result.message || "Request failed");
        setCodeSent(true);
        showSuccess("Reset Code Sent!", "Check your inbox and enter the code from your email.");
      } catch (error) {
        const message = error instanceof Error ? error.message : "Request failed";
        showAlert({ title: "Reset Error", message, type: "error", confirmText: "OK" });
      } finally {
        setLoading(false);
      }
      return;
    }

    const tokenToUse = tokenMode ? token : resetCode.trim();
    if (!tokenToUse || tokenToUse.length < 6) {
      showAlert({ title: "Invalid Code", message: "Enter the reset code from your email.", type: "warning", confirmText: "OK" });
      return;
    }

    {
      if (newPassword.length < 8) {
        showAlert({ title: "Weak Password", message: "Use at least 8 characters.", type: "warning", confirmText: "OK" });
        return;
      }
      if (newPassword !== confirmPassword) {
        showAlert({ title: "Password Mismatch", message: "Passwords do not match.", type: "warning", confirmText: "OK" });
        return;
      }
    }

    setLoading(true);
    try {
      const verified = tokenMode
        ? await verifyRecoveryTokenHash(tokenToUse)
        : await verifyEmailOtp(email.trim(), tokenToUse, "recovery");
      if (!verified.ok) throw new Error(verified.message || "Invalid or expired reset code.");
      const updated = await updatePassword(newPassword);
      if (!updated.ok) throw new Error(updated.message || "Could not update password.");
      showSuccess("Password Updated!", "Your password has been reset successfully.");
      router.replace("/login");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Request failed";
      showAlert({ title: "Reset Error", message, type: "error", confirmText: "OK" });
    } finally {
      setLoading(false);
    }
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1 }}>
          <LinearGradient
            colors={[colors.gradient1, colors.gradient2]}
            style={styles.header}
          >
            <Pressable style={styles.backBtn} onPress={() => router.back()}>
              <Ionicons name="arrow-back" size={24} color="#fff" />
            </Pressable>
            <View style={styles.logoCircle}>
              <Ionicons name="key" size={40} color="#fff" />
            </View>
            <Text style={styles.logoTitle}>{tokenMode ? "Set New Password" : "Forgot Password?"}</Text>
            <Text style={styles.logoSub}>{tokenMode ? "Create a secure new password" : "We&apos;ll help you get back in"}</Text>
          </LinearGradient>

          <View style={styles.formWrap}>
            <Text style={[styles.formDesc, { color: colors.textSecondary }]}>
              {(tokenMode || codeSent)
                ? "Enter your new password to finish account recovery."
                : "Enter your registered email address and we&apos;ll send you a secure reset code to recover your account password."}
            </Text>

            {!tokenMode && !codeSent ? (
              <View style={styles.inputGroup}>
                <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>Email Address</Text>
                <View style={[styles.inputGroupWrap, { backgroundColor: colors.inputBg, borderColor: colors.border }]}>
                  <Ionicons name="mail-outline" size={20} color={colors.primary} />
                  <TextInput
                    style={[styles.input, { color: colors.textPrimary }]}
                    placeholder="name@email.com"
                    placeholderTextColor={colors.textTertiary}
                    value={email}
                    onChangeText={setEmail}
                    keyboardType="email-address"
                    autoCapitalize="none"
                  />
                </View>
              </View>
            ) : (
              <>
                {!tokenMode ? (
                  <View style={styles.inputGroup}>
                    <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>Reset Code</Text>
                    <View style={[styles.inputGroupWrap, { backgroundColor: colors.inputBg, borderColor: colors.border }]}>
                      <Ionicons name="key-outline" size={20} color={colors.primary} />
                      <TextInput
                        style={[styles.input, { color: colors.textPrimary }]}
                        placeholder="Enter reset code"
                        placeholderTextColor={colors.textTertiary}
                        value={resetCode}
                        onChangeText={setResetCode}
                        keyboardType="numeric"
                        autoCapitalize="none"
                        maxLength={8}
                      />
                    </View>
                  </View>
                ) : null}
                <View style={styles.inputGroup}>
                  <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>New Password</Text>
                  <View style={[styles.inputGroupWrap, { backgroundColor: colors.inputBg, borderColor: colors.border }]}>
                    <Ionicons name="lock-closed-outline" size={20} color={colors.primary} />
                    <TextInput
                      style={[styles.input, { color: colors.textPrimary }]}
                      placeholder="At least 8 characters"
                      placeholderTextColor={colors.textTertiary}
                      value={newPassword}
                      onChangeText={setNewPassword}
                      secureTextEntry={!showPw}
                      autoCapitalize="none"
                    />
                    <Pressable onPress={() => setShowPw(v => !v)} hitSlop={10}>
                      <Ionicons name={showPw ? "eye-off-outline" : "eye-outline"} size={20} color={colors.textSecondary} />
                    </Pressable>
                  </View>
                </View>
                <View style={styles.inputGroup}>
                  <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>Confirm Password</Text>
                  <View style={[styles.inputGroupWrap, { backgroundColor: colors.inputBg, borderColor: colors.border }]}>
                    <Ionicons name="shield-checkmark-outline" size={20} color={colors.primary} />
                    <TextInput
                      style={[styles.input, { color: colors.textPrimary }]}
                      placeholder="Re-enter new password"
                      placeholderTextColor={colors.textTertiary}
                      value={confirmPassword}
                      onChangeText={setConfirmPassword}
                      secureTextEntry={!showConfirmPw}
                      autoCapitalize="none"
                    />
                    <Pressable onPress={() => setShowConfirmPw(v => !v)} hitSlop={10}>
                      <Ionicons name={showConfirmPw ? "eye-off-outline" : "eye-outline"} size={20} color={colors.textSecondary} />
                    </Pressable>
                  </View>
                </View>
              </>
            )}

            <Pressable
              style={({ pressed }) => [styles.primaryBtn, { backgroundColor: colors.primary, opacity: (loading || pressed) ? 0.8 : 1 }]}
              onPress={handleReset}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <><Ionicons name="send" size={18} color="#fff" /><Text style={styles.primaryBtnText}>{canSubmitNewPassword ? "Update Password" : "Send Reset Code"}</Text></>
              )}
            </Pressable>

            <Pressable onPress={() => router.back()} style={styles.cancelBtn}>
              <Text style={[styles.cancelBtnText, { color: colors.textTertiary }]}>Wait, I remember it!</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingTop: Platform.OS === "web" ? 60 : 80,
    paddingBottom: 40,
    alignItems: "center",
    borderBottomLeftRadius: 40,
    borderBottomRightRadius: 40,
    elevation: 8,
  },
  backBtn: { position: "absolute", left: 20, top: 50, width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center" },
  logoCircle: { width: 90, height: 90, borderRadius: 45, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center", marginBottom: 16, borderWidth: 1, borderColor: "rgba(255,255,255,0.4)" },
  logoTitle: { fontSize: 26, fontFamily: "Poppins_800ExtraBold", color: "#fff" },
  logoSub: { fontSize: 13, fontFamily: "Poppins_500Medium", color: "rgba(255,255,255,0.9)", marginTop: 4 },
  formWrap: { padding: 30 },
  formDesc: { fontSize: 14, fontFamily: "Poppins_400Regular", textAlign: "center", lineHeight: 22, color: "#666", marginBottom: 30 },
  inputGroup: { marginBottom: 25 },
  inputLabel: { fontSize: 13, fontFamily: "Poppins_600SemiBold", marginBottom: 8 },
  inputGroupWrap: { flexDirection: "row", alignItems: "center", borderRadius: 16, paddingHorizontal: 16, height: 56, gap: 12, borderWidth: 1.5 },
  input: { flex: 1, fontSize: 15, fontFamily: "Poppins_500Medium", height: "100%" },
  primaryBtn: { borderRadius: 16, paddingVertical: 18, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 10, elevation: 4 },
  primaryBtnText: { fontSize: 16, fontFamily: "Poppins_700Bold", color: "#fff" },
  cancelBtn: { marginTop: 25, alignItems: "center" },
  cancelBtnText: { fontSize: 14, fontFamily: "Poppins_600SemiBold" },
  successWrap: { flex: 1, alignItems: "center", justifyContent: "center", padding: 30 },
  successIcon: { width: 120, height: 120, borderRadius: 60, alignItems: "center", justifyContent: "center", marginBottom: 24, elevation: 8 },
  successTitle: { fontSize: 28, fontFamily: "Poppins_800ExtraBold", marginBottom: 12 },
  successDesc: { fontSize: 15, fontFamily: "Poppins_400Regular", textAlign: "center", lineHeight: 24 },
  resendText: { fontSize: 14, fontFamily: "Poppins_700Bold" },
});
