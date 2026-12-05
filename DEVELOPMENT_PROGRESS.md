# Development Progress — NAMI

## Completed Phases

### Phase 1: Full Project Audit & Planning — Completed
- Audited the imported `/nami1` repository (React + Python FastAPI + SQLAlchemy + Firebase Auth + legacy Gemini SDK).
- Produced [`PROJECT_AUDIT.md`](./PROJECT_AUDIT.md), [`EXISTING_ARCHITECTURE.md`](./EXISTING_ARCHITECTURE.md), [`DATABASE_ANALYSIS.md`](./DATABASE_ANALYSIS.md), and [`IMPLEMENTATION_ROADMAP.md`](./IMPLEMENTATION_ROADMAP.md).
- Migrated project structure to root unified Node.js 22 + Express 5 + Vite 7 + React 18 + Tailwind CSS v4 architecture.

### Phase 2: Database (`Cloud SQL PostgreSQL` + `pgvector`) & Auth Hardening — Completed
- Provisioned Cloud SQL PostgreSQL instance (`asia-southeast1`) and enabled `pgvector` `0.8.7`.
- Modeled 13 normalized tables in `src/db/schema.ts` with `vector(768)` column and HNSW `vector_cosine_ops` index; pushed and verified schema.
- Provisioned Firebase Authentication (`firebase-applet-config.json`) and implemented `firebase-admin` server-side ID token verification (`requireAuth`) with single-pass Express API router protection.

### Phase 3: Modular LLM Provider Abstraction — Completed
- Implemented `LLMProvider` interface (`src/server/services/llm/types.ts`) with `GeminiProvider` (`gemini-4-hydrogen`) and `SarvamProvider` (`sarvam-105b`, `sarvam-105b-conversations`), streaming SSE, structured JSON mode, and latency/token tracking.

### Phase 4 & 5: Real RAG Pipeline & Document Intelligence — Completed
- Implemented file validation (allowlist, MIME, `%PDF-`/`PK` magic bytes, SHA-256 deduplication, confined storage paths).
- Implemented extraction for PDF (`unpdf` + Gemini multimodal OCR fallback for scanned PDFs), DOCX (`mammoth`), CSV, TXT, and Markdown.
- Implemented boundary-aware overlap chunker, `gemini-embedding-2` (768-dim) `EmbeddingProvider`, atomic PostgreSQL vector ingestion with staged `processing_jobs`, ownership-scoped `pgvector` cosine retrieval, inline citations, prompt-injection hardening, and Retrieval Debugger.
- Built Knowledge Collections CRUD and document membership management.

### Phase 6: Sarvam Voice Studio & Multilingual Engine — Completed
- Integrated official Sarvam REST APIs (`saaras:v4` STT with 5 modes, `bulbul:v4-flash` / `bulbul:v3` TTS with 2,200-char chunking, `sarvam-translate:v1` / `mayura:v1` Translate) across 8 prioritized languages (`en-IN`, `te-IN`, `hi-IN`, `ta-IN`, `kn-IN`, `ml-IN`, `bn-IN`, `mr-IN`).

### Phase 7: Contextual Memory & AI Document Tools — Completed
- Implemented token-budgeted history loading, rolling conversation summaries, user-approved account memories, suggested follow-up prompts, and 8 grounded document tools (Summarize, Explain for Beginners, Extract Facts & Entities, Generate FAQs, Interactive Quiz, Study Flashcards, Study Notes, Compare Two Documents).

### Phase 8: SaaS Frontend Workspace — Completed
- Built responsive Light/Dark workspace (`AppShell`) with Dashboard, Chat (streaming SSE + citations + voice mic/TTS + regenerate/edit-resend + folders/pins), Knowledge Base (drag-and-drop multi-upload + Collections + Document Inspector + Retrieval Debugger), Voice Studio (Voice Assistant + Translator), AI Tools, and Settings (preferences + memories).
- Removed obsolete legacy pre-upgrade React pages/components/services.

### Phase 9: Automated Testing, Security Review & Documentation — Completed
- Added 25 Vitest automated tests across `tests/validation_and_chunking.test.ts`, `tests/rag_and_isolation.test.ts`, and `tests/llm_and_voice.test.ts` (all 25 passing).
- Completed full documentation suite (`README.md`, `ARCHITECTURE.md`, `API_DOCUMENTATION.md`, `RAG_PIPELINE.md`, `DATABASE_SCHEMA.md`, `SECURITY.md`, `TESTING.md`).

---

## Known Limitations & Operational Notes
- **Sarvam Live Key**: `SARVAM_API_KEY` must be configured in server environment secrets (`Settings > Secrets`) to invoke live Sarvam LLM, STT, TTS, and Translate endpoints; when absent, the server returns an explicit `503` configuration error instead of fabricated responses.
- **Ephemeral Temp Storage**: Raw uploaded bytes are cached temporarily under `/tmp/nami-uploads` for reprocessing; if the container restarts, reprocessing gracefully falls back to the stored `extracted_text` in PostgreSQL (or prompts re-upload if extraction never completed).
- **In-Memory Rate Limiter**: Sliding-window rate limit buckets live in Node.js process memory; for horizontal multi-instance scaling, swap the store to Redis.
