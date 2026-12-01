# System Architecture

## Overview

The Enterprise Knowledge Engine runs as a unified full-stack TypeScript application served by Express (`server.ts`) and a React + Vite SPA (`src/`).

1. **Ingestion (`server/documentProcessor.ts`)**
   - Validates extension (`.pdf`, `.docx`, `.txt`, `.md`), MIME type, and size ($\le 25\text{ MB}$).
   - Stores original files inside `UPLOAD_DIR` using `path.resolve` + `path.sep` confinement.
   - Extracts text while preserving PDF page numbers and DOCX/Markdown section headings.
   - Splits text into overlapping token-bounded chunks (default `800` tokens, `120` overlap).

2. **Embeddings & Storage (`server/embeddings.ts`, `server/db.ts`)**
   - Uses Google Gemini `gemini-embedding-2` when `GEMINI_API_KEY` is configured, with a deterministic 384-dimensional local vector fallback (`local-hash-384`) so ingestion and search always operate even without an API key.
   - Stores document metadata, conversations, messages, search logs, settings, and `Float32Array` vector blobs in SQLite (`WAL` mode with cascading deletes).

3. **Hybrid Retrieval (`server/retrieval.ts`)**
   - **BM25**: Okapi BM25 ($k_1 = 1.5, b = 0.75$) over corpus chunks.
   - **Semantic**: Cosine similarity against stored chunk vectors.
   - **Hybrid RRF**: Reciprocal Rank Fusion ($k = 60$) merging lexical and semantic rankings and deduplicating by `chunk_id`.

4. **Grounded RAG (`server/rag.ts`)**
   - Wraps retrieved chunks in `<retrieved_document_context>` delimiters and instructs Gemini to treat document text strictly as untrusted data.
   - Streams tokens over SSE (`POST /api/chat/ask`) and records verified source citations.
   - Returns `"I could not find sufficient information in the uploaded documents to answer this question."` when context is absent or insufficient.
