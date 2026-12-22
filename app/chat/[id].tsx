import React, { useEffect, useMemo, useRef, useState, useCallback } from "react";
import {
  ActivityIndicator, Animated, FlatList, Image,
  Platform, Pressable, StyleSheet,
  Text, TextInput, View, Modal, Alert, Keyboard, Share
} from "react-native";
import { useLocalSearchParams } from "expo-router";
import { safeBack } from "@/lib/navigation";
import { useResponsive, centeredContent } from "@/lib/responsive";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import * as Clipboard from "expo-clipboard";
import { LinearGradient } from "expo-linear-gradient";
import { BlurView } from "expo-blur";
import { useMUI } from "@/components/MaterialUI";
import {
  useChatTyping, useChatsState, useSessionState, type ChatMessage,
} from "@/context/AppContext";
import type { ThemeColors, ThemeName } from "@/constants/colors";
import { optimizeImageForUpload } from "@/lib/media-optimizer";
import { redactSensitiveText } from "@/lib/redact";
import { checkChatMessagePolicy } from "@/lib/chat-policy";
import { Shimmer, ShimmerAvatar, ShimmerRows } from "@/components/Shimmer";
import { useAnimatedValue } from "@/hooks/useAnimatedValue";

const IMAGE_MEDIA_TYPE = ["images"] as ImagePicker.MediaType[];
const ALLOWED_IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp"]);
const ALLOWED_IMAGE_MIME_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🔥"];

function formatFileSize(bytes?: number) {
  if (!bytes || bytes <= 0) return "0 KB";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isImageAssetAllowed(asset: ImagePicker.ImagePickerAsset) {
  const mime = (asset.mimeType || "").toLowerCase().trim();
  const fileName = (asset.fileName || "").toLowerCase().trim();
  const extension = fileName.includes(".") ? fileName.split(".").pop() || "" : "";
  if (mime && ALLOWED_IMAGE_MIME_TYPES.has(mime)) return true;
  if (extension && ALLOWED_IMAGE_EXTENSIONS.has(extension)) return true;
  return false;
}

function previewText(message: ChatMessage) {
  if (message.type === "image") return "Photo";
  return message.text || "Message";
}

function shareTextForMessage(message: ChatMessage, otherUserName: string) {
  if (message.type === "image") {
    return message.imageUrl ? `Photo from ${otherUserName}: ${message.imageUrl}` : `Photo from ${otherUserName}`;
  }
  return message.text || "Message";
}

/** Timestamp formatting is memoized per row — toLocaleTimeString is costly on Android. */
function formatMessageClock(timestamp: string) {
  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/**
 * Animated "typing..." dots with their own ticker.
 * The dots used to live in the screen state, so every 350 ms tick re-rendered the header, the
 * composer and the entire message list. Isolating the ticker keeps the list untouched.
 */
const TypingDotsText = React.memo(function TypingDotsText({ style }: { style?: object }) {
  const [dotCount, setDotCount] = useState(1);
  useEffect(() => {
    const timer = setInterval(() => {
      setDotCount((prev) => (prev >= 3 ? 1 : prev + 1));
    }, 350);
    return () => clearInterval(timer);
  }, []);
  return <Text style={style}>{"typing" + ".".repeat(dotCount)}</Text>;
});

type ChatMessageRowProps = {
  item: ChatMessage;
  chatUi: ChatUiTokens;
  otherUserAvatar?: string;
  myUserId?: string;
  onSelect: (message: ChatMessage) => void;
};

const ChatMessageRow = React.memo(
  function ChatMessageRow({ item, chatUi, otherUserAvatar, myUserId, onSelect }: ChatMessageRowProps) {
    const isMe = item.senderId === "me";
    const isTemp = item.id.startsWith("temp-");
    const statusIcon = item.isRead ? "checkmark-done" : isTemp ? "checkmark" : "checkmark-done";
    const statusColor = item.isRead ? chatUi.primary : chatUi.textSub;
    const myReaction = myUserId && item.reactionByUser ? item.reactionByUser[myUserId] : undefined;
    const clock = formatMessageClock(item.timestamp);

    return (
      <View style={[styles.msgRow, isMe ? styles.rowMe : styles.rowOther]}>
        {!isMe && (
          <View style={[styles.msgAvatarWrap, { borderColor: chatUi.avatarRing }]}>
            <Image source={{ uri: otherUserAvatar }} style={styles.msgAvatar} />
            <View style={[styles.avatarMiniDot, { backgroundColor: chatUi.online }]} />
          </View>
        )}
        <Pressable
          onLongPress={() => onSelect(item)}
          delayLongPress={250}
          style={[
            styles.bubble,
            isMe ? styles.bubbleMe : styles.bubbleOther,
            { shadowColor: chatUi.shadow, backgroundColor: isMe ? chatUi.userBubble : chatUi.otherBubble },
            item.type === "image" && { padding: 6, borderRadius: 20 },
            item.isDeleted && styles.deletedBubble,
          ]}
        >
          {item.replyPreview ? (
            <View style={[styles.replyPreview, { borderLeftColor: chatUi.primaryLight }]}>
              <Ionicons name="return-up-back-outline" size={13} color={chatUi.textSub} />
              <Text numberOfLines={1} style={[styles.replyPreviewText, { color: chatUi.textSub }]}>
                {item.replyPreview}
              </Text>
            </View>
          ) : null}
          {item.type === "image" && item.imageUrl ? (
            <Image source={{ uri: item.imageUrl }} style={styles.chatImage} resizeMode="cover" />
          ) : null}
          {item.text && item.text !== "Photo" && item.text !== "[Image]" ? (
            <Text style={[
              styles.bubbleText,
              { color: chatUi.textMain, paddingHorizontal: item.type === "image" ? 6 : 0 },
              item.isDeleted && styles.deletedText,
            ]}>
              {item.text}
            </Text>
          ) : null}
          {item.editedAt && !item.isDeleted ? (
            <Text style={[styles.editedTag, { color: chatUi.textSub }]}>edited</Text>
          ) : null}
          {item.type === "image" && (item.originalSize || item.compressedSize) ? (
            <Text style={[styles.imageMeta, { color: chatUi.textSub }]}>
              {formatFileSize(item.originalSize)} {"->"} {formatFileSize(item.compressedSize)}
            </Text>
          ) : null}
          {item.reactions && item.reactions.length > 0 ? (
            <View style={styles.reactionRow}>
              {item.reactions.map((reaction) => (
                <View
                  key={item.id + "-" + reaction.emoji}
                  style={[
                    styles.reactionChip,
                    myReaction === reaction.emoji && {
                      borderColor: chatUi.primaryLight,
                      backgroundColor: chatUi.primary + "22",
                    },
                  ]}
                >
                  <Text style={styles.reactionChipText}>{reaction.emoji} {reaction.count}</Text>
                </View>
              ))}
            </View>
          ) : null}
          <View style={styles.bubbleFooter}>
            <Text style={[styles.bubbleTime, { color: chatUi.textSub }]}>{clock}</Text>
            {isMe && <Ionicons name={statusIcon} size={14} color={statusColor} style={{ marginLeft: 4 }} />}
          </View>
        </Pressable>
      </View>
    );
  },
  (prev, next) =>
    prev.item === next.item &&
    prev.chatUi === next.chatUi &&
    prev.otherUserAvatar === next.otherUserAvatar &&
    prev.myUserId === next.myUserId &&
    prev.onSelect === next.onSelect,
);

type ChatUiTokens = {
  bgGradient: [string, string, string];
  headerBg: string;
  inputBg: string;
  glassBorder: string;
  otherBubble: string;
  userBubble: string;
  primary: string;
  primaryLight: string;
  primaryDark: string;
  textMain: string;
  textSub: string;
  shadow: string;
  avatarRing: string;
  online: string;
};

function buildChatTokens(colors: ThemeColors, theme: ThemeName): ChatUiTokens {
  const isAetherGreen = theme === "premium-aether-green";
  if (isAetherGreen) {
    return {
      bgGradient: ["#0B1C13", "#0F2B1C", "#0B1C13"],
      headerBg: "rgba(12, 30, 20, 0.85)",
      inputBg: "rgba(12, 30, 20, 0.92)",
      glassBorder: "rgba(134, 239, 172, 0.35)",
      otherBubble: "#143624",
      userBubble: "#1F8A49",
      primary: "#22C55E",
      primaryLight: "#86EFAC",
      primaryDark: "#15803D",
      textMain: "#E9FFF1",
      textSub: "#9BE7B3",
      shadow: "rgba(0,0,0,0.6)",
      avatarRing: "#86EFAC",
      online: "#22C55E",
    };
  }

  return {
    bgGradient: [colors.gradientLight, colors.background, colors.surface],
    headerBg: `${colors.surface}DD`,
    inputBg: `${colors.surface}EE`,
    glassBorder: `${colors.border}BB`,
    otherBubble: colors.chatBubbleOther,
    userBubble: colors.chatBubble,
    primary: colors.primary,
    primaryLight: colors.primaryLight,
    primaryDark: colors.primaryDark,
    textMain: colors.textPrimary,
    textSub: colors.textSecondary,
    shadow: colors.cardShadow,
    avatarRing: colors.primary,
    online: colors.success,
  };
}

export default function ChatDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const {
    chats, refreshChats, sendMessage, sendImageMessage, editMessage,
    deleteMessage, reactToMessage, forwardMessage,
    markChatAsRead, setChatTyping,
  } = useChatsState();
  const { colors, theme, profile } = useSessionState();
  const r = useResponsive();
  const { showToast, showAlert } = useMUI();
  const chatUi = useMemo(() => buildChatTokens(colors, theme), [colors, theme]);

  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [selectedMessage, setSelectedMessage] = useState<ChatMessage | null>(null);
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [editingMessage, setEditingMessage] = useState<ChatMessage | null>(null);
  const [showForwardPicker, setShowForwardPicker] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  const listRef = useRef<FlatList<ChatMessage>>(null);
  const markedChatRef = useRef<string | null>(null);
  const lastMessageIdRef = useRef<string | null>(null);
  const popupMessageIdRef = useRef<string | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingStartedRef = useRef(false);

  const chat = useMemo(() => chats.find((c) => c.id === id), [chats, id]);

  // A notification tap (or any deep link) can target a thread the list has not loaded yet.
  // Without this the screen would sit on a spinner forever; one refresh resolves it.
  const threadLookupRef = useRef<string | null>(null);
  useEffect(() => {
    if (!id || chat) return;
    if (threadLookupRef.current === id) return;
    threadLookupRef.current = id;
    void refreshChats?.().catch(() => {});
  }, [chat, id, refreshChats]);
  // Destructured so hook dependency arrays reference a stable primitive instead of an optional
  // chain. That keeps the React Compiler from bailing out of this screen.
  const chatId = chat?.id;
  const typingName = useChatTyping(chatId);

  // Pagination: Show only the most recent "scrollable" data initially
  const [displayLimit, setDisplayLimit] = useState(25);
  const displayMessages = useMemo(() => {
    const all = chat?.messages || [];
    return all.slice(-displayLimit); // Last N messages
  }, [chat?.messages, displayLimit]);

  const otherChats = useMemo(
    () => chats.filter((thread) => thread.id !== chat?.id),
    [chats, chat?.id],
  );

  // Mark as read
  useEffect(() => {
    if (!chatId) return;
    if (markedChatRef.current === chatId) return;
    markedChatRef.current = chatId;
    void (async () => {
      try { await markChatAsRead(chatId, { limit: displayLimit }); } catch { /* ignore */ }
    })();
  }, [chatId, markChatAsRead, displayLimit]);

  // Initialize popup dedupe ref only when opening a different chat thread.
  useEffect(() => {
    const messages = chat?.messages || [];
    popupMessageIdRef.current = messages[messages.length - 1]?.id || null;
    // Intentionally keyed on the thread only: reopening the same thread must not re-announce.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId]);

  useEffect(() => {
    const messages = chat?.messages || [];
    const latest = messages[messages.length - 1];
    if (!latest || latest.senderId === "me") return;
    if (popupMessageIdRef.current === latest.id) return;
    popupMessageIdRef.current = latest.id;
    showToast(
      latest.type === "image" ? "Photo received" : redactSensitiveText(latest.text) || "New message",
      "info",
      2800,
      `New message from ${chat?.otherUserName || "User"}`,
    );
  }, [chat?.messages, chat?.otherUserName, showToast]);

  // Scroll logic
  useEffect(() => {
    if (displayMessages.length === 0) return;
    const lastId = displayMessages[displayMessages.length - 1].id;
    if (lastMessageIdRef.current !== lastId) {
      lastMessageIdRef.current = lastId;
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 150);
    }
  }, [displayMessages]);

  const stopTypingSignal = useCallback(() => {
    if (!chatId) return;
    if (typingTimeoutRef.current) { clearTimeout(typingTimeoutRef.current); typingTimeoutRef.current = null; }
    if (typingStartedRef.current) { setChatTyping(chatId, false); typingStartedRef.current = false; }
  }, [chatId, setChatTyping]);

  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      if (chatId && typingStartedRef.current) {
        setChatTyping(chatId, false);
        typingStartedRef.current = false;
      }
    };
  }, [chatId, setChatTyping]);

  const onTextChanged = useCallback((next: string) => {
    setText(next);
    if (!chatId) return;
    if (!next.trim()) { stopTypingSignal(); return; }
    if (!typingStartedRef.current) { setChatTyping(chatId, true); typingStartedRef.current = true; }
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      if (typingStartedRef.current) { setChatTyping(chatId, false); typingStartedRef.current = false; }
    }, 1500);
  }, [chatId, setChatTyping, stopTypingSignal]);

  async function onSend() {
    if (!chat?.id || !text.trim() || sending) return;
    const content = text.trim();
    stopTypingSignal();
    const policy = checkChatMessagePolicy(content);
    if (!policy.allowed) {
      showToast(policy.message, "error", 3800);
      return;
    }
    setSending(true);
    try {
      if (editingMessage) {
        await editMessage(chat.id, editingMessage.id, content);
        setEditingMessage(null);
        showToast("Message updated", "success", 2000);
      } else {
        await sendMessage(chat.id, content, { replyToMessageId: replyingTo?.id });
        setReplyingTo(null);
      }
      setText("");
      // Force scroll to bottom after sending
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Message could not be sent.", "error");
    } finally { setSending(false); }
  }

  async function onPickImage() {
    if (!chat?.id || uploadingImage) return;
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      showToast("Allow camera roll access to send images.", "warning");
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: IMAGE_MEDIA_TYPE,
      quality: 1,
      allowsEditing: false,
    });
    if (res.canceled || !res.assets?.length) return;

    const asset = res.assets[0];
    if (!isImageAssetAllowed(asset)) {
      showToast("Only JPG, JPEG, PNG, and WebP are allowed.", "warning", 3200, "Invalid file");
      return;
    }

    setUploadingImage(true);
    try {
      const optimizedImage = await optimizeImageForUpload({
        uri: asset.uri,
        originalSize: asset.fileSize,
        maxWidth: Number.isFinite(asset.width) && asset.width > 1600 ? 1600 : undefined,
        compress: 0.68,
        name: asset.fileName || `chat-${Date.now()}.jpg`,
      });

      await sendImageMessage(chat.id, {
        uri: optimizedImage.uri,
        name: optimizedImage.name,
        type: "image/jpeg",
        originalSize: optimizedImage.originalSize || undefined,
        compressedSize: optimizedImage.compressedSize || undefined,
      });
      showToast(
        `Original: ${formatFileSize(optimizedImage.originalSize)} -> Compressed: ${formatFileSize(optimizedImage.compressedSize)}`,
        "success",
        4200,
        "Image optimized",
      );
      setText(""); // Reset text if any
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 150);
    } catch {
      showToast("Image could not be sent.", "error");
    } finally { setUploadingImage(false); }
  }

  function closeActionSheet() {
    if (actionBusy) return;
    setSelectedMessage(null);
    setShowForwardPicker(false);
  }

  function loadOlderMessages() {
    if (!chat?.id) return;
    const nextLimit = displayLimit + 25;
    setDisplayLimit(nextLimit);
    void markChatAsRead(chat.id, { limit: nextLimit }).catch(() => { });
  }

  function startReplyFromSelected() {
    if (!selectedMessage) return;
    if (selectedMessage.isDeleted) {
      showToast("Cannot reply to deleted message.", "warning");
      return;
    }
    setEditingMessage(null);
    setReplyingTo(selectedMessage);
    setSelectedMessage(null);
  }

  function startEditFromSelected() {
    if (!selectedMessage || selectedMessage.type === "image" || selectedMessage.isDeleted) return;
    setReplyingTo(null);
    setEditingMessage(selectedMessage);
    setText(selectedMessage.text || "");
    setSelectedMessage(null);
  }

  async function copySelectedMessage() {
    if (!selectedMessage || actionBusy) return;
    const content = selectedMessage.type === "image"
      ? selectedMessage.imageUrl || "Photo"
      : selectedMessage.text;
    if (!content) {
      showToast("Nothing to copy.", "info");
      return;
    }
    setActionBusy(true);
    try {
      await Clipboard.setStringAsync(content);
      showToast("Copied to clipboard", "success", 1800);
      setSelectedMessage(null);
    } catch {
      showToast("Copy failed.", "error");
    } finally {
      setActionBusy(false);
    }
  }

  async function shareSelectedMessage() {
    if (!selectedMessage || actionBusy) return;
    setActionBusy(true);
    try {
      await Share.share({
        title: "Share message",
        message: shareTextForMessage(selectedMessage, chat?.otherUserName || "User"),
      });
      setSelectedMessage(null);
    } catch {
      showToast("Share failed.", "error");
    } finally {
      setActionBusy(false);
    }
  }

  async function reactToSelectedMessage(emoji: string) {
    if (!chat?.id || !selectedMessage || actionBusy) return;
    setActionBusy(true);
    try {
      await reactToMessage(chat.id, selectedMessage.id, emoji);
      setSelectedMessage(null);
    } catch {
      showToast("Could not react to message.", "error");
    } finally {
      setActionBusy(false);
    }
  }

  async function deleteSelectedMessage() {
    if (!chat?.id || !selectedMessage || actionBusy) return;
    setActionBusy(true);
    try {
      await deleteMessage(chat.id, selectedMessage.id);
      setSelectedMessage(null);
      showToast("Message deleted", "success", 2000);
    } catch {
      showToast("Delete failed.", "error");
    } finally {
      setActionBusy(false);
    }
  }

  function forwardSelectedMessage() {
    if (!selectedMessage) return;
    if (selectedMessage.isDeleted) {
      showToast("Deleted messages cannot be forwarded.", "warning");
      return;
    }
    if (otherChats.length === 0) {
      showToast("No other chats available.", "warning");
      return;
    }
    setShowForwardPicker(true);
  }

  async function forwardToChat(targetChatId: string) {
    if (!chat?.id || !selectedMessage || actionBusy) return;
    setActionBusy(true);
    try {
      await forwardMessage(chat.id, selectedMessage.id, targetChatId);
      setShowForwardPicker(false);
      setSelectedMessage(null);
      showToast("Message forwarded", "success", 2200);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Forward failed.", "error");
    } finally {
      setActionBusy(false);
    }
  }

  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
  const keyboardAnim = useAnimatedValue(0);

  useEffect(() => {
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";

    const showSub = Keyboard.addListener(showEvent, (e) => {
      setIsKeyboardVisible(true);
      if (Platform.OS === "ios") {
        const kbHeight = e.endCoordinates.height;
        Animated.timing(keyboardAnim, {
          toValue: kbHeight,
          duration: 250,
          useNativeDriver: false,
        }).start();
      }
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setIsKeyboardVisible(false);
      if (Platform.OS === "ios") {
        Animated.timing(keyboardAnim, {
          toValue: 0,
          duration: 250,
          useNativeDriver: false,
        }).start();
      }
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [keyboardAnim]);

  const handleKeyPress = (e: any) => {
    if (e.nativeEvent.key === 'Enter') {
      onSend();
    }
  };

  const handleSelectMessage = useCallback((message: ChatMessage) => {
    setSelectedMessage(message);
    setShowForwardPicker(false);
  }, []);

  const renderMessage = useCallback(
    ({ item }: { item: ChatMessage }) => (
      <ChatMessageRow
        item={item}
        chatUi={chatUi}
        otherUserAvatar={chat?.otherUserAvatar}
        myUserId={profile.id}
        onSelect={handleSelectMessage}
      />
    ),
    [chat?.otherUserAvatar, chatUi, handleSelectMessage, profile.id],
  );

  if (!chat) {
    return (
      <View style={[styles.centered, { padding: 20, justifyContent: "flex-start", paddingTop: insets.top + 60 }]}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 22 }}>
          <ShimmerAvatar size={44} />
          <View style={{ flex: 1, gap: 8 }}>
            <Shimmer width="55%" height={14} borderRadius={6} />
            <Shimmer width="30%" height={10} borderRadius={6} />
          </View>
        </View>
        <ShimmerRows count={6} avatarSize={36} />
      </View>
    );
  }

  // Calculate input bar total height for FlatList bottom padding
  const INPUT_BAR_HEIGHT = 76;
  const bottomSafe = insets.bottom > 0 ? insets.bottom : 4;

  return (
    <LinearGradient colors={chatUi.bgGradient} style={styles.root}>
      {/* 
        PREMIUM HEADER
      */}
      <View style={[styles.headerContainer, { paddingTop: insets.top + 10 }]}>
        <BlurView
          intensity={40}
          tint="light"
          style={[styles.headerGlass, { borderColor: chatUi.glassBorder, backgroundColor: chatUi.headerBg }]}
        >
          <Pressable onPress={() => safeBack()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={24} color={chatUi.textMain} />
          </Pressable>
          <View style={styles.headerUser}>
            <View style={styles.avatarBorder}>
              <Image source={{ uri: chat.otherUserAvatar }} style={styles.headerAvatar} />
              <View style={[styles.onlineDot, { backgroundColor: chat.otherUserOnline ? chatUi.online : "#94A3B8" }]} />
            </View>
            <View style={styles.headerText}>
              <Text style={[styles.headerName, { color: chatUi.textMain }]}>{chat.otherUserName}</Text>
              <Text style={[styles.headerStatus, { color: chatUi.textSub }]}>
                {typingName
                  ? <TypingDotsText style={[styles.headerStatus, { color: chatUi.textSub }]} />
                  : (chat.otherUserOnline ? "Online" : "Away")}
              </Text>
            </View>
          </View>
          <View style={styles.headerActions}>
            <Pressable onPress={() => showToast("Hold any message to open actions.", "info", 2200)}>
              <Ionicons name="ellipsis-horizontal" size={24} color={chatUi.textMain} />
            </Pressable>
          </View>
        </BlurView>
      </View>

      {/* 
        CHAT MESSAGES
      */}
      <FlatList
        ref={listRef}
        data={displayMessages}
        keyExtractor={(m) => m.id}
        style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: INPUT_BAR_HEIGHT + bottomSafe + 10, ...centeredContent(r.width) }}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        removeClippedSubviews={true}
        initialNumToRender={15}
        maxToRenderPerBatch={10}
        windowSize={10}
        ListHeaderComponent={
          (chat.messages.length > displayMessages.length) ? (
            <View style={styles.loadOlderWrap}>
              <Pressable style={[styles.loadOlderBtn, { borderColor: chatUi.glassBorder }]} onPress={loadOlderMessages}>
                <Ionicons name="time-outline" size={14} color={chatUi.textSub} />
                <Text style={[styles.loadOlderText, { color: chatUi.textSub }]}>Load older messages</Text>
              </Pressable>
            </View>
          ) : null
        }
        renderItem={renderMessage}
        showsVerticalScrollIndicator={false}
      />

      {typingName ? (
        <View style={styles.typingWrap}>
          <View style={[styles.typingBubble, { backgroundColor: chatUi.otherBubble, borderColor: chatUi.glassBorder }]}>
            <TypingDotsText style={[styles.typingText, { color: chatUi.textSub }]} />
          </View>
        </View>
      ) : null}

      {(replyingTo || editingMessage) ? (
        <View style={[styles.contextBar, { borderTopColor: chatUi.glassBorder, backgroundColor: chatUi.inputBg }]}>
          <View style={styles.contextTextWrap}>
            <Text style={[styles.contextTitle, { color: chatUi.primaryLight }]}>
              {editingMessage ? "Editing message" : "Replying"}
            </Text>
            <Text style={[styles.contextBody, { color: chatUi.textSub }]} numberOfLines={1}>
              {editingMessage ? (editingMessage.text || "Message") : previewText(replyingTo as ChatMessage)}
            </Text>
          </View>
          <Pressable
            onPress={() => {
              setReplyingTo(null);
              setEditingMessage(null);
              setText("");
            }}
            style={styles.contextCloseBtn}
          >
            <Ionicons name="close" size={18} color={chatUi.textSub} />
          </Pressable>
        </View>
      ) : null}

      {/* 
        GLASS INPUT BOX - Absolutely positioned at bottom, animated with keyboard
      */}
      <Animated.View style={[
        styles.inputContainer,
        { bottom: Platform.OS === "ios" ? keyboardAnim : 0, paddingBottom: isKeyboardVisible ? 8 : bottomSafe }
      ]}>
        <BlurView intensity={30} tint="light" style={[styles.inputGlass, { borderColor: chatUi.glassBorder, backgroundColor: chatUi.inputBg }]}>
          <Pressable onPress={onPickImage} style={styles.inputUtil} disabled={uploadingImage || sending}>
            {uploadingImage ? (
              <ActivityIndicator size="small" color={chatUi.primary} />
            ) : (
              <Ionicons name="image-outline" size={24} color={chatUi.textSub} />
            )}
          </Pressable>
          <TextInput
            style={[styles.textInput, { color: chatUi.textMain }]}
            placeholder={editingMessage ? "Edit message..." : "Type your message..."}
            placeholderTextColor={chatUi.textSub}
            value={text}
            onChangeText={onTextChanged}
            multiline={false}
            onSubmitEditing={onSend}
            blurOnSubmit={false}
            onKeyPress={handleKeyPress}
            editable={!sending && !uploadingImage}
          />

          <Pressable testID="chat-send-button" onPress={onSend} style={styles.sendBtnWrap} disabled={!text.trim() || sending || uploadingImage}>
            <LinearGradient colors={[chatUi.primaryLight, chatUi.primaryDark]} style={[styles.sendBtnGlow, { shadowColor: chatUi.primary }]}>
              {sending ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="send" size={20} color="#FFF" />}
            </LinearGradient>
            <View style={[styles.sendBtnActiveIndicator, { backgroundColor: chatUi.primary }]} />
          </Pressable>
        </BlurView>
      </Animated.View>

      <Modal
        visible={Boolean(selectedMessage)}
        transparent
        animationType="fade"
        onRequestClose={closeActionSheet}
      >
        <Pressable style={styles.modalOverlay} onPress={closeActionSheet}>
          <Pressable style={styles.actionSheet} onPress={() => undefined}>
            <View style={styles.actionSheetHandle} />
            <Text style={styles.actionSheetTitle}>Message actions</Text>
            <Text style={styles.actionSheetPreview} numberOfLines={2}>
              {selectedMessage ? previewText(selectedMessage) : ""}
            </Text>

            <View style={styles.quickReactionRow}>
              {QUICK_REACTIONS.map((emoji) => (
                <Pressable
                  key={emoji}
                  style={({ pressed }) => [styles.quickReactionBtn, pressed && styles.quickReactionBtnPressed]}
                  onPress={() => { void reactToSelectedMessage(emoji); }}
                  disabled={actionBusy}
                >
                  <Text style={styles.quickReactionText}>{emoji}</Text>
                </Pressable>
              ))}
            </View>

            <Pressable style={styles.actionRow} onPress={startReplyFromSelected} disabled={actionBusy}>
              <Ionicons name="return-up-back-outline" size={18} color="#0F172A" />
              <Text style={styles.actionLabel}>Reply</Text>
            </Pressable>
            <Pressable style={styles.actionRow} onPress={() => { void shareSelectedMessage(); }} disabled={actionBusy}>
              <Ionicons name="share-social-outline" size={18} color="#0F172A" />
              <Text style={styles.actionLabel}>Share</Text>
            </Pressable>
            <Pressable style={styles.actionRow} onPress={forwardSelectedMessage} disabled={actionBusy}>
              <Ionicons name="arrow-redo-outline" size={18} color="#0F172A" />
              <Text style={styles.actionLabel}>Forward</Text>
            </Pressable>
            <Pressable style={styles.actionRow} onPress={() => { void copySelectedMessage(); }} disabled={actionBusy}>
              <Ionicons name="copy-outline" size={18} color="#0F172A" />
              <Text style={styles.actionLabel}>Copy</Text>
            </Pressable>

            {selectedMessage?.senderId === "me" && selectedMessage.type !== "image" && !selectedMessage.isDeleted ? (
              <Pressable style={styles.actionRow} onPress={startEditFromSelected} disabled={actionBusy}>
                <Ionicons name="create-outline" size={18} color="#0F172A" />
                <Text style={styles.actionLabel}>Edit</Text>
              </Pressable>
            ) : null}

            {selectedMessage?.senderId === "me" && !selectedMessage.isDeleted ? (
              <Pressable
                style={[styles.actionRow, styles.actionDangerRow]}
                onPress={() => {
                  // react-native-web's Alert is a no-op; the in-app dialog works everywhere.
                  showAlert({
                    title: "Delete message",
                    message: "Delete this message?",
                    type: "warning",
                    confirmText: "Delete",
                    destructive: true,
                    onConfirm: () => { void deleteSelectedMessage(); },
                  });
                }}
                disabled={actionBusy}
              >
                <Ionicons name="trash-outline" size={18} color="#EF4444" />
                <Text style={[styles.actionLabel, styles.actionDangerText]}>Delete</Text>
              </Pressable>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={showForwardPicker}
        transparent
        animationType="slide"
        onRequestClose={() => setShowForwardPicker(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => !actionBusy && setShowForwardPicker(false)}>
          <Pressable style={styles.forwardSheet} onPress={() => undefined}>
            <View style={styles.actionSheetHandle} />
            <Text style={styles.actionSheetTitle}>Forward to</Text>
            {otherChats.length === 0 ? (
              <View style={styles.forwardEmptyWrap}>
                <Ionicons name="chatbubbles-outline" size={26} color="#94A3B8" />
                <Text style={styles.forwardEmptyText}>No other chats available.</Text>
              </View>
            ) : (
              <FlatList
                data={otherChats}
                keyExtractor={(item) => item.id}
                style={styles.forwardList}
                renderItem={({ item }) => (
                  <Pressable
                    style={({ pressed }) => [styles.forwardRow, pressed && styles.forwardRowPressed]}
                    onPress={() => { void forwardToChat(item.id); }}
                    disabled={actionBusy}
                  >
                    <View style={styles.forwardAvatar}>
                      <Text style={styles.forwardAvatarText}>{item.otherUserName.charAt(0).toUpperCase()}</Text>
                    </View>
                    <View style={styles.forwardTextWrap}>
                      <Text style={styles.forwardName} numberOfLines={1}>{item.otherUserName}</Text>
                      <Text style={styles.forwardPreview} numberOfLines={1}>{item.lastMessage || "No messages yet"}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color="#64748B" />
                  </Pressable>
                )}
              />
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  centered: { flex: 1, justifyContent: "center", alignItems: "center" },

  headerContainer: { zIndex: 100, paddingHorizontal: 15, marginBottom: 10 },
  headerGlass: {
    flexDirection: "row", alignItems: "center", padding: 12, borderRadius: 30,
    borderWidth: 1, overflow: "hidden",
    shadowColor: "rgba(0,0,0,0.1)", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 10
  },
  backBtn: { padding: 5 },
  headerUser: { flex: 1, flexDirection: "row", alignItems: "center", marginLeft: 10 },
  avatarBorder: { position: "relative" },
  headerAvatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: "#FFF" },
  onlineDot: { position: "absolute", bottom: 0, right: 0, width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: "#FFF" },
  headerText: { marginLeft: 10 },
  headerName: { fontSize: 18, fontWeight: "700" },
  headerStatus: { fontSize: 12, marginTop: 1 },
  headerActions: { flexDirection: "row", alignItems: "center", paddingRight: 5 },
  loadOlderWrap: { alignItems: "center", marginBottom: 10 },
  loadOlderBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: "rgba(15,23,42,0.25)",
  },
  loadOlderText: { fontSize: 12, fontFamily: "Poppins_600SemiBold" },

  msgRow: { flexDirection: "row", marginBottom: 20, alignItems: "flex-end" },
  rowMe: { justifyContent: "flex-end" },
  rowOther: { justifyContent: "flex-start" },
  msgAvatarWrap: { width: 40, height: 40, borderRadius: 20, borderWidth: 2, padding: 2, marginRight: 8, position: "relative" },
  msgAvatar: { width: "100%", height: "100%", borderRadius: 16 },
  avatarMiniDot: { position: "absolute", bottom: -2, right: -2, width: 10, height: 10, borderRadius: 5, borderWidth: 1.5, borderColor: "#FFF" },

  bubble: {
    maxWidth: "75%", paddingVertical: 12, paddingHorizontal: 16, borderRadius: 24,
    elevation: 8, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.15, shadowRadius: 8
  },
  bubbleMe: { borderBottomRightRadius: 4 },
  bubbleOther: { borderBottomLeftRadius: 4 },
  bubbleText: { fontSize: 16, lineHeight: 22, fontWeight: "500" },
  deletedBubble: { opacity: 0.75 },
  deletedText: { fontStyle: "italic" },
  replyPreview: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderLeftWidth: 3,
    paddingLeft: 6,
    marginBottom: 6,
  },
  replyPreviewText: { fontSize: 11, fontFamily: "Poppins_500Medium", flexShrink: 1 },
  editedTag: { fontSize: 10, marginTop: 4, fontFamily: "Poppins_500Medium" },
  reactionRow: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 5 },
  reactionChip: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(148,163,184,0.5)",
    backgroundColor: "rgba(15,23,42,0.2)",
  },
  reactionChipText: { fontSize: 11, fontFamily: "Poppins_600SemiBold", color: "#E2E8F0" },
  bubbleFooter: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", marginTop: 4 },
  bubbleTime: { fontSize: 10, fontWeight: "600" },
  chatImage: { width: 220, height: 260, borderRadius: 16, marginBottom: 8 },
  imageMeta: { fontSize: 10, fontWeight: "600", marginTop: 2, marginBottom: 3, paddingHorizontal: 6 },
  typingWrap: { paddingHorizontal: 20, paddingBottom: 4 },
  typingBubble: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 5,
    maxWidth: "65%",
  },
  typingText: { fontSize: 12, fontFamily: "Poppins_500Medium" },
  contextBar: {
    marginHorizontal: 15,
    borderTopWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginBottom: 4,
    flexDirection: "row",
    alignItems: "center",
  },
  contextTextWrap: { flex: 1 },
  contextTitle: { fontSize: 12, fontFamily: "Poppins_700Bold" },
  contextBody: { fontSize: 12, marginTop: 1, fontFamily: "Poppins_500Medium" },
  contextCloseBtn: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },

  inputContainer: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 15 },
  inputGlass: {
    flexDirection: "row", alignItems: "center", paddingVertical: 6, paddingHorizontal: 8, borderRadius: 34,
    borderWidth: 1, overflow: "hidden",
    shadowColor: "rgba(0,0,0,0.1)", shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.1, shadowRadius: 10
  },
  textInput: { flex: 1, paddingHorizontal: 12, fontSize: 16, height: 44 },
  inputUtil: { padding: 10 },
  sendBtnWrap: { position: "relative", marginLeft: 5 },
  sendBtnGlow: { width: 50, height: 50, borderRadius: 25, justifyContent: "center", alignItems: "center", elevation: 10, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.5, shadowRadius: 8 },
  sendBtnActiveIndicator: { position: "absolute", top: 0, right: 0, width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: "#FFF" },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(2,6,23,0.55)",
    justifyContent: "flex-end",
    padding: 10,
  },
  actionSheet: {
    backgroundColor: "#F8FAFC",
    borderRadius: 18,
    paddingTop: 8,
    paddingBottom: 10,
    paddingHorizontal: 12,
  },
  forwardSheet: {
    backgroundColor: "#F8FAFC",
    borderRadius: 18,
    paddingTop: 8,
    paddingBottom: 12,
    paddingHorizontal: 12,
    maxHeight: "68%",
  },
  actionSheetHandle: {
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: "#CBD5E1",
    alignSelf: "center",
    marginBottom: 10,
  },
  actionSheetTitle: { fontSize: 15, fontFamily: "Poppins_700Bold", color: "#0F172A" },
  actionSheetPreview: { fontSize: 12, color: "#64748B", marginTop: 2, marginBottom: 10, fontFamily: "Poppins_500Medium" },
  quickReactionRow: { flexDirection: "row", gap: 8, marginBottom: 8, flexWrap: "wrap" },
  quickReactionBtn: {
    width: 40,
    height: 36,
    borderRadius: 12,
    backgroundColor: "#E2E8F0",
    alignItems: "center",
    justifyContent: "center",
  },
  quickReactionBtnPressed: { backgroundColor: "#CBD5E1" },
  quickReactionText: { fontSize: 18 },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 10,
  },
  actionLabel: { fontSize: 14, color: "#0F172A", fontFamily: "Poppins_600SemiBold" },
  actionDangerRow: { backgroundColor: "#FEF2F2" },
  actionDangerText: { color: "#EF4444" },
  forwardList: { marginTop: 8 },
  forwardRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 12,
  },
  forwardRowPressed: { backgroundColor: "#EEF2FF" },
  forwardAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#334155",
    alignItems: "center",
    justifyContent: "center",
  },
  forwardAvatarText: { color: "#fff", fontSize: 14, fontFamily: "Poppins_700Bold" },
  forwardTextWrap: { flex: 1 },
  forwardName: { fontSize: 13, fontFamily: "Poppins_600SemiBold", color: "#0F172A" },
  forwardPreview: { fontSize: 11, marginTop: 1, color: "#64748B", fontFamily: "Poppins_500Medium" },
  forwardEmptyWrap: { alignItems: "center", justifyContent: "center", paddingVertical: 20, gap: 6 },
  forwardEmptyText: { color: "#64748B", fontSize: 13, fontFamily: "Poppins_500Medium" },
});
