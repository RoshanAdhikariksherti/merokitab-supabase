import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { useBooksState, useChatsState, useSessionState, type ChatMessage, type ChatThread } from "@/context/AppContext";
import { useMUI } from "@/components/MaterialUI";
import { Shimmer, ShimmerChatThread } from "@/components/Shimmer";
import { buildChatRoster, rosterEntryForChat, rosterPreview, type RosterEntry } from "@/lib/chat-roster";
import { redactSensitiveText } from "@/lib/redact";
import { checkChatMessagePolicy } from "@/lib/chat-policy";
import { MAX_IMAGE_SIZE_BYTES, optimizeImageForUpload } from "@/lib/media-optimizer";

const IMAGE_TYPES = ["images"] as ImagePicker.MediaType[];
const MAX_SOURCE_IMAGE_MB = 12;

/**
 * Floating quick chat.
 *
 * Text and single images only — there is deliberately no call button anywhere in this sheet.
 * Contact details are masked in every string it renders; the full conversation lives in the
 * dedicated chat screen, which the user can open explicitly.
 */
export function QuickChat() {
  const insets = useSafeAreaInsets();
  const { colors, profile, isLoggedIn } = useSessionState();
  const { books } = useBooksState();
  const { chats, startChat, sendMessage, sendImageMessage, markChatAsRead } = useChatsState();
  const { showToast } = useMUI();

  const [open, setOpen] = useState(false);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [loadingThread, setLoadingThread] = useState(false);
  const [openedThread, setOpenedThread] = useState<ChatThread | null>(null);
  const listRef = useRef<FlatList<ChatMessage> | null>(null);

  const roster = useMemo(
    () => buildChatRoster({ chats, books, profile, max: 20 }),
    [books, chats, profile],
  );
  const unreadTotal = useMemo(
    () => chats.reduce((sum, chat) => sum + Math.max(0, Number(chat.unreadCount) || 0), 0),
    [chats],
  );
  const onlineTotal = useMemo(
    () => new Set(roster.filter((entry) => entry.online).map((entry) => entry.key)).size,
    [roster],
  );
  const activeChatId = activeKey?.startsWith("chat:") ? activeKey.slice(5) : null;
  const activeChat = useMemo(() => {
    if (!activeChatId) return null;
    return (
      chats.find((chat) => chat.id === activeChatId) ||
      (openedThread && openedThread.id === activeChatId ? openedThread : null)
    );
  }, [activeChatId, chats, openedThread]);
  // The roster can drop a row after a nearby seller becomes a real thread (its key changes from
  // "seller:x" to "chat:y"), so fall back to the live thread instead of closing the sheet.
  const activeEntry = useMemo(() => {
    if (!activeKey) return null;
    return roster.find((entry) => entry.key === activeKey) || (activeChat ? rosterEntryForChat(activeChat) : null);
  }, [activeKey, roster, activeChat]);

  const openThread = useCallback(
    async (entry: RosterEntry) => {
      setActiveKey(entry.key);
      setDraft("");
      setOpenedThread(null);
      try {
        if (entry.chatId) {
          setLoadingThread(true);
          await markChatAsRead(entry.chatId, { limit: 30 });
          return;
        }
        if (!entry.bookId || !entry.sellerId) return;
        setLoadingThread(true);
        const thread = await startChat(entry.bookId, entry.sellerId, entry.name);
        // Switch the active key to the new thread; otherwise the roster rebuild hides it again.
        if (thread?.id) {
          setOpenedThread(thread);
          setActiveKey("chat:" + thread.id);
          await markChatAsRead(thread.id, { limit: 30 });
        }
      } catch (error) {
        showToast(
          error instanceof Error ? error.message : "Could not open this conversation.",
          "error",
        );
        setActiveKey(null);
      } finally {
        setLoadingThread(false);
      }
    },
    [markChatAsRead, showToast, startChat],
  );

  useEffect(() => {
    if (!open) {
      setActiveKey(null);
      setDraft("");
      setOpenedThread(null);
    }
  }, [open]);

  useEffect(() => {
    if (!activeChat?.messages?.length) return;
    const timer = setTimeout(() => {
      listRef.current?.scrollToEnd({ animated: true });
    }, 120);
    return () => clearTimeout(timer);
  }, [activeChat?.messages?.length]);

  async function handleSend() {
    const text = draft.trim();
    // An existing thread can accept a message while older messages are still loading; only a
    // brand-new thread (no chat id yet) has to wait.
    if (!text || !activeEntry || sending || (loadingThread && !activeChat)) return;
    const policy = checkChatMessagePolicy(text);
    if (!policy.allowed) {
      showToast(policy.message, "error", 3800);
      return;
    }
    let chatId = activeEntry.chatId;
    if (!chatId) {
      if (!activeChat?.id) {
        showToast("Choose a conversation first.", "warning");
        return;
      }
      chatId = activeChat.id;
    }
    setSending(true);
    try {
      await sendMessage(chatId, text);
      setDraft("");
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 120);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Message could not be sent.", "error");
    } finally {
      setSending(false);
    }
  }

  async function handleSendImage() {
    if (!activeEntry || uploading || (loadingThread && !activeChat)) return;
    const chatId = activeEntry.chatId || activeChat?.id;
    if (!chatId) return;

    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (permission.status !== "granted") {
      showToast("Allow photo access to send an image.", "warning");
      return;
    }

    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: IMAGE_TYPES,
      allowsEditing: false,
      quality: 1,
    });
    if (picked.canceled || !picked.assets?.length) return;

    const asset = picked.assets[0];
    if (asset.fileSize && asset.fileSize > MAX_SOURCE_IMAGE_MB * 1024 * 1024) {
      showToast("That photo is too large to send. Pick one under " + MAX_SOURCE_IMAGE_MB + " MB.", "warning");
      return;
    }

    setUploading(true);
    try {
      // Downscale before upload so a 12MP camera photo does not become a 6MB transfer.
      const optimized = await optimizeImageForUpload({
        uri: asset.uri,
        originalSize: asset.fileSize,
        maxWidth: 1280,
        maxHeight: 1280,
        compress: 0.62,
        name: asset.fileName || "chat-" + Date.now() + ".jpg",
      });
      if (optimized.compressedSize > MAX_IMAGE_SIZE_BYTES) {
        showToast("This photo is still too large after resizing. Try a smaller image.", "warning");
        return;
      }
      await sendImageMessage(chatId, {
        uri: optimized.uri,
        name: optimized.name,
        type: "image/jpeg",
        originalSize: optimized.originalSize || undefined,
        compressedSize: optimized.compressedSize || undefined,
      });
      showToast(
        "Photo sent (" +
          Math.max(1, Math.round((optimized.originalSize || 0) / 1024)) +
          "KB → " +
          Math.max(1, Math.round((optimized.compressedSize || 0) / 1024)) +
          "KB)",
        "success",
        2200,
      );
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 150);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Image could not be sent.", "error");
    } finally {
      setUploading(false);
    }
  }

  if (!isLoggedIn) return null;

  const messages = (activeChat?.messages || []).slice(-40);
  const tabBarHeight = 56 + insets.bottom;

  return (
    <>
      <Pressable
        testID="quick-chat-fab"
        accessibilityRole="button"
        accessibilityLabel="Open quick chat"
        onPress={() => setOpen(true)}
        style={[styles.fab, { backgroundColor: colors.primary, bottom: tabBarHeight + 18 }]}
      >
        <Ionicons name="chatbubbles" size={24} color="#fff" />
        {unreadTotal > 0 && (
          <View style={styles.fabBadge}>
            <Text style={styles.fabBadgeText}>{unreadTotal > 9 ? "9+" : unreadTotal}</Text>
          </View>
        )}
      </Pressable>

      <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
        <KeyboardAvoidingView
          style={styles.overlay}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <Pressable style={styles.backdrop} onPress={() => setOpen(false)} />
          <View testID="quick-chat-sheet" style={[styles.sheet, { backgroundColor: colors.background }]}>
            <View style={[styles.handle, { backgroundColor: colors.border }]} />

            <View style={styles.header}>
              {activeEntry ? (
                <Pressable
                  testID="quick-chat-back"
                  onPress={() => { setActiveKey(null); setOpenedThread(null); setDraft(""); }}
                  style={styles.headerBtn}
                >
                  <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
                </Pressable>
              ) : (
                <View style={styles.headerBtn} />
              )}
              <View style={{ flex: 1 }}>
                <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={1}>
                  {activeEntry ? activeEntry.name : "Messages"}
                </Text>
                <Text style={[styles.subtitle, { color: colors.textTertiary }]} numberOfLines={1}>
                  {activeEntry
                    ? activeEntry.online
                      ? "Online · text and photos only"
                      : "Text and photos only"
                    : roster.length > 0
                      ? `${roster.length} ${roster.length === 1 ? "person" : "people"}${onlineTotal > 0 ? ` · ${onlineTotal} online` : ""} · contacts hidden`
                      : "Text and photos only · contacts hidden"}
                </Text>
              </View>
              <Pressable testID="quick-chat-close" onPress={() => setOpen(false)} style={styles.headerBtn}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </Pressable>
            </View>

            {!activeEntry && (
              <View style={{ flex: 1 }}>
                <Text style={[styles.sectionLabel, { color: colors.textTertiary }]}>
                  {roster.some((entry) => entry.kind === "connected") ? "Connected users" : "Sellers near you"}
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.avatarRow}
                  testID="quick-chat-roster"
                >
                  {roster.map((entry) => (
                    <Pressable
                      key={entry.key}
                      testID={"quick-chat-avatar-" + entry.key}
                      style={styles.avatarItem}
                      onPress={() => { void openThread(entry); }}
                    >
                      <View>
                        {entry.avatar ? (
                          <Image source={{ uri: entry.avatar }} style={styles.avatar} />
                        ) : (
                          <View style={[styles.avatar, styles.avatarFallback, { backgroundColor: colors.primary }]}>
                            <Text style={styles.avatarLetter}>{entry.name.charAt(0).toUpperCase()}</Text>
                          </View>
                        )}
                        {entry.online && <View style={styles.onlineDot} />}
                        {entry.unread > 0 && (
                          <View style={styles.unreadDot}>
                            <Text style={styles.unreadDotText}>{entry.unread > 9 ? "9+" : entry.unread}</Text>
                          </View>
                        )}
                      </View>
                      <Text style={[styles.avatarName, { color: colors.textSecondary }]} numberOfLines={1}>
                        {entry.name.split(" ")[0]}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>

                <Text style={[styles.sectionLabel, { color: colors.textTertiary }]}>
                  {roster.some((entry) => entry.kind === "connected") ? "Conversations" : "Start a conversation"}
                </Text>
                <FlatList
                  data={roster}
                  keyExtractor={(entry) => entry.key}
                  style={{ flex: 1 }}
                  contentContainerStyle={styles.listContent}
                  ListEmptyComponent={
                    <View style={styles.emptyWrap}>
                      <Ionicons name="chatbubbles-outline" size={44} color={colors.border} />
                      <Text style={[styles.emptyTitle, { color: colors.textSecondary }]}>No one to chat with yet</Text>
                      <Text style={[styles.emptySub, { color: colors.textTertiary }]}>
                        Browse books from sellers near you and tap a listing to start a conversation.
                      </Text>
                    </View>
                  }
                  renderItem={({ item }) => (
                    <Pressable
                      testID={"quick-chat-row-" + item.key}
                      style={[styles.row, { borderBottomColor: colors.border }]}
                      onPress={() => { void openThread(item); }}
                    >
                      {item.avatar ? (
                        <Image source={{ uri: item.avatar }} style={styles.rowAvatar} />
                      ) : (
                        <View style={[styles.rowAvatar, styles.avatarFallback, { backgroundColor: colors.primaryLight }]}>
                          <Text style={styles.avatarLetter}>{item.name.charAt(0).toUpperCase()}</Text>
                        </View>
                      )}
                      <View style={styles.rowBody}>
                        <Text style={[styles.rowName, { color: colors.textPrimary }]} numberOfLines={1}>
                          {item.name}
                        </Text>
                        <Text style={[styles.rowPreview, { color: colors.textSecondary }]} numberOfLines={1}>
                          {redactSensitiveText(rosterPreview(item))}
                        </Text>
                      </View>
                      {item.unread > 0 && (
                        <View style={[styles.rowBadge, { backgroundColor: colors.primary }]}>
                          <Text style={styles.rowBadgeText}>{item.unread > 9 ? "9+" : item.unread}</Text>
                        </View>
                      )}
                    </Pressable>
                  )}
                />
              </View>
            )}

            {activeEntry && (
              <View style={{ flex: 1 }}>
                {loadingThread && messages.length === 0 ? (
                  <View style={{ padding: 16 }}>
                    <ShimmerChatThread count={5} colors={colors} />
                  </View>
                ) : (
                  <FlatList
                    ref={listRef}
                    testID="quick-chat-thread"
                    data={messages}
                    keyExtractor={(message) => message.id}
                    contentContainerStyle={{ padding: 14, gap: 8 }}
                    onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
                    keyboardShouldPersistTaps="handled"
                    keyboardDismissMode="on-drag"
                    ListEmptyComponent={
                      <Text style={[styles.emptyThread, { color: colors.textTertiary }]}>
                        No messages yet. Say hello 👋
                      </Text>
                    }
                    ListFooterComponent={
                      uploading ? (
                        <View style={[styles.bubbleRow, styles.bubbleRowMine]}>
                          <View style={[styles.bubble, { backgroundColor: colors.card }]}>
                            <Shimmer width={168} height={168} borderRadius={12} colors={colors} />
                          </View>
                        </View>
                      ) : null
                    }
                    renderItem={({ item }) => {
                      const mine = item.senderId === "me";
                      return (
                        <View style={[styles.bubbleRow, mine ? styles.bubbleRowMine : styles.bubbleRowOther]}>
                          <View
                            style={[
                              styles.bubble,
                              { backgroundColor: mine ? colors.primary : colors.card },
                            ]}
                          >
                            {item.type === "image" && item.imageUrl ? (
                              <Image source={{ uri: item.imageUrl }} style={styles.bubbleImage} />
                            ) : (
                              <Text
                                style={[styles.bubbleText, { color: mine ? "#fff" : colors.textPrimary }]}
                              >
                                {redactSensitiveText(item.text)}
                              </Text>
                            )}
                          </View>
                        </View>
                      );
                    }}
                  />
                )}

                <Text style={[styles.privacyNote, { color: colors.textTertiary }]}>
                  Contacts stay hidden. Links, spam and 6-digit codes are blocked by MeroKitab policy.
                </Text>

                <View style={[styles.composer, { borderTopColor: colors.border, backgroundColor: colors.surface }]}>
                  <Pressable
                    testID="quick-chat-image"
                    onPress={() => { void handleSendImage(); }}
                    disabled={uploading || sending || (loadingThread && !activeChat)}
                    style={styles.composerBtn}
                  >
                    {uploading ? (
                      <ActivityIndicator size="small" color={colors.primary} />
                    ) : (
                      <Ionicons name="image-outline" size={22} color={colors.textSecondary} />
                    )}
                  </Pressable>
                  <TextInput
                    testID="quick-chat-input"
                    style={[
                      styles.input,
                      { backgroundColor: colors.inputBg, color: colors.textPrimary, borderColor: colors.border },
                    ]}
                    placeholder="Message"
                    placeholderTextColor={colors.textTertiary}
                    value={draft}
                    onChangeText={setDraft}
                    multiline
                    maxLength={1000}
                    editable={!sending && !uploading && !(loadingThread && !activeChat)}
                  />
                  <Pressable
                    testID="quick-chat-send"
                    onPress={() => { void handleSend(); }}
                    disabled={!draft.trim() || sending || uploading || (loadingThread && !activeChat)}
                    style={[
                      styles.sendBtn,
                      { backgroundColor: draft.trim() ? colors.primary : colors.border },
                    ]}
                  >
                    {sending ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Ionicons name="send" size={18} color="#fff" />
                    )}
                  </Pressable>
                </View>

                <Pressable
                  testID="quick-chat-open-full"
                  style={styles.fullChatBtn}
                  onPress={() => {
                    const chatId = activeEntry.chatId || activeChat?.id;
                    setOpen(false);
                    if (chatId) router.push({ pathname: "/chat/[id]", params: { id: chatId } });
                  }}
                >
                  <Ionicons name="open-outline" size={14} color={colors.primary} />
                  <Text style={[styles.fullChatText, { color: colors.primary }]}>Open full chat</Text>
                </Pressable>
              </View>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  fab: {
    position: "absolute",
    right: 18,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    elevation: 14,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 10,
    zIndex: 40,
  },
  fabBadge: {
    position: "absolute",
    top: -4,
    right: -2,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "#DC2626",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 5,
  },
  fabBadgeText: { color: "#fff", fontSize: 10, fontFamily: "Poppins_700Bold" },
  overlay: { flex: 1, justifyContent: "flex-end" },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0,0,0,0.45)" },
  sheet: {
    height: "78%",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 8,
    overflow: "hidden",
  },
  handle: { alignSelf: "center", width: 44, height: 4, borderRadius: 2, marginBottom: 8 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 10, gap: 6 },
  headerBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 16, fontFamily: "Poppins_700Bold" },
  subtitle: { fontSize: 11, fontFamily: "Poppins_400Regular" },
  sectionLabel: {
    fontSize: 11,
    fontFamily: "Poppins_600SemiBold",
    paddingHorizontal: 16,
    marginTop: 14,
    marginBottom: 8,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  avatarRow: { paddingHorizontal: 14, gap: 14 },
  avatarItem: { alignItems: "center", width: 62 },
  avatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: "#E5E7EB" },
  avatarFallback: { alignItems: "center", justifyContent: "center" },
  avatarLetter: { color: "#fff", fontSize: 20, fontFamily: "Poppins_700Bold" },
  onlineDot: {
    position: "absolute",
    right: 2,
    bottom: 2,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: "#22C55E",
    borderWidth: 2,
    borderColor: "#fff",
  },
  unreadDot: {
    position: "absolute",
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: "#DC2626",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  unreadDotText: { color: "#fff", fontSize: 9, fontFamily: "Poppins_700Bold" },
  avatarName: { fontSize: 10, fontFamily: "Poppins_600SemiBold", marginTop: 6, textAlign: "center" },
  listContent: { paddingHorizontal: 16, paddingBottom: 16, flexGrow: 1 },
  emptyWrap: { alignItems: "center", paddingTop: 30, paddingHorizontal: 24, gap: 6 },
  emptyTitle: { fontSize: 14, fontFamily: "Poppins_600SemiBold", textAlign: "center" },
  emptySub: { fontSize: 12, fontFamily: "Poppins_400Regular", textAlign: "center", lineHeight: 17 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: 1 },
  rowAvatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: "#E5E7EB" },
  rowBody: { flex: 1, gap: 3 },
  rowName: { fontSize: 14, fontFamily: "Poppins_600SemiBold" },
  rowPreview: { fontSize: 12, fontFamily: "Poppins_400Regular" },
  rowBadge: { minWidth: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 },
  rowBadgeText: { color: "#fff", fontSize: 10, fontFamily: "Poppins_700Bold" },
  emptyThread: { textAlign: "center", marginTop: 40, fontSize: 13, fontFamily: "Poppins_400Regular" },
  bubbleRow: { flexDirection: "row" },
  bubbleRowMine: { justifyContent: "flex-end" },
  bubbleRowOther: { justifyContent: "flex-start" },
  bubble: { maxWidth: "82%", borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 },
  bubbleText: { fontSize: 13, fontFamily: "Poppins_400Regular", lineHeight: 18 },
  bubbleImage: { width: 180, height: 180, borderRadius: 12, resizeMode: "cover" },
  privacyNote: { fontSize: 10, fontFamily: "Poppins_400Regular", paddingHorizontal: 16, paddingBottom: 6 },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    padding: 10,
    borderTopWidth: 1,
  },
  composerBtn: { width: 38, height: 38, alignItems: "center", justifyContent: "center" },
  input: {
    flex: 1,
    minHeight: 38,
    maxHeight: 96,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    fontFamily: "Poppins_400Regular",
  },
  sendBtn: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  fullChatBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 10 },
  fullChatText: { fontSize: 12, fontFamily: "Poppins_600SemiBold" },
});
