# MeroKitab — AI Agent Architecture & Automation

## 1. AI Integration Landscape

MeroKitab integrates artificial intelligence across three distinct tiers to enhance marketplace safety, automate book cataloging, and provide instantaneous customer support:

```
+---------------------------------------------------------------------------------+
|                               MeroKitab AI Agents                               |
+------------------------------------+--------------------------------------------+
|                                    |                                            |
|  1. Client-Side Assistant          |  2. Serverless Edge Vision Agent           |
|     - Rule & Offline FAQ Engine    |     - Automated OCR Book Cataloging        |
|     - Price Recommendation Model   |     - Cover Authenticity & Defect Check    |
|                                    |                                            |
+------------------------------------+--------------------------------------------+
|                                    |                                            |
|  3. Marketplace Safety & Trust     |  4. Semantic Search & Recommendations      |
|     - Toxic Chat Sentiment Scanner |     - Vector Embeddings (pgvector)         |
|     - Anti-Scam Link Filter        |     - Course Syllabus Matching             |
+------------------------------------+--------------------------------------------+
```

---

## 2. Serverless Edge Vision Agent (Automated Book Ingestion)

When a seller snaps a picture of a book cover, the image is passed to an AI processing Edge Function:
1. **OCR Extraction:** Extracts ISBN, title, author, edition, and publisher text directly from the book cover.
2. **Catalog Auto-Fill:** Queries open bibliographic databases (OpenLibrary, Google Books API) to pre-fill book metadata, saving sellers 90% of typing time.
3. **Authenticity & Quality Scoring (`lib/cover-authenticity.ts`):** Detects whether the photo is a real physical photograph taken by a camera or a stock promotional image downloaded from the web. Physical photos with clear condition visibility receive a "Verified Photo" badge.

---

## 3. Intelligent Chat Assistant (`lib/support-bot.ts`)

- Provides conversational support inside the app for frequent inquiries (e.g., "How does Cash on Delivery work?", "When will my book arrive?", "Can I return a damaged book?").
- Evaluates queries through an offline-first rule matching engine, ensuring instant sub-millisecond responses without requiring continuous LLM API calls.
- Escalates unresolved issues or fraud complaints directly to human support representatives with full chat context.

---

## 4. Semantic Search & Syllabus Matching (Roadmap)

- Integration of PostgreSQL `pgvector` extension inside Supabase.
- Enables students to upload their university syllabus or course outline (e.g., "Tribhuvan University BCE 3rd Semester") to receive an instant recommended bundle of available used textbooks from graduating seniors nearby.
