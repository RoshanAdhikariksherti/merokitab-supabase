import React, { useCallback, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  TextInput,
  Platform,
  Modal,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Shimmer, ShimmerCard, ShimmerRows } from "@/components/Shimmer";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "expo-router";
import { safeBack } from "@/lib/navigation";
import { useResponsive, centeredContent } from "@/lib/responsive";
import { useSessionState } from "@/context/AppContext";
import { useMUI } from "@/components/MaterialUI";
import {
  type WalletData,
  donatePoints,
  getWalletData,
} from "@/lib/wallet-points";

const DONATION_REASONS = [
  "Your small donation can help a student learn something big.",
  "Support us to keep free notes available for every student.",
  "Help us bring the right books to the right students.",
  "Your support helps thousands of students study for free.",
  "Donate today and help a student succeed tomorrow.",
  "Together we can make education free and accessible for everyone.",
  "Every donation helps us upload more free notes.",
  "Support learning. Support students. Donate today.",
  "A small donation today can change a student's future.",
  "Help us provide free knowledge to students everywhere.",
] as const;

function formatDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function WalletScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useSessionState();
  const r = useResponsive();
  const { showWarning, showSuccess } = useMUI();
  const topInset = Platform.OS === "web" ? 67 : insets.top;

  const [wallet, setWallet] = useState<WalletData | null>(null);
  const [loading, setLoading] = useState(true);
  const [donating, setDonating] = useState(false);

  const [donatePointsInput, setDonatePointsInput] = useState("");
  const [selectedReason, setSelectedReason] = useState<string>(DONATION_REASONS[0]);
  const [donationDescription, setDonationDescription] = useState("");
  const [reasonModalOpen, setReasonModalOpen] = useState(false);

  const loadWallet = useCallback(async () => {
    try {
      setLoading(true);
      const data = await getWalletData();
      setWallet(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadWallet();
    }, [loadWallet]),
  );

  async function handleDonate() {
    const points = Number.parseInt(donatePointsInput, 10);
    if (!Number.isFinite(points) || points <= 0) {
      showWarning("Invalid Points", "Please enter valid points to donate.");
      return;
    }
    if (points < 500) {
      showWarning("Minimum Points", "Minimum donation is 500 points.");
      return;
    }

    try {
      setDonating(true);
      await donatePoints({
        points,
        recipient: selectedReason,
        note: donationDescription.trim() || undefined,
      });
      setDonatePointsInput("");
      setDonationDescription("");
      await loadWallet();
      showSuccess("Donation Completed", `You donated ${points} points.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Donation failed.";
      showWarning("Donation Failed", message);
    } finally {
      setDonating(false);
    }
  }

  if (loading || !wallet) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, paddingTop: topInset + 14, paddingHorizontal: 16, gap: 14 }]}>
        <Shimmer width={140} height={24} borderRadius={8} />
        <View style={{ flexDirection: "row", gap: 10, marginTop: 6 }}>
          <View style={{ flex: 1 }}><ShimmerCard height={78} /></View>
          <View style={{ flex: 1 }}><ShimmerCard height={78} /></View>
        </View>
        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1 }}><ShimmerCard height={78} /></View>
          <View style={{ flex: 1 }}><ShimmerCard height={78} /></View>
        </View>
        <ShimmerCard height={150} />
        <ShimmerRows count={3} avatarSize={32} />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
        <ScrollView contentContainerStyle={{ paddingBottom: 120, ...centeredContent(r.width) }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <LinearGradient
          colors={[colors.gradient1, colors.gradient2]}
          style={[styles.header, { paddingTop: topInset + 14 }]}
        >
          <View style={styles.headerRow}>
            <Pressable style={styles.backBtn} onPress={() => safeBack()}>
              <Ionicons name="arrow-back" size={22} color="#fff" />
            </Pressable>
            <Text style={styles.headerTitle}>Wallet</Text>
            <View style={{ width: 38 }} />
          </View>
          <Text style={styles.headerSub}>Track earned points and donate to support students.</Text>
        </LinearGradient>

        <View style={styles.content}>
          <View style={styles.summaryGrid}>
            <SummaryCard title="Available Points" value={`${wallet.availablePoints}`} colors={colors} />
            <SummaryCard title="Total Earning Points" value={`${wallet.totalEarningPoints}`} colors={colors} />
            <SummaryCard title="Total Donated Points" value={`${wallet.totalDonatedPoints}`} colors={colors} />
            <SummaryCard title="Donation Entries" value={`${wallet.donationHistory.length}`} colors={colors} />
          </View>

          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Donate Points</Text>
            <View style={styles.quickRow}>
              {[500, 1000, 2000, 5000, 10000].map((p) => (
                <Pressable
                  key={p}
                  onPress={() => setDonatePointsInput(String(p))}
                  style={[styles.quickChip, { borderColor: colors.border, backgroundColor: colors.surface }]}
                >
                  <Text style={[styles.quickChipText, { color: colors.textPrimary }]}>{p} pts</Text>
                </Pressable>
              ))}
            </View>

            <Label text="Donate reason" colors={colors} />
            <Pressable
              onPress={() => setReasonModalOpen(true)}
              style={[
                styles.selectInput,
                { borderColor: colors.border, backgroundColor: colors.inputBg },
              ]}
            >
              <Text numberOfLines={2} style={[styles.selectInputText, { color: colors.textPrimary }]}>
                {selectedReason}
              </Text>
              <Ionicons name="chevron-down" size={18} color={colors.textSecondary} />
            </Pressable>

            <Label text="Description" colors={colors} />
            <TextInput
              value={donationDescription}
              onChangeText={setDonationDescription}
              placeholder="Add a short note (optional)"
              placeholderTextColor={colors.textTertiary}
              multiline
              textAlignVertical="top"
              style={[
                styles.input,
                styles.multilineInput,
                { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.inputBg },
              ]}
            />

            <Label text="Points to donate" colors={colors} />
            <TextInput
              value={donatePointsInput}
              onChangeText={(v) => setDonatePointsInput(v.replace(/[^0-9]/g, ""))}
              keyboardType="number-pad"
              placeholder="500"
              placeholderTextColor={colors.textTertiary}
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.inputBg }]}
            />
            <Text style={[styles.helperText, { color: colors.textSecondary }]}>Minimum donation: 500 points</Text>
            <Pressable
              onPress={handleDonate}
              style={[styles.primaryBtn, { backgroundColor: "#E11D48", opacity: donating ? 0.7 : 1 }]}
              disabled={donating}
            >
              <Text style={styles.primaryBtnText}>{donating ? "Donating..." : "Donate Now"}</Text>
            </Pressable>
          </View>

          <HistorySection
            title="Earning Point History"
            emptyText="No earning points yet."
            colors={colors}
            rows={wallet.earningHistory.map((item) => ({
              key: item.id,
              title: `${item.points} pts | ${item.source}`,
              subtitle: item.note || formatDateTime(item.createdAt),
              right: `+${item.points}`,
            }))}
          />

          <HistorySection
            title="Donation History"
            emptyText="No donations yet."
            colors={colors}
            rows={wallet.donationHistory.map((item) => ({
              key: item.id,
              title: `${item.pointsUsed} pts donated`,
              subtitle: `${item.recipient}${item.note ? ` | ${item.note}` : ""} | ${formatDateTime(item.createdAt)}`,
              right: `-${item.pointsUsed} pts`,
            }))}
          />
        </View>
      </ScrollView>

      <Modal
        visible={reasonModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setReasonModalOpen(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setReasonModalOpen(false)}>
          <Pressable
            style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={(event) => event.stopPropagation()}
          >
            <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>Choose Donate Reason</Text>
            <ScrollView style={styles.reasonScroll} showsVerticalScrollIndicator>
              {DONATION_REASONS.map((reason) => {
                const active = reason === selectedReason;
                return (
                  <Pressable
                    key={reason}
                    onPress={() => {
                      setSelectedReason(reason);
                      setReasonModalOpen(false);
                    }}
                    style={[
                      styles.reasonOption,
                      {
                        borderColor: active ? colors.primary : colors.border,
                        backgroundColor: active ? colors.surface : colors.card,
                      },
                    ]}
                  >
                    <Text style={[styles.reasonOptionText, { color: colors.textPrimary }]}>{reason}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function Label({ text, colors }: { text: string; colors: any }) {
  return <Text style={[styles.label, { color: colors.textSecondary }]}>{text}</Text>;
}

function SummaryCard({ title, value, colors }: { title: string; value: string; colors: any }) {
  return (
    <View style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.summaryTitle, { color: colors.textSecondary }]}>{title}</Text>
      <Text style={[styles.summaryValue, { color: colors.textPrimary }]}>{value}</Text>
    </View>
  );
}

function HistorySection({
  title,
  emptyText,
  rows,
  colors,
}: {
  title: string;
  emptyText: string;
  rows: { key: string; title: string; subtitle: string; right: string }[];
  colors: any;
}) {
  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>{title}</Text>
      {rows.length === 0 ? (
        <Text style={[styles.emptyText, { color: colors.textTertiary }]}>{emptyText}</Text>
      ) : (
        rows.map((row) => (
          <View key={row.key} style={[styles.historyRow, { borderTopColor: colors.border }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.historyTitle, { color: colors.textPrimary }]}>{row.title}</Text>
              <Text style={[styles.historySub, { color: colors.textSecondary }]}>{row.subtitle}</Text>
            </View>
            <Text style={[styles.historyRight, { color: colors.textPrimary }]}>{row.right}</Text>
          </View>
        ))
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loadingWrap: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  loadingText: { fontSize: 14, fontFamily: "Poppins_500Medium" },
  header: { paddingBottom: 22, borderBottomLeftRadius: 26, borderBottomRightRadius: 26 },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16 },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.2)",
  },
  headerTitle: { color: "#fff", fontSize: 18, fontFamily: "Poppins_700Bold" },
  headerSub: {
    marginTop: 10,
    color: "rgba(255,255,255,0.88)",
    fontSize: 12,
    fontFamily: "Poppins_400Regular",
    paddingHorizontal: 16,
  },
  content: { padding: 16, gap: 12 },
  summaryGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 10 },
  summaryCard: {
    width: "48.5%",
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 12,
  },
  summaryTitle: { fontSize: 11, fontFamily: "Poppins_500Medium" },
  summaryValue: { fontSize: 18, fontFamily: "Poppins_700Bold", marginTop: 4 },
  card: { borderRadius: 16, borderWidth: 1, padding: 12 },
  sectionTitle: { fontSize: 15, fontFamily: "Poppins_700Bold", marginBottom: 8 },
  label: { fontSize: 12, fontFamily: "Poppins_500Medium", marginBottom: 6, marginTop: 4 },
  input: {
    height: 44,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: 13,
    fontFamily: "Poppins_500Medium",
  },
  multilineInput: {
    minHeight: 96,
    height: 96,
    paddingTop: 10,
  },
  selectInput: {
    minHeight: 50,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  selectInputText: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Poppins_500Medium",
    lineHeight: 19,
  },
  helperText: { marginTop: 6, fontSize: 12, fontFamily: "Poppins_400Regular" },
  primaryBtn: {
    marginTop: 10,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnText: { color: "#fff", fontSize: 13, fontFamily: "Poppins_700Bold" },
  quickRow: { flexDirection: "row", gap: 8, marginBottom: 6, flexWrap: "wrap", rowGap: 8 },
  quickChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  quickChipText: { fontSize: 12, fontFamily: "Poppins_600SemiBold" },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "center",
    padding: 16,
  },
  modalCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    maxHeight: "72%",
  },
  modalTitle: {
    fontSize: 14,
    fontFamily: "Poppins_700Bold",
    marginBottom: 8,
  },
  reasonScroll: { maxHeight: 380 },
  reasonOption: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 10,
    marginBottom: 8,
  },
  reasonOptionText: {
    fontSize: 12,
    fontFamily: "Poppins_500Medium",
    lineHeight: 17,
  },
  historyRow: { borderTopWidth: 1, paddingTop: 10, marginTop: 10, flexDirection: "row", gap: 8 },
  historyTitle: { fontSize: 13, fontFamily: "Poppins_600SemiBold" },
  historySub: { fontSize: 11, fontFamily: "Poppins_400Regular", marginTop: 2 },
  historyRight: { fontSize: 12, fontFamily: "Poppins_700Bold", alignSelf: "center" },
  emptyText: { fontSize: 12, fontFamily: "Poppins_400Regular", paddingVertical: 6 },
});
