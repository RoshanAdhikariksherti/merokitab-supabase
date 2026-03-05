import React, { useEffect, useMemo, useRef, useState, useCallback } from "react";
import {
  ActivityIndicator, Animated, Dimensions, FlatList, Image,
  KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet,
  Text, TextInput, View, Modal, Linking, Alert, Keyboard
} from "react-native";
import { useLocalSearchParams, router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import * as Clipboard from "expo-clipboard";
import { LinearGradient } from "expo-linear-gradient";
import { BlurView } from "expo-blur";
import {
  useChatTyping, useChatsState, useSessionState, type ChatMessage,
} from "@/context/AppContext";
import { themes } from "@/constants/colors";

const SCREEN_WIDTH = Dimensions.get("window").width;
const USE_NATIVE = Platform.OS !== "web";
const IMAGE_MEDIA_TYPE = ["images"] as ImagePicker.MediaType[];

/* 
  LIGHT PREMIUM MINT DESIGN TOKENS (Glassmorphism)
*/
const PREMIUM_UI = {
  bgGradient: ["#E2F3ED", "#BEE3D6", "#E2F3ED"] as [string, string, string], // Light Mint Gradient
  headerBg: "rgba(255, 255, 255, 0.4)",
  glassBorder: "rgba(255, 255, 255, 0.6)",
  otherBubble: "#C2F0E0",
  userBubble: "#FFFFFF",
  emeraldGlow: "#10B981",
  textMain: "#1F4D40",
  textSub: "#6A998E",
  shadow: "#4A7A6C",
};

export default function ChatDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const {
    chats, sendMessage, sendImageMessage, editMessage,
    deleteMessage, reactToMessage, forwardMessage,
    markChatAsRead, setChatTyping,
  } = useChatsState();
  const { colors, theme } = useSessionState();

  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [selectedMessage, setSelectedMessage] = useState<ChatMessage | null>(null);
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [editingMessage, setEditingMessage] = useState<ChatMessage | null>(null);
  const [showForwardPicker, setShowForwardPicker] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [copiedFeedback, setCopiedFeedback] = useState(false);

  const listRef = useRef<FlatList>(null);
  const markedChatRef = useRef<string | null>(null);
  const lastMessageIdRef = useRef<string | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingStartedRef = useRef(false);
  const typingAnim = useRef(new Animated.Value(0)).current;

  const chat = useMemo(() => chats.find((c) => c.id === id), [chats, id]);
  const typingName = useChatTyping(chat?.id);

  // Pagination: Show only the most recent "scrollable" data initially
  const [displayLimit, setDisplayLimit] = useState(25);
  const displayMessages = useMemo(() => {
    const all = chat?.messages || [];
    return all.slice(-displayLimit); // Last N messages
  }, [chat?.messages, displayLimit]);

  // Mark as read
  useEffect(() => {
    if (!chat?.id) return;
    if (markedChatRef.current === chat.id) return;
    markedChatRef.current = chat.id;
    void (async () => {
      try { await markChatAsRead(chat.id, { limit: displayLimit }); } catch { /* ignore */ }
    })();
  }, [chat?.id, markChatAsRead, displayLimit]);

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
    if (!chat?.id) return;
    if (typingTimeoutRef.current) { clearTimeout(typingTimeoutRef.current); typingTimeoutRef.current = null; }
    if (typingStartedRef.current) { setChatTyping(chat.id, false); typingStartedRef.current = false; }
  }, [chat?.id, setChatTyping]);

  const onTextChanged = useCallback((next: string) => {
    setText(next);
    if (!chat?.id) return;
    if (!next.trim()) { stopTypingSignal(); return; }
    if (!typingStartedRef.current) { setChatTyping(chat.id, true); typingStartedRef.current = true; }
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      if (chat?.id && typingStartedRef.current) { setChatTyping(chat.id, false); typingStartedRef.current = false; }
    }, 1500);
  }, [chat?.id, setChatTyping, stopTypingSignal]);

  async function onSend() {
    if (!chat?.id || !text.trim() || sending) return;
    const content = text.trim();
    stopTypingSignal(); setSending(true);
    try {
      if (editingMessage) { await editMessage(chat.id, editingMessage.id, content); setEditingMessage(null); }
      else { await sendMessage(chat.id, content, { replyToMessageId: replyingTo?.id }); setReplyingTo(null); }
      setText("");
      // Force scroll to bottom after sending
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
    } catch (error) {
      Alert.alert("Error", "Message could not be sent.");
    } finally { setSending(false); }
  }

  async function onPickImage() {
    if (!chat?.id || uploadingImage) return;
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      Alert.alert("Permission required", "Allow camera roll access to send images.");
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: IMAGE_MEDIA_TYPE,
      quality: 0.8,
      allowsEditing: true, // Allow quick crop/edit for premium feel
    });
    if (res.canceled || !res.assets?.length) return;
    setUploadingImage(true);
    try {
      const asset = res.assets[0];
      await sendImageMessage(chat.id, {
        uri: asset.uri,
        name: asset.fileName || "chat.jpg",
        type: asset.mimeType || "image/jpeg"
      });
      setText(""); // Reset text if any
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 150);
    } catch (error) {
      Alert.alert("Error", "Image could not be sent.");
    } finally { setUploadingImage(false); }
  }

  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const keyboardAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";

    const showSub = Keyboard.addListener(showEvent, (e) => {
      const kbHeight = e.endCoordinates.height;
      setKeyboardHeight(kbHeight);
      Animated.timing(keyboardAnim, {
        toValue: kbHeight,
        duration: Platform.OS === "ios" ? 250 : 200,
        useNativeDriver: false,
      }).start();
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
      Animated.timing(keyboardAnim, {
        toValue: 0,
        duration: Platform.OS === "ios" ? 250 : 150,
        useNativeDriver: false,
      }).start();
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

  if (!chat) return <View style={styles.centered}><ActivityIndicator color={PREMIUM_UI.emeraldGlow} /></View>;

  // Calculate input bar total height for FlatList bottom padding
  const INPUT_BAR_HEIGHT = 76;
  const bottomSafe = insets.bottom > 0 ? insets.bottom : 4;

  return (
    <LinearGradient colors={PREMIUM_UI.bgGradient} style={styles.root}>
      {/* 
        PREMIUM HEADER
      */}
      <View style={[styles.headerContainer, { paddingTop: insets.top + 10 }]}>
        <BlurView intensity={40} tint="light" style={styles.headerGlass}>
          <Pressable onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={24} color={PREMIUM_UI.textMain} />
          </Pressable>
          <View style={styles.headerUser}>
            <View style={styles.avatarBorder}>
              <Image source={{ uri: chat.otherUserAvatar }} style={styles.headerAvatar} />
              <View style={[styles.onlineDot, { backgroundColor: chat.otherUserOnline ? "#10B981" : "#94A3B8" }]} />
            </View>
            <View style={styles.headerText}>
              <Text style={styles.headerName}>{chat.otherUserName}</Text>
              <Text style={styles.headerStatus}>{typingName ? "typing..." : (chat.otherUserOnline ? "Online" : "Away")}</Text>
            </View>
          </View>
          <View style={styles.headerActions}>
            <Pressable onPress={() => Alert.alert("Themes", "Theme selection triggered")}>
              <Ionicons name="color-palette-outline" size={22} color={PREMIUM_UI.textMain} style={{ marginRight: 15 }} />
            </Pressable>
            <Ionicons name="ellipsis-horizontal" size={24} color={PREMIUM_UI.textMain} />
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
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: INPUT_BAR_HEIGHT + bottomSafe + 10 }}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        removeClippedSubviews={true}
        initialNumToRender={15}
        maxToRenderPerBatch={10}
        windowSize={10}
        renderItem={({ item }) => {
          const isMe = item.senderId === "me";
          const isTemp = item.id.startsWith("temp-");
          const statusIcon = item.isRead
            ? "checkmark-done"
            : isTemp
              ? "checkmark"
              : "checkmark-done";
          const statusColor = item.isRead ? PREMIUM_UI.emeraldGlow : PREMIUM_UI.textSub;

          return (
            <View style={[styles.msgRow, isMe ? styles.rowMe : styles.rowOther]}>
              {!isMe && (
                <View style={[styles.msgAvatarWrap, { borderColor: PREMIUM_UI.emeraldGlow }]}>
                  <Image source={{ uri: chat.otherUserAvatar }} style={styles.msgAvatar} />
                  <View style={styles.avatarMiniDot} />
                </View>
              )}
              <View style={[
                styles.bubble,
                isMe ? styles.bubbleMe : styles.bubbleOther,
                { shadowColor: PREMIUM_UI.shadow },
                item.type === "image" && { padding: 6, borderRadius: 20 }
              ]}>
                {item.type === "image" && item.imageUrl ? (
                  <Image source={{ uri: item.imageUrl }} style={styles.chatImage} resizeMode="cover" />
                ) : null}
                {item.text && item.text !== "Photo" && item.text !== "[Image]" ? (
                  <Text style={[styles.bubbleText, { color: PREMIUM_UI.textMain, paddingHorizontal: item.type === 'image' ? 6 : 0 }]}>
                    {item.text}
                  </Text>
                ) : null}
                <View style={styles.bubbleFooter}>
                  <Text style={styles.bubbleTime}>
                    {new Date(item.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </Text>
                  {isMe && <Ionicons name={statusIcon} size={14} color={statusColor} style={{ marginLeft: 4 }} />}
                </View>
              </View>
            </View>
          );
        }}
        showsVerticalScrollIndicator={false}
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
      />

      {/* 
        GLASS INPUT BOX - Absolutely positioned at bottom, animated with keyboard
      */}
      <Animated.View style={[
        styles.inputContainer,
        { bottom: keyboardAnim, paddingBottom: bottomSafe }
      ]}>
        <BlurView intensity={30} tint="light" style={styles.inputGlass}>
          <Pressable onPress={onPickImage} style={styles.inputUtil}>
            <Ionicons name="image-outline" size={24} color={PREMIUM_UI.textSub} />
          </Pressable>
          <TextInput
            style={styles.textInput}
            placeholder="Type your message..."
            placeholderTextColor={PREMIUM_UI.textSub}
            value={text}
            onChangeText={onTextChanged}
            multiline={false}
            onSubmitEditing={onSend}
            blurOnSubmit={false}
            onKeyPress={handleKeyPress}
          />

          <Pressable onPress={onSend} style={styles.sendBtnWrap}>
            <LinearGradient colors={["#34D399", "#10B981"]} style={styles.sendBtnGlow}>
              <Ionicons name="send" size={20} color="#FFF" />
            </LinearGradient>
            <View style={styles.sendBtnActiveIndicator} />
          </Pressable>
        </BlurView>
      </Animated.View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  centered: { flex: 1, justifyContent: "center", alignItems: "center" },

  headerContainer: { zIndex: 100, paddingHorizontal: 15, marginBottom: 10 },
  headerGlass: {
    flexDirection: "row", alignItems: "center", padding: 12, borderRadius: 30,
    borderWidth: 1, borderColor: PREMIUM_UI.glassBorder, overflow: "hidden",
    shadowColor: "rgba(0,0,0,0.1)", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 10
  },
  backBtn: { padding: 5 },
  headerUser: { flex: 1, flexDirection: "row", alignItems: "center", marginLeft: 10 },
  avatarBorder: { position: "relative" },
  headerAvatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: "#FFF" },
  onlineDot: { position: "absolute", bottom: 0, right: 0, width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: "#FFF" },
  headerText: { marginLeft: 10 },
  headerName: { fontSize: 18, fontWeight: "700", color: PREMIUM_UI.textMain },
  headerStatus: { fontSize: 12, color: PREMIUM_UI.textSub, marginTop: 1 },
  headerActions: { flexDirection: "row", alignItems: "center", paddingRight: 5 },

  msgRow: { flexDirection: "row", marginBottom: 20, alignItems: "flex-end" },
  rowMe: { justifyContent: "flex-end" },
  rowOther: { justifyContent: "flex-start" },
  msgAvatarWrap: { width: 40, height: 40, borderRadius: 20, borderWidth: 2, padding: 2, marginRight: 8, position: "relative" },
  msgAvatar: { width: "100%", height: "100%", borderRadius: 16 },
  avatarMiniDot: { position: "absolute", bottom: -2, right: -2, width: 10, height: 10, borderRadius: 5, backgroundColor: "#10B981", borderWidth: 1.5, borderColor: "#FFF" },

  bubble: {
    maxWidth: "75%", paddingVertical: 12, paddingHorizontal: 16, borderRadius: 24,
    elevation: 8, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.15, shadowRadius: 8
  },
  bubbleMe: { backgroundColor: PREMIUM_UI.userBubble, borderBottomRightRadius: 4 },
  bubbleOther: { backgroundColor: PREMIUM_UI.otherBubble, borderBottomLeftRadius: 4 },
  bubbleText: { fontSize: 16, lineHeight: 22, fontWeight: "500" },
  bubbleFooter: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", marginTop: 4 },
  bubbleTime: { fontSize: 10, color: PREMIUM_UI.textSub, fontWeight: "600" },
  chatImage: { width: 220, height: 260, borderRadius: 16, marginBottom: 8 },

  inputContainer: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 15 },
  inputGlass: {
    flexDirection: "row", alignItems: "center", paddingVertical: 6, paddingHorizontal: 8, borderRadius: 34,
    borderWidth: 1, borderColor: PREMIUM_UI.glassBorder, overflow: "hidden",
    backgroundColor: "rgba(255, 255, 255, 0.8)", // 20% transparent (80% opaque)
    shadowColor: "rgba(0,0,0,0.1)", shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.1, shadowRadius: 10
  },
  textInput: { flex: 1, paddingHorizontal: 12, fontSize: 16, color: PREMIUM_UI.textMain, height: 44 },
  inputUtil: { padding: 10 },
  sendBtnWrap: { position: "relative", marginLeft: 5 },
  sendBtnGlow: { width: 50, height: 50, borderRadius: 25, justifyContent: "center", alignItems: "center", elevation: 10, shadowColor: "#10B981", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.5, shadowRadius: 8 },
  sendBtnActiveIndicator: { position: "absolute", top: 0, right: 0, width: 12, height: 12, borderRadius: 6, backgroundColor: "#10B981", borderWidth: 2, borderColor: "#FFF" },
});
