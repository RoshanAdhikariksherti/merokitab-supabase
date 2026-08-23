/**
 * @module schemas
 * Centralized Zod validation schemas for all API request bodies.
 */
import { z } from "zod";

/** Email validation: trims, validates format, lowercases */
export const emailSchema = z.string().trim().email().max(254).transform((value) => value.toLowerCase());

/** Password validation: 8-128 chars, must include letter + number */
export const passwordSchema = z.string().min(8, "Password must be at least 8 characters").max(128, "Password must be at most 128 characters").regex(/[A-Za-z]/, "Password must include a letter").regex(/[0-9]/, "Password must include a number");

export const signupSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: emailSchema,
  password: passwordSchema,
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1),
  twoFactorCode: z.string().trim().length(6).optional(),
});

export const socialLoginSchema = z.object({
  provider: z.enum(["google"]),
  idToken: z.string().trim().optional(),
  accessToken: z.string().trim().optional(),
  email: z.string().trim().optional(),
  name: z.string().trim().optional(),
});

export const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  phone: z.string().trim().max(32).optional(),
  address: z.string().trim().max(255).optional(),
  bio: z.string().trim().max(500).optional(),
  instagram_url: z.string().trim().max(255).optional(),
  language: z.string().trim().max(24).optional(),
  theme: z.string().trim().max(40).optional(),
});

export const updatePasswordSchema = z.object({
  oldPassword: z.string().min(1),
  newPassword: passwordSchema,
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(6).max(256),
  newPassword: passwordSchema,
});

export const createBookSchema = z.object({
  title: z.string().trim().min(2).max(255),
  author: z.string().trim().max(255).optional(),
  publisher: z.string().trim().max(255).optional(),
  description: z.string().trim().max(2e3).optional(),
  price: z.coerce.number().nonnegative().max(1e6),
  original_price: z.coerce.number().nonnegative().max(1e6).optional(),
  condition: z.string().trim().max(40).optional(),
  category: z.string().trim().max(60).optional(),
  categories: z.string().trim().max(500).optional(),
  is_softcopy: z.union([z.string(), z.number(), z.boolean()]).optional(),
  language: z.string().trim().max(60).optional(),
  pages: z.coerce.number().int().min(0).max(2e4).optional(),
  negotiable: z.union([z.string(), z.number(), z.boolean()]).optional(),
  pickup_location: z.string().trim().max(255).optional(),
});

export const createOrderSchema = z.object({
  paymentMethod: z.enum(["esewa", "khalti"]),
  deliveryAddress: z.string().trim().max(255).optional(),
});

export const initiateEsewaSchema = z.object({
  orderId: z.string().trim().min(1).max(128),
  successUrl: z.string().trim().url(),
  failureUrl: z.string().trim().url(),
});

export const initiateKhaltiSchema = z.object({
  orderId: z.string().trim().min(1).max(128),
  returnUrl: z.string().trim().url(),
  websiteUrl: z.string().trim().url(),
});

export const verifyPaymentSchema = z.object({
  orderId: z.string().trim().min(1).max(128),
  transactionUuid: z.string().trim().optional(),
  pidx: z.string().trim().optional(),
});

export const createChatSchema = z.object({
  recipientId: z.string().trim().min(1).max(128),
  bookId: z.string().trim().min(1).max(128),
  message: z.string().trim().max(2e3).optional(),
});

export const sendChatMessageSchema = z.object({
  content: z.string().trim().min(1).max(2e3),
  type: z.enum(["text", "image"]).optional(),
  replyToMessageId: z.string().trim().min(1).max(128).optional(),
});

export const editChatMessageSchema = z.object({
  content: z.string().trim().min(1).max(2e3),
});

export const reactChatMessageSchema = z.object({
  emoji: z.string().trim().max(8),
});

export const forwardChatMessageSchema = z.object({
  targetChatId: z.string().trim().min(1).max(128),
});

export const updateLocationSchema = z.object({
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  locationName: z.string().trim().max(120).optional(),
});

export const savePushTokenSchema = z.object({
  token: z.string().trim().min(10).max(512),
  platform: z.string().trim().max(32).optional(),
});

export const aiChatSchema = z.object({
  message: z.string().trim().min(1).max(500),
});

export const verifyEmailSchema = z.object({
  token: z.string().trim().min(6).max(256),
});

export const deleteAccountSchema = z.object({
  password: z.string().min(1),
});

export const toggleTwoFactorSchema = z.object({
  password: z.string().min(1),
});

export const refreshTokenSchema = z.object({
  refreshToken: z.string().trim().min(1),
});

export const createCategorySchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).optional(),
  icon: z.string().trim().max(100).optional(),
  status: z.enum(["active", "inactive"]).optional(),
});

const analyticsString = (max: number) => z.string().trim().min(1).max(max);
const analyticsOptionalString = (max: number) => z.string().trim().max(max).optional();

export const analyticsEventSchema = z.object({
  sessionId: analyticsString(128),
  eventName: analyticsString(96),
  screenName: analyticsOptionalString(120),
  buttonName: analyticsOptionalString(120),
  funnelName: analyticsOptionalString(96),
  funnelStep: analyticsOptionalString(96),
  properties: z.record(z.string(), z.unknown()).optional(),
  platform: analyticsOptionalString(40),
  appVersion: analyticsOptionalString(40),
  deviceOs: analyticsOptionalString(80),
  networkState: analyticsOptionalString(40),
});

export const analyticsErrorSchema = z.object({
  sessionId: analyticsString(128),
  errorName: analyticsOptionalString(120),
  errorMessage: analyticsString(2000),
  errorStack: analyticsOptionalString(8000),
  screenName: analyticsOptionalString(120),
  source: analyticsOptionalString(40),
  severity: analyticsOptionalString(24),
  context: z.record(z.string(), z.unknown()).optional(),
  platform: analyticsOptionalString(40),
  appVersion: analyticsOptionalString(40),
});

export const analyticsPerformanceSchema = z.object({
  sessionId: analyticsString(128),
  metricName: analyticsString(120),
  durationMs: z.coerce.number().finite().nonnegative(),
  screenName: analyticsOptionalString(120),
  category: analyticsOptionalString(40),
  context: z.record(z.string(), z.unknown()).optional(),
  platform: analyticsOptionalString(40),
  appVersion: analyticsOptionalString(40),
});

export const recommendationPreferencesSchema = z.object({
  location: z.string().trim().max(100).optional(),
  preferred_categories: z.array(z.string().trim().max(50)).max(10).optional(),
  preferred_price_min: z.coerce.number().finite().nonnegative().max(100000).optional(),
  preferred_price_max: z.coerce.number().finite().nonnegative().max(100000).optional(),
  preferred_conditions: z.array(z.enum(["new", "like_new", "good", "fair", "poor"])).max(5).optional(),
});
