# Enterprise Knowledge Engine

AI-powered Enterprise Knowledge Management and Retrieval-Augmented Generation (RAG) platform built with React, TypeScript, Tailwind CSS, Express, SQLite, and Google Gemini (`@google/genai`).

## Features

- **Dashboard**: Real-time SQLite-backed metrics for uploaded documents, processing completion, indexed chunks, search queries, recent uploads, and recent questions.
- **Document Ingestion Pipeline**: Drag-and-drop multi-file uploads (`.pdf`, `.docx`, `.txt`, `.md`) with MIME/extension validation, 25 MB size enforcement, SHA-256 duplicate detection, page-by-page PDF text extraction (`pdfjs-dist`), Word extraction (`mammoth`), and configurable token chunking.
- **Hybrid Retrieval**:
  - **Keyword Search**: Okapi BM25 scoring over indexed chunks.
  - **Semantic Search**: Dense vector cosine similarity (`gemini-embedding-2` with deterministic 384-dim local vector fallback when offline/unconfigured).
  - **Hybrid Search**: Reciprocal Rank Fusion (RRF) combining BM25 and semantic rankings.
- **Grounded RAG Chat**: Server-side Google Gemini integration with SSE streaming, Markdown + code block rendering, prompt-injection isolation, verified inline citations (`Document Name`, `Page` / `Section`), and persistent SQLite conversation history.
- **Knowledge Base & Inspector**: Filterable library with full chunk & extracted text inspection modal.
- **Settings**: Configurable Gemini model (`gemini-4-hydrogen`, `gemini-3.1-flash-lite`), chunk size/overlap, search limit, similarity threshold, and live health/database diagnostics.

## Quick Start (Windows / macOS / Linux)

1. Copy `.env.example` to `.env` and set your `GEMINI_API_KEY`:

   ```bash
   cp .env.example .env
   ```

2. Install dependencies:

   ```bash
   npm install
   ```

3. Start the full-stack development server (Frontend + Backend on `http://localhost:3000`):

   ```bash
   npm run dev
   ```

4. Run the automated backend integration test suite:

   ```bash
   npm test
   ```

5. Build for production:

   ```bash
   npm run build
   ```

## Architecture & API Documentation

- See `docs/architecture.md` for system design and retrieval workflow.
- See `docs/api_documentation.md` for REST endpoint specifications.
- See `docs/database_schema.md` for SQLite tables and vector storage layout.
