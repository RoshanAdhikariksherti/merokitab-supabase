# API Reference

Base URL: `http://<host>:5000`

Auth header for protected routes:

```
Authorization: Bearer <jwt>
```

## Auth

### `POST /api/auth/signup`
Request:
```json
{ "name": "User", "email": "user@example.com", "password": "Password123" }
```
Response:
```json
{
  "token": "...",
  "user": { "id": "...", "user_id": "...", "name": "User", "email": "user@example.com", "email_verified": 0 },
  "verificationRequired": true
}
```

### `POST /api/auth/verify-email`
```json
{ "token": "<email-verification-token>" }
```

### `POST /api/auth/resend-verification`
```json
{ "email": "user@example.com" }
```

### `POST /api/auth/login`
```json
{ "email": "user@example.com", "password": "Password123", "twoFactorCode": "123456" }
```

If 2FA is enabled and no code is provided:
```json
{ "requiresTwoFactor": true, "message": "Two-factor code required..." }
```

### `POST /api/auth/social`
```json
{ "provider": "google", "idToken": "...", "accessToken": "...", "email": "...", "name": "..." }
```

### `POST /api/auth/forgot-password`
```json
{ "email": "user@example.com" }
```

### `POST /api/auth/reset-password`
```json
{ "token": "<reset-token>", "newPassword": "NewPassword123" }
```

### `GET /api/auth/me` (auth)

### `PUT /api/auth/profile` (auth)
Partial update:
```json
{
  "name": "Updated Name",
  "phone": "9800000000",
  "address": "Kathmandu",
  "bio": "Book lover",
  "facebook_url": "",
  "instagram_url": "",
  "language": "en",
  "theme": "light-green"
}
```

### `PUT /api/auth/password` (auth)
```json
{ "oldPassword": "OldPassword123", "newPassword": "NewPassword123" }
```

### `POST /api/auth/2fa/enable` (auth)
```json
{ "password": "CurrentPassword123" }
```

### `POST /api/auth/2fa/disable` (auth)
```json
{ "password": "CurrentPassword123" }
```

### `POST /api/auth/avatar` (auth, multipart)
Field: `avatar` (image)

### `DELETE /api/auth/account` (auth)
```json
{ "password": "CurrentPassword123" }
```

## Books

### `GET /api/books`
Query: `category`, `condition`, `search`, `sort`, `minPrice`, `maxPrice`, `negotiable`, `near`, `radius`, `lat`, `lng`, `page`, `limit`

### `GET /api/books/:id`

### `POST /api/books` (auth, multipart)
Form fields:
- `title`, `author`, `publisher`, `description`
- `price`, `original_price`, `condition`, `category`, `language`, `pages`, `negotiable`
- `image` (optional)

### `POST /api/books/detect` (auth, multipart)
Field: `image`

### `PUT /api/books/:id` (auth)

## Favorites

### `POST /api/favorites/:bookId` (auth)
### `DELETE /api/favorites/:bookId` (auth)
### `GET /api/favorites` (auth)

## Cart

### `GET /api/cart` (auth)
### `POST /api/cart` (auth)
```json
{ "bookId": "<book-id>" }
```
### `PUT /api/cart/:bookId` (auth)
```json
{ "quantity": 1 }
```
### `DELETE /api/cart/:bookId` (auth)
### `DELETE /api/cart` (auth)

## Orders

### `POST /api/orders` (auth)
```json
{ "paymentMethod": "esewa", "deliveryAddress": "Kathmandu" }
```

### `GET /api/orders` (auth)
Query: `type=bought|sold`, `status`

### `GET /api/orders/:id` (auth)
### `GET /api/orders/:id/payment-status` (auth)
### `GET /api/orders/:id/payment-events` (auth)

## Payments

### `POST /api/payments/esewa/initiate` (auth)
```json
{ "orderId": "...", "successUrl": "https://...", "failureUrl": "https://..." }
```

### `GET /api/payments/esewa/checkout/:orderId`
Query: `session=...`

### `POST /api/payments/khalti/initiate` (auth)
```json
{ "orderId": "...", "returnUrl": "https://...", "websiteUrl": "https://..." }
```

### `POST /api/payments/verify` (auth)
```json
{ "orderId": "...", "transactionUuid": "...", "pidx": "..." }
```

### `GET/POST /api/payments/esewa/callback`
Provider callback handler.

### `POST /api/payments/khalti/webhook`
Provider webhook handler.

### `POST /api/payments/reconcile` (auth)
Manual reconciliation for the authenticated buyer.

### `GET /api/payments/audit` (auth)
Query: `limit` (default 100, max 500)

## Chat

### `GET /api/chats` (auth)
### `GET /api/chats/:id/messages` (auth)
### `POST /api/chats` (auth)
```json
{ "recipientId": "...", "bookId": "...", "message": "Hi" }
```
### `POST /api/chats/:id/messages` (auth)
```json
{ "content": "Message text", "type": "text" }
```

WebSocket endpoint:
- `ws://<host>/ws?token=<jwt>`

Message payload:
```json
{ "type": "chat_message", "chatId": "...", "content": "..." }
```

## Privacy / GDPR

### `GET /api/privacy/export` (auth)
Exports account-related data in JSON.

### `POST /api/privacy/delete` (auth)
```json
{ "password": "CurrentPassword123" }
```
Anonymizes account and removes personal data while preserving required relational integrity.

## Misc Product APIs

### `POST /api/reviews` (auth)
### `GET /api/reviews/:userId`
### `GET /api/wallet` (auth)
### `POST /api/wallet/withdraw` (auth)
### `GET /api/notifications` (auth)
### `PUT /api/notifications/read-all` (auth)
### `POST /api/reports` (auth)
### `GET /api/sellers`
### `GET /api/sellers/:id`
### `GET /api/my-books` (auth)
### `GET /api/badges` (auth)
### `GET /api/stats`
### `PUT /api/location` (auth)

## Operational and Health

### Public
- `GET /healthz`
- `GET /readyz`
- `GET /metrics`

### Internal (token-protected)
- `POST /api/internal/payments/reconcile` with `x-reconcile-token`
- `POST /api/internal/db/backup` with `x-backup-token`
