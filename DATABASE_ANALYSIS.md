# Database Analysis & Migration Plan

## 1. Original Schema Inspection

The original PostgreSQL database (SQLAlchemy models in `nami1/backend/app/models/`) contained 3 tables:

1. `users`: `id (PK)`, `firebase_uid (unique)`, `name`, `email (unique)`, `created_at`
2. `conversations`: `id (PK)`, `user_id (FK -> users.id)`, `title`, `created_at`
3. `messages`: `id (PK)`, `conversation_id (FK -> conversations.id)`, `role`, `content`, `created_at`

### Limitations of Original Schema
- No cascade delete rules or indexes on `user_id` / `conversation_id`.
- No support for conversation folders, pinning, updated timestamps, or summarization.
- No message metadata (citations, provider, model, token usage, latency, language).
- No document storage, chunking, vector embeddings, or processing job tracking.
- No knowledge collections, user preferences, user memories, voice session logs, or usage tracking.

---

## 2. Cloud SQL PostgreSQL + `pgvector` Verification

- **Engine**: Cloud SQL for PostgreSQL (provisioned via AI Studio Cloud SQL Developer Edition).
- **Vector Extension**: Verified `pgvector` v0.8.7 enabled (`CREATE EXTENSION IF NOT EXISTS vector;`).
- **ORM**: Drizzle ORM (`drizzle-orm/pg-core` + `drizzle-orm/node-postgres`) with `pg.Pool` object configuration using platform-managed `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`.
- **Embedding Dimension**: `vector(768)` matching `gemini-embedding-2` with `outputDimensionality: 768`, enabling efficient HNSW cosine similarity indexing (`vector_cosine_ops`).

---

## 3. Upgraded Relational & Vector Schema (`src/db/schema.ts`)

| Table | Purpose | Key Indexes / Constraints |
| :--- | :--- | :--- |
| `users` | Synced Firebase Auth accounts (`uid`, `email`, `name`, `photo_url`) | `UNIQUE(uid)` |
| `user_preferences` | Per-user language, LLM provider, voice persona, voice mode, theme | `UNIQUE(user_id)` FK -> `users.id` |
| `conversations` | Chat threads with `title`, `folder`, `is_pinned`, `provider`, `language`, `collection_id` | Index on `(user_id, updated_at)` |
| `messages` | Ordered chat messages with `role`, `content`, `citations` (jsonb), `provider`, `model`, `latency_ms`, `tokens_used`, `language` | Index on `(conversation_id, created_at)` |
| `conversation_summaries` | Rolling compressed summaries for token-aware long-context memory | Index on `(conversation_id, updated_at)` |
| `user_memories` | User-approved persistent facts/preferences isolated by `user_id` | Index on `user_id` |
| `knowledge_collections` | User-created document folders/collections with description & color | Index on `user_id` |
| `documents` | Uploaded file metadata, checksum, MIME, status (`PENDING/UPLOADING/PROCESSING/COMPLETED/FAILED`), error, page/chunk count, extracted text preview | Index on `(user_id, status)` |
| `collection_documents` | Many-to-many join between `knowledge_collections` and `documents` | `PRIMARY KEY(collection_id, document_id)` |
| `document_chunks` | Chunked document text, `chunk_index`, `page_number`, `metadata` (jsonb), and `embedding vector(768)` | Index on `(user_id, document_id)` + HNSW cosine index on `embedding` |
| `processing_jobs` | Async ingestion job audit trail (`status`, `stage`, `attempts`, `error_message`, `started_at`, `completed_at`) | Index on `(document_id, created_at)` |
| `voice_sessions` | History of STT transcriptions & TTS generations with detected language & duration | Index on `(user_id, created_at)` |
| `usage_records` | Provider/feature token, character, and latency usage analytics per user | Index on `(user_id, created_at)` |

## 4. Security & Isolation Guarantees

- Every user-owned table carries `user_id` referencing `users.id` with `ON DELETE CASCADE`.
- All semantic `pgvector` queries enforce `WHERE document_chunks.user_id = $currentUserId` inside the SQL query itself — cross-user chunk retrieval is impossible at the database layer.
- All queries are parameterized via Drizzle ORM.
