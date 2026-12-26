export type BookCondition = "Like New" | "Good" | "Fair" | "Used";
export type BookCategory =
  | "Fiction"
  | "Science"
  | "Education"
  | "Technology"
  | "Literature"
  | "Children"
  | "History"
  | "Self-Help"
  | "Biography"
  | "Comics"
  | "Religion"
  | "Philosophy"
  | "Psychology"
  | "Business"
  | "Finance"
  | "Health"
  | "Travel"
  | "Art"
  | "Language"
  | "Cooking"
  | "Sports"
  | "Music"
  | "Law"
  | "Softcopy";

export interface Book {
  id: string;
  title: string;
  author: string;
  price: number;
  originalPrice: number;
  condition: BookCondition;
  category: BookCategory;
  categories?: BookCategory[];
  description: string;
  sellerName: string;
  sellerPhone: string;
  sellerLocation: string;
  sellerAvatar?: string;
  pickupLocation?: string;
  imageUri?: string;
  pdfUri?: string;
  /** Locally built 20% preview for paid softcopies; forwarded to the upload RPC on create. */
  pdfPreviewUri?: string;
  createdAt: string;
  isSold: boolean;
  negotiable?: boolean;
  distance?: number;
  isSoftcopy?: boolean;
}

export interface CartItem {
  bookId: string;
  quantity: number;
}

export interface Order {
  id: string;
  items: { book: Book; quantity: number }[];
  totalAmount: number;
  paymentMethod: "esewa" | "khalti";
  status: "pending" | "confirmed" | "delivered" | "cancelled";
  createdAt: string;
}

export interface UserProfile {
  id?: string;
  userId?: string;
  name: string;
  phone: string;
  location: string;
  email: string;
  imageUri?: string;
  avatarUpdatedAt?: string;
  bio?: string;
  gender?: string;
  university?: string;
  customUniversity?: string;
  school?: string;
  interests?: string[];
  hobbies?: string;
  phoneVerified?: boolean;
  latitude?: number;
  longitude?: number;
}

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  type: "order" | "chat" | "promo" | "system";
  read: boolean;
  createdAt: string;
  referenceId?: string;
  icon?: string;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  text: string;
  timestamp: string;
  type?: "text" | "image";
  imageUrl?: string;
  originalSize?: number;
  compressedSize?: number;
  isRead?: boolean;
  isDeleted?: boolean;
  editedAt?: string;
  deletedAt?: string;
  replyToMessageId?: string;
  replyPreview?: string;
  reactionByUser?: Record<string, string>;
  reactions?: { emoji: string; count: number }[];
}

export interface ChatThread {
  id: string;
  bookId: string;
  bookTitle: string;
  otherUserId: string;
  otherUserName: string;
  otherUserAvatar?: string;
  otherUserOnline?: boolean;
  otherUserLastSeen?: string;
  messages: ChatMessage[];
  lastMessage?: string;
  lastMessageTime?: string;
  unreadCount: number;
}

export type ThemeName =
  | "light"
  | "dark"
  | "light-green"
  | "light-blue"
  | "light-purple"
  | "light-pink"
  | "light-red"
  | "lime"
  | "premium-gold"
  | "premium-blue"
  | "premium-purple"
  | "premium-gray"
  | "premium-dark"
  | "premium-mint"
  | "premium-aether-green";
