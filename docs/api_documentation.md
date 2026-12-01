# REST API Documentation

Base URL: `http://localhost:3000/api`

## Health
- `GET /api/health` — Returns service health, uptime, and whether `GEMINI_API_KEY` is configured.

## Dashboard
- `GET /api/dashboard` — Returns aggregated document counts, chunk count, search count, recent uploads, recent questions, and category/mode breakdowns.

## Documents
- `POST /api/documents/upload` — Multipart form upload (`files` field, optional `category`). Validates, deduplicates via SHA-256, extracts text, chunks, and embeds.
- `GET /api/documents` — Lists all uploaded documents.
- `GET /api/documents/:documentId` — Returns full document metadata, extracted text preview, and indexed chunks.
- `DELETE /api/documents/:documentId` — Removes document metadata, cascaded vector chunks, and the stored file on disk.
- `POST /api/documents/:documentId/reprocess` — Re-extracts, re-chunks, and re-embeds using current settings.

## Search
- `POST /api/search/keyword` — Body: `{ query, limit?, threshold? }`. Okapi BM25 retrieval.
- `POST /api/search/semantic` — Body: `{ query, limit?, threshold? }`. Vector cosine similarity retrieval.
- `POST /api/search/hybrid` — Body: `{ query, limit?, threshold? }`. Reciprocal Rank Fusion (RRF).

## RAG Chat & Conversations
- `POST /api/chat/ask` — Body: `{ question, conversationId?, stream?, topK?, regenerate? }`. Supports SSE streaming (`stream: true`) or JSON (`stream: false`).
- `GET /api/conversations` — Lists saved conversations.
- `POST /api/conversations` — Creates a new conversation.
- `GET /api/conversations/:conversationId` — Returns conversation metadata and ordered messages with citations.
- `DELETE /api/conversations/:conversationId` — Deletes conversation and cascaded messages.

## Settings
- `GET /api/settings` — Returns engine settings, AI configuration status, database stats, and health.
- `PUT /api/settings` — Updates `model`, `chunkSize`, `chunkOverlap`, `searchLimit`, and `similarityThreshold`.
- `GET /api/settings/ai-status` — Returns Gemini configuration status.
