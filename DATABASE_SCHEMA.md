# Database Schema — NAMI

Nami runs on **Cloud SQL PostgreSQL** with the **`pgvector` (`0.8.7`)** extension enabled and **Drizzle ORM** (`src/db/schema.ts`).

---

## Entity-Relationship Overview

```text
users (1) ──┬── (1) user_preferences
            ├── (N) knowledge_collections ── (N:M via collection_documents) ── documents
            ├── (N) conversations ──┬── (N) messages (with JSONB citations)
            │                       └── (1) conversation_summaries
            ├── (N) user_memories
            ├── (N) documents ──┬── (N) document_chunks (vector(768) + HNSW index)
            │                   └── (N) processing_jobs
            ├── (N) voice_sessions
            └── (N) usage_records
```

---

## Tables Summary (13 Tables)

| Table | Purpose | Key Columns & Constraints |
| --- | --- | --- |
| `users` | Synced Firebase accounts | `id` (PK), `uid` (unique), `email` (unique), `name`, `photo_url`, `created_at`, `updated_at` |
| `user_preferences` | Per-user defaults | `id`, `user_id` (unique FK -> `users`), `preferred_language`, `preferred_provider`, `preferred_model`, `preferred_voice`, `voice_auto_play`, `theme`, `system_prompt` |
| `knowledge_collections` | Document folders/topics | `id`, `user_id` (FK -> `users`), `name`, `description`, timestamps |
| `conversations` | Chat threads | `id`, `user_id` (FK -> `users`), `title`, `folder`, `is_pinned`, `provider`, `language`, `collection_id` (nullable FK -> `knowledge_collections` `ON DELETE SET NULL`), timestamps |
| `messages` | Chat messages | `id`, `conversation_id` (FK -> `conversations` `CASCADE`), `role`, `content`, `citations` (JSONB `CitationItem[]`), `provider`, `model`, `language`, `tokens_used`, `latency_ms`, `created_at` |
| `conversation_summaries` | Rolling thread summaries | `id`, `conversation_id` (unique FK -> `conversations` `CASCADE`), `user_id` (FK -> `users`), `summary`, `message_count_covered`, `updated_at` |
| `user_memories` | User-approved memories | `id`, `user_id` (FK -> `users`), `category`, `content`, `created_at` |
| `documents` | Uploaded knowledge files | `id`, `user_id` (FK -> `users`), `filename`, `mime_type`, `file_size_bytes`, `storage_path`, `content_hash`, `status` (`PENDING\|PROCESSING\|COMPLETED\|FAILED`), `error_message`, `page_count`, `chunk_count`, `char_count`, `ocr_used`, `preview_text`, `extracted_text`, timestamps |
| `collection_documents` | Collection-Document M:N | Composite PK `(collection_id, document_id)` with `CASCADE` FKs |
| `document_chunks` | Indexed RAG chunks | `id`, `document_id` (FK -> `documents` `CASCADE`), `user_id` (FK -> `users` `CASCADE`), `chunk_index`, `page_number`, `content`, `token_estimate`, `metadata` (JSONB), `embedding` (`vector(768)`) |
| `processing_jobs` | Ingestion stage tracker | `id`, `document_id` (FK -> `documents` `CASCADE`), `user_id` (FK -> `users`), `status`, `stage` (`QUEUED\|EXTRACTING\|CHUNKING\|EMBEDDING\|STORING\|DONE\|FAILED`), `attempts`, `error_message`, `started_at`, `completed_at` |
| `voice_sessions` | Voice/translation audit log | `id`, `user_id` (FK -> `users`), `direction` (`stt\|tts\|translate`), `provider`, `model`, `language_code`, `transcript_or_text`, `latency_ms`, `created_at` |
| `usage_records` | Feature usage & latency | `id`, `user_id` (FK -> `users`), `feature` (`chat\|rag\|embedding\|stt\|tts\|translate\|tool`), `provider`, `model`, `input_units`, `output_units`, `latency_ms`, `created_at` |

---

## Vector & Performance Indexes

- `idx_document_chunks_embedding_hnsw`: `CREATE INDEX ... ON document_chunks USING hnsw (embedding vector_cosine_ops)` — sub-linear approximate nearest-neighbor cosine similarity search.
- `idx_document_chunks_user_doc`: Composite B-Tree index `(user_id, document_id)` for fast user-scoped RAG filtering and chunk inspection.
- `idx_conversations_user_updated`: Composite index `(user_id, updated_at)` for fast sidebar listing.
- `idx_messages_conv_created`: Composite index `(conversation_id, created_at)` for chronological thread loading.
- `idx_documents_user_hash`: Composite index `(user_id, content_hash)` for SHA-256 duplicate upload detection.
- `idx_usage_user_created`, `idx_voice_user_created`, `idx_jobs_doc_created`, `idx_memories_user`.

---

## Database Connection & Migration Workflow

- Runtime connections in `src/db/index.ts` use `pg.Pool` configured via individual `SQL_HOST`, `SQL_PORT`, `SQL_DB_NAME`, `SQL_USER`, and `SQL_PASSWORD` environment variables (avoiding URL password-encoding pitfalls).
- Schema changes are managed in `src/db/schema.ts` and synced via Drizzle Kit (`src/db/drizzle.config.ts`) using `SQL_ADMIN_USER` / `SQL_ADMIN_PASSWORD`.
- `pgvector` extension is enabled via `CREATE EXTENSION IF NOT EXISTS vector;`.
