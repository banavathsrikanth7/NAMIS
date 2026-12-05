# System Architecture — NAMI

## High-Level Architecture

```text
+-------------------------------------------------------------------------+
|                       React 18 + Tailwind v4 SPA                        |
|  Dashboard | Chat (SSE) | Knowledge Base | Voice Studio | AI Tools | Settings
|  Firebase Client Auth (Google Popup / Email) --> Bearer ID Token        |
+------------------------------------+------------------------------------+
                                     | HTTPS / JSON / SSE / Multipart
                                     v
+-------------------------------------------------------------------------+
|                  Express 5 TypeScript Server (Port 3000)                |
|  Security Headers | Single requireAuth Middleware (firebase-admin)      |
|  Per-User Sliding-Window Rate Limiters | Centralized Error Handler      |
+-------+------------+--------------+---------------+---------------------+
        |            |              |               |
        v            v              v               v
+-------------+ +-----------+ +------------+ +--------------------+
| LLM Layer   | | RAG & Doc | | Sarvam     | | Memory & AI Tools  |
| LLMProvider | | Pipeline  | | Voice Svc  | | Token Budgeter     |
| - Gemini    | | - Validate| | - STT v4   | | Rolling Summary    |
| - Sarvam    | | - Extract | | - TTS v4/3 | | Approved Memories  |
|             | | - OCR     | | - Translate| | 8 Grounded Tools   |
|             | | - Chunk   | |            | | Follow-up Suggest  |
|             | | - Embed   | |            | |                    |
+------+------+ +-----+-----+ +-----+------+ +---------+----------+
       |              |             |                  |
       v              v             v                  v
  Gemini API     Cloud SQL PostgreSQL + pgvector   Sarvam AI REST APIs
(gemini-4-hydrogen  (13 Tables + HNSW vector(768)) (sarvam-105b, saaras:v4,
 gemini-embedding-2)                                bulbul:v4-flash, translate)
```

---

## Modular Backend Structure

```text
server.ts                              # Express 5 factory (createApp) + Vite dev / dist prod entry
src/db/
  schema.ts                            # 13 Drizzle tables + pgvector HNSW index
  index.ts                             # pg.Pool configured via SQL_HOST/SQL_USER/SQL_PASSWORD/SQL_DB_NAME
  users.ts                             # Firebase UID -> PostgreSQL user & preferences upsert
  drizzle.config.ts                    # Drizzle Kit admin schema config
src/server/
  config/capabilities.ts               # Runtime provider status, languages, TTS voices
  lib/firebase-admin.ts                # Firebase Admin SDK initialized from firebase-applet-config.json
  middleware/
    auth.ts                            # requireAuth: verifies Bearer Firebase ID token & attaches currentUser
    rateLimit.ts                       # Sliding-window per-user rate limiter
  services/
    llm/
      types.ts                         # LLMProvider contract (generate, generateStream)
      geminiProvider.ts                # @google/genai provider (gemini-4-hydrogen)
      sarvamProvider.ts                # Sarvam Chat Completions SSE provider (sarvam-105b)
      registry.ts                      # Dynamic provider resolution & status
    embeddings/
      embeddingProvider.ts             # EmbeddingProvider interface + GeminiEmbeddingProvider (768d)
    documents/
      validation.ts                    # Extension/MIME allowlist, magic bytes, SHA-256 hash, path confinement
      extractor.ts                     # PDF (unpdf + Gemini OCR), DOCX (mammoth), CSV, TXT/MD
      chunker.ts                       # Boundary-aware overlap chunker preserving page metadata
      processor.ts                     # Async staged ingestion job runner with transactional DB writes
    rag/
      ragService.ts                    # pgvector cosine search + collection filter + hardened prompt builder
    voice/
      sarvamVoiceService.ts            # saaras:v4 STT, bulbul:v4-flash/v3 TTS, sarvam-translate/mayura
    memory/
      memoryService.ts                 # Token-budgeted history + rolling summary + account memories
    tools/
      documentToolsService.ts          # 8 grounded document intelligence tools + follow-up suggestions
  routes/
    workspace.ts                       # /api/dashboard, /api/settings, /api/profile, /api/memories
    conversations.ts                   # /api/conversations CRUD + summarize
    chat.ts                            # /api/chat/stream, /regenerate, /edit-resend (SSE)
    documents.ts                       # /api/documents upload, list, inspect, reprocess, delete, debug
    collections.ts                     # /api/collections CRUD & document membership
    voice.ts                           # /api/voice/stt, /tts, /translate, /sessions, /capabilities
    tools.ts                           # /api/tools/run
```

---

## Core Request Flows

### 1. Streaming Grounded Chat (`POST /api/chat/stream`)
1. `requireAuth` verifies the Firebase Bearer token and resolves `req.currentUser.id`.
2. Route validates conversation ownership (`conversations.id` AND `conversations.userId`).
3. User message is persisted and emitted via SSE `user_message`.
4. `buildConversationContext` loads token-budgeted recent turns, any rolling summary, and user-approved memories.
5. If RAG is enabled (or a collection/document filter is active), `retrieveRelevantChunks` embeds the query with `gemini-embedding-2` and runs a `user_id`-scoped `pgvector` cosine distance query; matched citations are emitted via SSE `citations`.
6. Hardened system instructions wrap retrieved chunks inside `<untrusted_document_context>` tags.
7. Selected `LLMProvider` (`gemini` or `sarvam`) streams deltas over SSE `token`.
8. Only after a non-empty response completes is the assistant message persisted with citations, provider, model, token count, and latency.
9. Rolling summarization triggers asynchronously for long threads; follow-up suggestions are emitted in the final SSE `done` event.

### 2. Document Ingestion (`POST /api/documents/upload`)
1. `multer` buffers up to 5 files (max 15 MB each) in memory.
2. Each file passes extension allowlist, MIME check, magic-byte verification (`%PDF-`, `PK` for DOCX), and SHA-256 deduplication per user.
3. Document metadata row is inserted as `PENDING`, raw bytes are saved inside a confined `/tmp/nami-uploads` path, and `enqueueDocumentProcessing` starts background processing.
4. `processDocumentSync` updates `processing_jobs` across stages (`EXTRACTING -> CHUNKING -> EMBEDDING -> STORING -> DONE`) and writes all chunks + vectors inside a single PostgreSQL transaction.
