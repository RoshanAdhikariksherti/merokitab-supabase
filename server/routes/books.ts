/**
 * @module routes/books
 * Book listing routes: CRUD, detect, favorites, cart, my-books.
 * @route GET    /api/books
 * @route GET    /api/books/recommendations
 * @route GET    /api/books/:id/similar
 * @route GET    /api/books/:id
 * @route POST   /api/books
 * @route POST   /api/books/detect
 * @route PUT    /api/books/:id
 * @route POST   /api/favorites/:bookId
 * @route DELETE /api/favorites/:bookId
 * @route GET    /api/favorites
 * @route GET    /api/cart
 * @route POST   /api/cart
 * @route DELETE /api/cart/:bookId
 * @route DELETE /api/cart
 * @route PUT    /api/cart/:bookId
 * @route GET    /api/my-books
 */
import type { Express } from "express";
import { v4 as uuidv4 } from "uuid";
import { db } from "../database";
import { authMiddleware, optionalAuth, cacheMiddleware } from "./middleware";
import { deleteCachePattern } from "../redis";
import { encryptField, decryptField } from "../utils/encryption";
import {
  parseBody,
  toNumber,
  boolFromUnknown,
  hasValidCoordinates,
  getDistance,
  getSellerLevel,
  parseBookCategories,
  guessBookTitleFromFilename,
  detectImageFormat,
  detectPdfFormat,
  compressAndSaveImage,
  compressPdfBuffer,
  saveUploadBuffer,
  detectIfBookImage,
  createSoftcopyCoverImage,
  notifyNearbyUsersAboutNewBook,
  sendFirebasePush,
  bookUpload,
  imageUpload,
  validateFilesBuffer,
  ALLOWED_IMAGE_MIME_TYPES,
  ALLOWED_BOOK_MIME_TYPES,
  getCommissionRate,
} from "./helpers";
import { createBookSchema } from "./schemas";
import { sanitizeInput } from "../utils/sanitize";
import t from "../i18n";
import logger from "../utils/logger";

/**
 * Broadcast helper type — injected from the websocket module at registration time.
 * This avoids circular dependencies.
 */
type BroadcastFn = (data: any) => void;

export function registerBookRoutes(app: Express, broadcastToAll: BroadcastFn) {
  /** @route GET /api/books — Search and list books with filtering, sorting, pagination */
  app.get("/api/books", optionalAuth, cacheMiddleware(900), async (req, res) => {
    const qp = req.query;
    const category = qp.category as string | undefined;
    const condition = qp.condition as string | undefined;
    const search = qp.search as string | undefined;
    const sort = qp.sort as string | undefined;
    const minPrice = qp.minPrice;
    const maxPrice = qp.maxPrice;
    const negotiable = qp.negotiable as string | undefined;
    const near = qp.near as string | undefined;
    const radius = qp.radius;
    const lat = qp.lat;
    const lng = qp.lng;
    const softcopy = qp.softcopy as string | undefined;
    const is_softcopy = qp.is_softcopy as string | undefined;
    const pageNumber = Math.max(1, toNumber(qp.page, 1));
    const limitNumber = Math.max(1, Math.min(100, toNumber(qp.limit, 20)));
    let userLat: number | undefined;
    let userLng: number | undefined;
    if (lat !== void 0 && lng !== void 0) {
      userLat = toNumber(lat);
      userLng = toNumber(lng);
    } else if (req.userId) {
      const userCoords = await db.prepare("SELECT latitude, longitude FROM users WHERE id = ?").get(req.userId);
      if (userCoords) {
        userLat = toNumber(userCoords.latitude);
        userLng = toNumber(userCoords.longitude);
      }
    }
    const hasUserCoords = hasValidCoordinates(userLat as number, userLng as number);
    const whereClauses = ["b.status = 'active'"];
    const whereParams: unknown[] = [];
    if (category && category !== "All") {
      whereClauses.push("(b.category = ? OR strpos(',' || b.categories || ',', ',' || ? || ',') > 0)");
      whereParams.push(category, category);
    }
    if (condition) {
      whereClauses.push("b.condition = ?");
      whereParams.push(condition);
    }
    if (search) {
      // Use the GIN full-text search index created on title, author, publisher
      const searchWords = search.trim().split(/\s+/).filter(Boolean);
      if (searchWords.length > 0) {
        const tsQuery = searchWords.map(word => `${word}:*`).join(" & ");
        whereClauses.push(`
          to_tsvector('simple', coalesce(b.title, '') || ' ' || coalesce(b.author, '') || ' ' || coalesce(b.publisher, '')) @@ to_tsquery('simple', ?)
        `);
        whereParams.push(tsQuery);
      }
    }
    if (minPrice) {
      whereClauses.push("b.price >= ?");
      whereParams.push(toNumber(minPrice));
    }
    if (maxPrice) {
      whereClauses.push("b.price <= ?");
      whereParams.push(toNumber(maxPrice));
    }
    if (negotiable === "true") {
      whereClauses.push("b.negotiable = 1");
    }
    if (softcopy === "true" || is_softcopy === "true") {
      whereClauses.push("(b.is_softcopy = 1 OR b.category = 'Softcopy' OR strpos(',' || b.categories || ',', ',Softcopy,') > 0)");
    }
    const DISTANCE_SQL = "(6371 * acos(least(1, greatest(-1, cos(radians(?)) * cos(radians(b.latitude)) * cos(radians(b.longitude) - radians(?)) + sin(radians(?)) * sin(radians(b.latitude))))))";
    if (near === "true" && radius && hasUserCoords) {
      const nearRadiusKm = Math.max(0.1, Math.min(100, toNumber(radius, 5)));
      whereClauses.push(`b.latitude IS NOT NULL AND b.longitude IS NOT NULL AND ${DISTANCE_SQL} <= ?`);
      whereParams.push(userLat as number, userLng as number, userLat as number, nearRadiusKm);
    }
    const favoriteUserId = req.userId || null;
    let query = `
      SELECT
        b.id, b.seller_id, b.title, b.author, b.publisher, b.description,
        b.price, b.original_price, b.condition, b.category, b.categories,
        b.is_softcopy, b.pdf_url, b.negotiable, b.image_url,
        b.latitude, b.longitude, b.location_name, b.status,
        b.created_at, b.updated_at, b.pickup_location,
        u.user_id as seller_user_id, u.name as seller_name,
        u.avatar_url as seller_avatar, u.location_name as seller_location,
        CASE
          WHEN CAST(? AS TEXT) IS NULL THEN 0
          WHEN EXISTS (SELECT 1 FROM favorites f WHERE f.user_id = CAST(? AS TEXT) AND f.book_id = b.id) THEN 1
          ELSE 0
        END as is_favorited
      FROM books b
      JOIN users u ON b.seller_id = u.id
      WHERE ${whereClauses.join(" AND ")}
    `;
    const queryParams = [favoriteUserId, favoriteUserId, ...whereParams];
    if ((sort === "near" || near === "true") && hasUserCoords) {
      query += ` ORDER BY ${DISTANCE_SQL} ASC, b.created_at DESC`;
      queryParams.push(userLat as number, userLng as number, userLat as number);
    } else if (sort === "price_low") {
      query += " ORDER BY b.price ASC";
    } else if (sort === "price_high") {
      query += " ORDER BY b.price DESC";
    } else if (sort === "popular") {
      query += " ORDER BY b.views DESC, b.favorites_count DESC";
    } else {
      query += " ORDER BY b.created_at DESC";
    }
    const offset = (pageNumber - 1) * limitNumber;
    query += " LIMIT ? OFFSET ?";
    queryParams.push(limitNumber, offset);
    const booksRaw = (await db.prepare(query).all(...queryParams)) as any[];
    const books = booksRaw.map((row: any) => {
      const distance = hasUserCoords && hasValidCoordinates(row.latitude, row.longitude) ? getDistance(userLat as number, userLng as number, row.latitude, row.longitude) : null;
      const rawFavorited = row.is_favorited;
      const isFavorited = rawFavorited === true || rawFavorited === 1 || String(rawFavorited).toLowerCase() === "1" || String(rawFavorited).toLowerCase() === "true" || String(rawFavorited).toLowerCase() === "t";
      return { 
        ...row, 
        distance, 
        is_favorited: isFavorited,
        location_name: row.location_name ? decryptField(row.location_name) : null,
        pickup_location: row.pickup_location ? decryptField(row.pickup_location) : null,
        seller_location: row.seller_location ? decryptField(row.seller_location) : null,
      };
    });
    const totalQuery = `SELECT COUNT(*) as count FROM books b WHERE ${whereClauses.join(" AND ")}`;
    const total = await db.prepare(totalQuery).get(...whereParams);
    res.json({ books, total: Number(total?.count || 0), page: pageNumber, limit: limitNumber });
  });

  /** @route GET /api/books/:id — Get book detail with seller info and reviews */
  app.get("/api/books/:id", optionalAuth, cacheMiddleware(3600), async (req, res, next) => {
    // Reserved single-segment paths (registered below) must not be swallowed by :id.
    if (req.params.id === "recommendations") return next();
    const book = await db.prepare(`
      SELECT b.*, u.name as seller_name, u.avatar_url as seller_avatar, u.rating as seller_rating,
        u.review_count as seller_review_count, u.is_verified as seller_verified, u.total_sold as seller_total_sold,
        u.seller_level, u.user_id as seller_user_id, u.bio as seller_bio, u.location_name as seller_location,
        u.instagram_url as seller_instagram
      FROM books b JOIN users u ON b.seller_id = u.id WHERE b.id = ?
    `).get(req.params.id);
    if (!book) return res.status(404).json({ error: t("books.not_found") });
    await db.prepare("UPDATE books SET views = views + 1 WHERE id = ?").run(req.params.id);
    const sellerLevel = getSellerLevel(toNumber(book.seller_total_sold, 0));
    const reviews = (await db.prepare(`
      SELECT r.*, u.name as reviewer_name, u.avatar_url as reviewer_avatar
      FROM reviews r JOIN users u ON r.reviewer_id = u.id
      WHERE r.book_id = ? ORDER BY r.created_at DESC LIMIT 10
    `).all(req.params.id)) as any[];
    const isFavorited = (req as any).userId ? !!(await db.prepare("SELECT 1 FROM favorites WHERE user_id = ? AND book_id = ?").get((req as any).userId, req.params.id)) : false;
    const decryptedBook = {
      ...book,
      location_name: book.location_name ? decryptField(book.location_name) : null,
      pickup_location: book.pickup_location ? decryptField(book.pickup_location) : null,
      seller_location: book.seller_location ? decryptField(book.seller_location) : null,
    };
    res.json({ ...decryptedBook, reviews, is_favorited: isFavorited, seller_level_info: sellerLevel });
  });

  /** @route POST /api/books — Create a new book listing with images and PDF */
  app.post(
    "/api/books",
    authMiddleware,
    bookUpload.fields([
      { name: "image", maxCount: 1 },
      { name: "pdf", maxCount: 1 },
    ]),
      validateFilesBuffer(ALLOWED_BOOK_MIME_TYPES),
      async (req, res) => {
      const input = parseBody(createBookSchema, req.body, res);
      if (!input) return;
      try {
        const files = (req.files as any) || {};
        const imageFile = files.image?.[0] as Express.Multer.File | undefined;
        const pdfFile = files.pdf?.[0] as Express.Multer.File | undefined;
        const categories = parseBookCategories(input.categories || "", input.category || "");
        let isSoftcopy = boolFromUnknown(input.is_softcopy) || categories.includes("Softcopy") || Boolean(pdfFile);
        const priceValue = toNumber(input.price, 0);
        if (!isSoftcopy && priceValue <= 1) {
          const hasSoftcopyHint = /softcopy|soft copy|pdf|digital|ebook/i.test(String(input.category || "")) || /softcopy|soft copy|pdf|digital|ebook/i.test(String(input.categories || ""));
          if (hasSoftcopyHint) isSoftcopy = true;
        }
        if (isSoftcopy && !categories.includes("Softcopy")) categories.push("Softcopy");
        if (!isSoftcopy && priceValue <= 0) return res.status(400).json({ error: t("books.price_required") });
        if (isSoftcopy) {
          const softcopyPriceRaw = toNumber(input.price, 1);
          const softcopyPrice = softcopyPriceRaw <= 1 ? 1 : softcopyPriceRaw;
          const validSoftcopyPrice = softcopyPrice === 1 || (softcopyPrice >= 9 && softcopyPrice <= 29);
          if (!validSoftcopyPrice) return res.status(400).json({ error: t("books.softcopy_price_invalid") });
          input.price = softcopyPrice;
        }
        const primaryCategory = categories.find((item) => item !== "Softcopy") || (isSoftcopy ? "Softcopy" : categories[0] || "Fiction");
        let imageUrl = "";
        let pdfUrl = "";
        let mlResult: any = {};
        const filenameSuggestion = imageFile ? guessBookTitleFromFilename(imageFile.originalname) : "";
        if (imageFile) {
          if (!detectImageFormat(imageFile.buffer)) return res.status(400).json({ error: t("books.image_invalid") });
          const detection = await detectIfBookImage(imageFile.buffer);
          if (!detection.isBook) {
            return res.status(400).json({
              error: t("books.image_rejected"),
              confidence: detection.confidence,
              reasons: detection.reasons,
              isBook: false,
            });
          }
          const filename = `book-${uuidv4()}-${Date.now()}.jpg`;
          const result = await compressAndSaveImage(imageFile.buffer, "books", filename);
          imageUrl = result.path;
          mlResult = {
            detected_title: filenameSuggestion,
            detected_publisher: "",
            confidence: detection.confidence,
            reasons: detection.reasons,
            originalSize: result.originalSize,
            compressedSize: result.compressedSize,
            format: result.format,
          };
        }
        if (pdfFile) {
          if (!pdfFile.mimetype.toLowerCase().includes("pdf") || !detectPdfFormat(pdfFile.buffer)) {
            return res.status(400).json({ error: t("books.pdf_invalid") });
          }
          const compressedPdf = await compressPdfBuffer(pdfFile.buffer);
          const pdfFilename = `book-${uuidv4()}-${Date.now()}.pdf`;
          pdfUrl = await saveUploadBuffer({ subdir: "books", filename: pdfFilename, buffer: compressedPdf.buffer, contentType: "application/pdf" });
        }
        const user = (await db.prepare("SELECT name, phone, latitude, longitude, location_name FROM users WHERE id = ?").get(req.userId)) as { name: string; phone: string; latitude: number; longitude: number; location_name: string } | undefined;
        if (!user) return res.status(404).json({ error: t("books.seller_not_found") });
        if (!String(user.phone || "").trim()) return res.status(400).json({ error: t("books.phone_required") });
        const authorRaw = String(input.author || "").trim();
        const effectiveAuthor = authorRaw && !/^unknown(\s+author)?$/i.test(authorRaw) ? authorRaw : "";
        const sellerHasCoords = hasValidCoordinates(user.latitude, user.longitude);
        const sellerLatitude = sellerHasCoords ? toNumber(user.latitude) : null;
        const sellerLongitude = sellerHasCoords ? toNumber(user.longitude) : null;
        const encryptedLocationName = user.location_name ? encryptField(user.location_name) : null;
        const encryptedPickupLocation = input.pickup_location ? encryptField(input.pickup_location) : null;
        if (isSoftcopy && !imageUrl) {
          imageUrl = await createSoftcopyCoverImage({ title: input.title, author: effectiveAuthor || "Unknown", sellerName: String(user.name || "Seller"), categories });
        }
        const id = uuidv4();
        const bookStatus = pdfFile ? "pending_review" : "active";
        const insertBook = db.transaction(async () => {
          await db.prepare(`
            INSERT INTO books (
              id, seller_id, title, author, publisher, description, price, original_price, condition,
              category, categories, is_softcopy, pdf_url, language, pages, negotiable, image_url,
              ml_detected_title, ml_detected_publisher, ml_confidence, latitude, longitude, location_name, image_compressed, pickup_location,
              status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())
          `).run(
            id, req.userId, input.title, effectiveAuthor, input.publisher || "", input.description || "",
            input.price, input.original_price || 0, input.condition || "Good",
            primaryCategory, categories.join(","), isSoftcopy ? 1 : 0, pdfUrl,
            input.language || "English", input.pages || 0, boolFromUnknown(input.negotiable) ? 1 : 0,
            imageUrl, String(mlResult.detected_title || ""), String(mlResult.detected_publisher || ""),
            toNumber(mlResult.confidence, 0), sellerLatitude, sellerLongitude,
            encryptedLocationName, imageUrl ? 1 : 0, encryptedPickupLocation, bookStatus,
          );
          if (pdfFile) {
            const reviewId = uuidv4();
            await db.prepare(`
              INSERT INTO pdf_reviews (id, book_id, uploader_id, status, review_deadline, created_at, updated_at)
              VALUES (?, ?, ?, 'pending', NOW() + INTERVAL '3 days', NOW(), NOW())
            `).run(reviewId, id, req.userId);
          }
        });
        await insertBook();
        if (sellerHasCoords) {
          void notifyNearbyUsersAboutNewBook({
            bookId: id, sellerId: req.userId, sellerName: String(user.name || "A seller"),
            bookTitle: input.title, latitude: toNumber(user.latitude), longitude: toNumber(user.longitude),
            locationName: String(user.location_name || "your area"),
          });
        }
        broadcastToAll({
          type: "new_book",
          book: {
            id, seller_id: req.userId, title: input.title, author: effectiveAuthor,
            publisher: input.publisher || "", description: input.description || "",
            price: input.price, original_price: input.original_price || 0,
            condition: input.condition || "Good", category: primaryCategory,
            categories: categories.join(","), is_softcopy: isSoftcopy ? 1 : 0,
            pdf_url: pdfUrl, image_url: imageUrl, latitude: sellerLatitude,
            longitude: sellerLongitude, location_name: user.location_name,
            pickup_location: input.pickup_location || "",
            status: bookStatus, created_at: new Date().toISOString(),
          },
        });
        void deleteCachePattern("cache:/api/books*");
        const reviewStatus = pdfFile ? "pending_review" : undefined;
        res.json({ id, image_url: imageUrl, pdf_url: pdfUrl, categories, is_softcopy: isSoftcopy, ml_result: mlResult, review_status: reviewStatus, message: pdfFile ? t("pdf_review.pending" as any) : t("books.created") });
      } catch (e) {
        const message = (e as Error)?.message || "Unable to create book";
        const status = e instanceof Error && ("code" in e || e.message === t("books.image_invalid") || e.message === t("books.image_rejected") || e.message === t("books.pdf_invalid") || e.message === t("books.price_required") || e.message === t("books.softcopy_price_invalid") || e.message === t("books.phone_required")) ? 400 : 500;
        const correlationId = (req as any).correlationId || uuidv4();
        if (status >= 500) {
          logger.error("Create book failed", { error: message, correlationId, stack: (e as Error).stack });
          return res.status(status).json({ error: "Internal Server Error", correlationId });
        }
        res.status(status).json({ error: message });
      }
    },
  );

  /** @route POST /api/books/detect — Detect whether an uploaded image is a book cover */
  app.post("/api/books/detect", authMiddleware, imageUpload.single("image"), validateFilesBuffer(ALLOWED_IMAGE_MIME_TYPES), async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: t("books.no_image") });
      if (!detectImageFormat(req.file.buffer)) return res.status(400).json({ error: t("books.image_invalid") });
      const detection = await detectIfBookImage(req.file.buffer);
      const suggestedTitle = guessBookTitleFromFilename(req.file.originalname);
      if (!detection.isBook) {
        return res.json({
          isBook: false, confidence: detection.confidence, reasons: detection.reasons,
          message: t("books.not_book_image"), suggestedTitle,
        });
      }
      const filename = `temp-${uuidv4()}-${Date.now()}.jpg`;
      const result = await compressAndSaveImage(req.file.buffer, "books", filename);
      res.json({ isBook: true, confidence: detection.confidence, reasons: detection.reasons, imageUrl: result.path, originalSize: result.originalSize, compressedSize: result.compressedSize, format: result.format, suggestedTitle });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to process image";
      const status = error instanceof Error && ("code" in error || message.includes("invalid") || message.includes("rejected") || message.includes("no_image")) ? 400 : 500;
      const correlationId = (req as any).correlationId || uuidv4();
      if (status >= 500) {
        logger.error("Book detect failed", { error: message, correlationId, stack: (error as Error).stack });
        return res.status(status).json({ error: "Internal Server Error", correlationId });
      }
      return res.status(status).json({ error: message });
    }
  });

  /** @route PUT /api/books/:id — Update a book listing */
  app.put(
    "/api/books/:id",
    authMiddleware,
    bookUpload.fields([
      { name: "image", maxCount: 1 },
      { name: "pdf", maxCount: 1 },
    ]),
      validateFilesBuffer(ALLOWED_BOOK_MIME_TYPES),
      async (req, res) => {
      try {
        const book = (await db.prepare("SELECT seller_id, is_softcopy, price, image_url, pdf_url FROM books WHERE id = ?").get(req.params.id)) as { seller_id: string; is_softcopy: number; price: number; image_url: string; pdf_url: string } | undefined;
        if (!book) return res.status(404).json({ error: t("books.not_found") });
        if (book.seller_id !== req.userId) return res.status(403).json({ error: t("books.not_yours") });
        const files = (req.files || {}) as any;
        const imageFile: Express.Multer.File | undefined = files.image?.[0];
        const pdfFile: Express.Multer.File | undefined = files.pdf?.[0];
        // Sanitize text inputs to prevent stored XSS — escape HTML before storage
        const sanitizedBody = sanitizeInput(req.body) as any;
        const title = sanitizedBody?.title !== undefined ? String(sanitizedBody.title).slice(0, 255) : null;
        const author = sanitizedBody?.author !== undefined ? String(sanitizedBody.author).slice(0, 255) : null;
        const description = sanitizedBody?.description !== undefined ? String(sanitizedBody.description).slice(0, 2000) : null;
        const condition = sanitizedBody?.condition !== undefined ? String(sanitizedBody.condition).slice(0, 40) : null;
        const statusVal = sanitizedBody?.status === "active" || sanitizedBody?.status === "sold" ? String(sanitizedBody.status) : null;
        const rawPrice = req.body?.price;
        const hasPriceUpdate = rawPrice !== undefined && String(rawPrice).trim() !== "";
        const parsedPrice = hasPriceUpdate ? Number(rawPrice) : null;
        if (hasPriceUpdate && !Number.isFinite(parsedPrice as number)) return res.status(400).json({ error: "Invalid price value" });
        let imageUrl: string | null = null;
        let pdfUrl: string | null = null;
        if (imageFile) {
          if (!detectImageFormat(imageFile.buffer)) return res.status(400).json({ error: t("books.image_invalid") });
          const detection = await detectIfBookImage(imageFile.buffer);
          if (!detection.isBook) {
            return res.status(400).json({ error: t("books.image_rejected"), confidence: detection.confidence, reasons: detection.reasons, isBook: false });
          }
          const filename = `book-${uuidv4()}-${Date.now()}.jpg`;
          const result = await compressAndSaveImage(imageFile.buffer, "books", filename);
          imageUrl = result.path;
        }
        if (pdfFile) {
          if (!pdfFile.mimetype.toLowerCase().includes("pdf") || !detectPdfFormat(pdfFile.buffer)) return res.status(400).json({ error: t("books.pdf_invalid") });
          const compressedPdf = await compressPdfBuffer(pdfFile.buffer);
          const pdfFilename = `book-${uuidv4()}-${Date.now()}.pdf`;
          pdfUrl = await saveUploadBuffer({ subdir: "books", filename: pdfFilename, buffer: compressedPdf.buffer, contentType: "application/pdf" });
        }
        const nextIsSoftcopy = toNumber(book.is_softcopy) === 1 || Boolean(pdfFile);
        if (hasPriceUpdate) {
          const nextPrice = Number(parsedPrice);
          if (!nextIsSoftcopy && nextPrice <= 0) return res.status(400).json({ error: t("books.price_required") });
          if (nextIsSoftcopy) {
            const validSoftcopyPrice = nextPrice === 1 || (nextPrice >= 9 && nextPrice <= 29);
            if (!validSoftcopyPrice) return res.status(400).json({ error: t("books.softcopy_price_invalid") });
          }
        }
        await db.prepare(`
          UPDATE books SET title = COALESCE(?, title), author = COALESCE(?, author), price = COALESCE(?, price),
            description = COALESCE(?, description), condition = COALESCE(?, condition), status = COALESCE(?, status),
            image_url = COALESCE(?, image_url), pdf_url = COALESCE(?, pdf_url), is_softcopy = COALESCE(?, is_softcopy), updated_at = NOW()
          WHERE id = ?
        `).run(title, author, hasPriceUpdate ? Number(parsedPrice) : null, description, condition, statusVal, imageUrl, pdfUrl, pdfFile ? 1 : null, req.params.id);
        void deleteCachePattern("cache:/api/books*");
        res.json({ message: t("books.updated"), image_url: imageUrl || book.image_url, pdf_url: pdfUrl || book.pdf_url });
      } catch (e) {
        const message = (e as Error)?.message || "Unable to update book";
        const statusCode = e instanceof Error && ("code" in e || e.message.includes("invalid") || e.message.includes("rejected") || e.message === t("books.price_required")) ? 400 : 500;
        const correlationId = (req as any).correlationId || uuidv4();
        if (statusCode >= 500) {
          logger.error("Update book failed", { error: message, correlationId, stack: (e as Error).stack });
          return res.status(statusCode).json({ error: "Internal Server Error", correlationId });
        }
        res.status(statusCode).json({ error: message });
      }
    },
  );

  /** @route POST /api/favorites/:bookId — Add a book to favorites */
  app.post("/api/favorites/:bookId", authMiddleware, async (req, res) => {
    try {
      const insertResult = await db.prepare("INSERT INTO favorites (id, user_id, book_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING").run(uuidv4(), req.userId, req.params.bookId);
      if (insertResult.changes > 0) {
        await db.prepare("UPDATE books SET favorites_count = favorites_count + 1 WHERE id = ?").run(req.params.bookId);
        void deleteCachePattern("cache:/api/books*");
      }
      res.json({ message: t("favorites.added") });
    } catch (e) {
      const correlationId = (req as any).correlationId || uuidv4();
      logger.error("Add favorite failed", { error: (e as Error).message, correlationId, stack: (e as Error).stack });
      res.status(500).json({ error: "Internal Server Error", correlationId });
    }
  });

  /** @route DELETE /api/favorites/:bookId — Remove a book from favorites */
  app.delete("/api/favorites/:bookId", authMiddleware, async (req, res) => {
    const result = await db.prepare("DELETE FROM favorites WHERE user_id = ? AND book_id = ?").run(req.userId, req.params.bookId);
    if (result.changes) {
      await db.prepare("UPDATE books SET favorites_count = GREATEST(0, favorites_count - 1) WHERE id = ?").run(req.params.bookId);
      void deleteCachePattern("cache:/api/books*");
    }
    res.json({ message: t("favorites.removed") });
  });

  /** @route GET /api/favorites — List all favorites for current user */
  app.get("/api/favorites", authMiddleware, async (req, res) => {
    const favorites = await db.prepare(`
      SELECT b.*, u.name as seller_name, u.avatar_url as seller_avatar, f.created_at as favorited_at
      FROM favorites f JOIN books b ON f.book_id = b.id JOIN users u ON b.seller_id = u.id
      WHERE f.user_id = ? ORDER BY f.created_at DESC
    `).all(req.userId);
    res.json({ favorites });
  });

  /** @route GET /api/cart — Get current user's shopping cart with totals */
  app.get("/api/cart", authMiddleware, async (req, res) => {
    const items = (await db.prepare(`
      SELECT c.*, b.title, b.author, b.price, b.original_price, b.condition, b.image_url, b.is_softcopy, b.seller_id,
        u.name as seller_name FROM cart c JOIN books b ON c.book_id = b.id JOIN users u ON b.seller_id = u.id
      WHERE c.user_id = ?
    `).all(req.userId)) as any[];
    const subtotal = items.reduce((sum, item) => {
      const unitPrice = toNumber(item.is_softcopy) === 1 && toNumber(item.price) <= 1 ? 0 : toNumber(item.price);
      return sum + unitPrice * toNumber(item.quantity, 1);
    }, 0);
    const commission = Math.round(subtotal * getCommissionRate());
    res.json({ items, subtotal, commission, total: subtotal + commission });
  });

  /** @route POST /api/cart — Add a book to the cart */
  app.post("/api/cart", authMiddleware, async (req, res) => {
    const { bookId } = req.body;
    const book = (await db.prepare("SELECT * FROM books WHERE id = ? AND status = 'active'").get(bookId)) as any;
    if (!book) return res.status(400).json({ error: t("cart.book_unavailable") });
    if (book.seller_id === req.userId) return res.status(400).json({ error: t("cart.own_book") });
    const existing = (await db.prepare("SELECT id FROM cart WHERE user_id = ? AND book_id = ?").get(req.userId, bookId)) as any;
    if (existing) return res.status(400).json({ error: t("cart.already_in") });
    await db.prepare("INSERT INTO cart (id, user_id, book_id) VALUES (?, ?, ?)").run(uuidv4(), req.userId, bookId);
    res.json({ message: t("cart.added") });
  });

  /** @route DELETE /api/cart/:bookId — Remove a book from the cart */
  app.delete("/api/cart/:bookId", authMiddleware, async (req, res) => {
    await db.prepare("DELETE FROM cart WHERE user_id = ? AND book_id = ?").run(req.userId, req.params.bookId);
    res.json({ message: t("cart.removed") });
  });

  /** @route DELETE /api/cart — Clear the entire cart */
  app.delete("/api/cart", authMiddleware, async (req, res) => {
    await db.prepare("DELETE FROM cart WHERE user_id = ?").run(req.userId);
    res.json({ message: t("cart.cleared") });
  });

  /** @route PUT /api/cart/:bookId — Update cart item quantity */
  app.put("/api/cart/:bookId", authMiddleware, async (req, res) => {
    const { quantity } = req.body;
    const cappedQty = Math.min(10, Math.max(1, Math.floor(Number(quantity) || 1)));
    await db.prepare("UPDATE cart SET quantity = ? WHERE user_id = ? AND book_id = ?").run(cappedQty, req.userId, req.params.bookId);
    res.json({ message: t("cart.quantity_updated") });
  });

  /** @route GET /api/my-books — List current user's own book listings */
  app.get("/api/my-books", authMiddleware, async (req, res) => {
    const { status } = req.query;
    let query = "SELECT * FROM books WHERE seller_id = ?";
    const params = [req.userId];
    if (status && status !== "all") {
      query += " AND status = ?";
      params.push(String(status));
    }
    query += " ORDER BY created_at DESC";
    const booksRaw = await db.prepare(query).all(...params);
    const books = booksRaw.map((book: any) => ({
      ...book,
      location_name: book.location_name ? decryptField(book.location_name) : null,
      pickup_location: book.pickup_location ? decryptField(book.pickup_location) : null,
    }));
    res.json({ books });
  });

  /** @route GET /api/pdf-reviews/my — Seller checks their PDF review statuses */
  app.get("/api/pdf-reviews/my", authMiddleware, async (req, res) => {
    try {
      const reviews = (await db.prepare(`
        SELECT pr.id, pr.book_id, pr.status, pr.review_deadline, pr.rejection_reason, pr.notes,
               pr.created_at, pr.updated_at, b.title as book_title, b.image_url as book_image
        FROM pdf_reviews pr
        JOIN books b ON pr.book_id = b.id
        WHERE pr.uploader_id = ?
        ORDER BY pr.created_at DESC
      `).all(req.userId)) as any[];
      res.json({ reviews });
    } catch (e: any) {
      const correlationId = (req as any).correlationId || uuidv4();
      logger.error("PDF reviews fetch failed", { error: e.message, correlationId, stack: e.stack });
      res.status(500).json({ error: "Internal Server Error", correlationId });
    }
  });

  /** @route GET /api/books/recommendations — Get personalized or trending book recommendations */
  app.get("/api/books/recommendations", optionalAuth, async (req, res) => {
    try {
      const limit = Math.min(20, Math.max(1, toNumber(req.query.limit, 12)));
      let books: any[] = [];
      const excludeIds = new Set<string>();
      let userCategories: string[] = [];

      // Add timeout mechanism to prevent long-running queries
      const timeoutPromise = new Promise((_, reject) => {
        setTimeout(() => reject(new Error('Recommendations query timeout')), 7000); // 7 second timeout
      });

      // Run the main logic with Promise.race to handle timeout
      const recommendationsPromise = (async () => {
        if (req.userId) {
          // Collect categories from user's favorites and cart history
          // Optimized query to limit results and add timeout protection
          const historyRows = await db.prepare(`
            SELECT b.categories, b.category, b.id
            FROM books b
            WHERE b.id IN (
              (SELECT book_id FROM favorites WHERE user_id = ? LIMIT 20)
              UNION
              (SELECT book_id FROM cart WHERE user_id = ? LIMIT 20)
            )
            LIMIT 20
          `).all(req.userId, req.userId);

          for (const row of historyRows as any[]) {
            excludeIds.add(row.id);
            const cats = row.categories ? row.categories.split(",") : [row.category || "Fiction"];
            userCategories.push(...cats);
          }
        }

        // Count frequency of categories
        const categoryCounts = userCategories.reduce((acc, cat) => {
          acc[cat] = (acc[cat] || 0) + 1;
          return acc;
        }, {} as Record<string, number>);

        // Sort categories by frequency
        const topCategories = Object.entries(categoryCounts)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map((c) => c[0].trim())
          .filter(Boolean);

        let query = `
          SELECT b.*, u.name as seller_name, u.avatar_url as seller_avatar 
          FROM books b 
          JOIN users u ON b.seller_id = u.id 
          WHERE b.status = 'active'
        `;
        const queryParams: unknown[] = [];

        if (req.userId) {
          query += ` AND b.seller_id != ?`;
          queryParams.push(req.userId);
        }

        if (excludeIds.size > 0) {
          query += ` AND b.id NOT IN (${Array.from(excludeIds).map(() => '?').join(',')})`;
          queryParams.push(...Array.from(excludeIds));
        }

        const getTopBooks = async (limitNum: number) => {
          const popQuery = query + ` ORDER BY (b.views + b.favorites_count * 5) DESC, b.created_at DESC LIMIT ?`;
          return await db.prepare(popQuery).all(...queryParams, limitNum);
        };

        if (topCategories.length > 0) {
          const catConditions = topCategories.map(() => `(b.category = ? OR b.categories LIKE ?)`).join(' OR ');
          const catParams = topCategories.flatMap(cat => [cat, `%${cat}%`]);
          
          const recQuery = query + ` AND (${catConditions}) ORDER BY (b.views + b.favorites_count * 2) DESC, b.created_at DESC LIMIT ?`;
          // Limit the recommendation query to prevent slow execution
          const recBooks = await db.prepare(recQuery).all(...queryParams, ...catParams, Math.min(limit, 10));
          
          books = recBooks;
          // Fill the rest with popular books if recommendations are not enough
          if (books.length < limit) {
            const popBooks = await getTopBooks(limit - books.length);
            books = [...books, ...popBooks];
            // Remove duplicates if any
            const uniqueBooks = [];
            const seen = new Set();
            for (const rawBook of books) {
               if (!seen.has(rawBook.id)) {
                   seen.add(rawBook.id);
                   uniqueBooks.push(rawBook);
               }
            }
            books = uniqueBooks;
          }
        } else {
          // Guest or user with no history -> top popular books
          books = await getTopBooks(limit) as any[];
        }
        
        const booksWithFavorited = books.map((row: any) => ({ ...row, is_favorited: false }));
        return booksWithFavorited;
      })();

      // Race the recommendations promise against the timeout
      const booksWithFavorited = await Promise.race([recommendationsPromise, timeoutPromise]) as any[];
      
      res.json({ books: booksWithFavorited });
    } catch (e: any) {
      const correlationId = (req as any).correlationId || uuidv4();
      if (e.message === 'Recommendations query timeout') {
        logger.warn("Recommendations query timed out", { userId: req.userId, correlationId });
        // Return empty array or fallback recommendations when timeout occurs
        res.json({ books: [] });
      } else {
        logger.error("Recommendations fetch failed", { error: e.message, correlationId, stack: e.stack });
        res.status(500).json({ error: "Internal Server Error", correlationId });
      }
    }
  });

  /** @route GET /api/books/:id/similar — Get books similar to a specific book */
  app.get("/api/books/:id/similar", optionalAuth, async (req, res) => {
    try {
      const limit = Math.min(15, Math.max(1, toNumber(req.query.limit, 10)));
      const bookId = req.params.id;
      
      const referenceBook = await db.prepare("SELECT category, categories, author FROM books WHERE id = ?").get(bookId) as any;
      if (!referenceBook) {
        return res.status(404).json({ error: t("books.not_found") });
      }

      const primaryCat = referenceBook.category || "Fiction";
      const author = referenceBook.author?.trim();

      let query = `
        SELECT b.*, u.name as seller_name, u.avatar_url as seller_avatar 
        FROM books b 
        JOIN users u ON b.seller_id = u.id 
        WHERE b.status = 'active' AND b.id != ?
      `;
      const params: unknown[] = [bookId];

      if (req.userId) {
        query += " AND b.seller_id != ?";
        params.push(req.userId);
      }

      // Recommend by same author, otherwise by primary category
      if (author && author.toLowerCase() !== "unknown" && author.toLowerCase() !== "unknown author") {
        query += ` AND (b.author LIKE ? OR b.category = ?)`;
        params.push(`%${author}%`, primaryCat);
      } else {
        query += ` AND b.category = ?`;
        params.push(primaryCat);
      }

      query += ` ORDER BY b.views DESC LIMIT ?`;
      params.push(limit);

      const similarBooks = await db.prepare(query).all(...params);
      const booksWithFavorited = similarBooks.map((row: any) => ({ ...row, is_favorited: false }));
      
      res.json({ books: booksWithFavorited });
    } catch (e: any) {
      const correlationId = (req as any).correlationId || uuidv4();
      logger.error("Similar books fetch failed", { error: e.message, correlationId, stack: e.stack });
      res.status(500).json({ error: "Internal Server Error", correlationId });
    }
  });
}
