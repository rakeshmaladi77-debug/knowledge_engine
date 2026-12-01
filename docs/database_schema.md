# Database Schema

The Enterprise Knowledge Engine uses SQLite (`WAL` mode, foreign keys enabled) to persist both relational metadata and binary `Float32Array` vector embeddings.

## Tables

### `documents`
- `id` (`TEXT PRIMARY KEY`)
- `filename` (`TEXT NOT NULL`)
- `original_name` (`TEXT NOT NULL`)
- `file_path` (`TEXT NOT NULL`)
- `file_type` (`TEXT NOT NULL`: `pdf`, `docx`, `txt`, `md`)
- `file_size` (`INTEGER NOT NULL`)
- `category` (`TEXT NOT NULL`)
- `content_hash` (`TEXT NOT NULL`, SHA-256)
- `page_count` (`INTEGER NOT NULL`)
- `upload_date` (`TEXT NOT NULL`, ISO-8601)
- `processing_status` (`TEXT NOT NULL`: `uploaded`, `processing`, `completed`, `failed`)
- `total_chunks` (`INTEGER NOT NULL`)
- `error_message` (`TEXT`)
- `extracted_text` (`TEXT`)

### `chunks`
- `id` (`TEXT PRIMARY KEY`)
- `document_id` (`TEXT NOT NULL`, `ON DELETE CASCADE`)
- `filename` (`TEXT NOT NULL`)
- `page_number` (`INTEGER`)
- `section_title` (`TEXT`)
- `chunk_index` (`INTEGER NOT NULL`)
- `token_count` (`INTEGER NOT NULL`)
- `text` (`TEXT NOT NULL`)
- `embedding_model` (`TEXT NOT NULL`)
- `embedding` (`BLOB NOT NULL`, IEEE-754 Float32 vector)
- `created_at` (`TEXT NOT NULL`)

### `conversations`
- `id` (`TEXT PRIMARY KEY`)
- `title` (`TEXT NOT NULL`)
- `created_at` (`TEXT NOT NULL`)
- `updated_at` (`TEXT NOT NULL`)

### `messages`
- `id` (`TEXT PRIMARY KEY`)
- `conversation_id` (`TEXT NOT NULL`, `ON DELETE CASCADE`)
- `role` (`TEXT NOT NULL`: `user` | `assistant`)
- `content` (`TEXT NOT NULL`)
- `citations` (`TEXT NOT NULL`, JSON array)
- `model_used` (`TEXT`)
- `created_at` (`TEXT NOT NULL`)

### `search_logs`
- `id` (`TEXT PRIMARY KEY`)
- `query` (`TEXT NOT NULL`)
- `mode` (`TEXT NOT NULL`: `keyword` | `semantic` | `hybrid`)
- `result_count` (`INTEGER NOT NULL`)
- `created_at` (`TEXT NOT NULL`)

### `settings`
- `key` (`TEXT PRIMARY KEY`)
- `value` (`TEXT NOT NULL`)
