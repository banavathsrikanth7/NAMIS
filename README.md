# NAMI — Multilingual AI Knowledge & Voice Assistant

Nami is a full-stack multilingual AI Knowledge & Voice Assistant built with **React**, **Express 5 (TypeScript)**, **PostgreSQL + pgvector (Drizzle ORM)**, **Firebase Authentication**, **Google Gemini**, and **Sarvam AI** (LLM, Speech-to-Text, Text-to-Speech, and Translation across Indian languages).

---

## Key Capabilities

- **Modular LLM Provider Architecture**: Switch seamlessly between **Google Gemini** (`gemini-4-hydrogen`) and **Sarvam AI** (`sarvam-105b`, `sarvam-105b-conversations`) via a unified `LLMProvider` interface with Server-Sent Events (SSE) token streaming, structured JSON output, and latency/token tracking.
- **End-to-End RAG Pipeline (`pgvector`)**: Upload PDF, DOCX, TXT, Markdown, and CSV files; validate MIME types and magic bytes; extract text (with automatic Gemini multimodal OCR fallback for scanned PDFs); chunk with configurable overlap; generate 768-dimensional embeddings via `gemini-embedding-2`; index with PostgreSQL `pgvector` HNSW cosine similarity; and return inline source citations (`[Source N]`) with a **Retrieval Debugger**.
- **Sarvam Voice Studio & Multilingual Engine**: Record speech via `saaras:v4` (5 modes: `transcribe`, `translate`, `verbatim`, `translit`, `codemix`) with editable transcript preview, synthesize natural speech with `bulbul:v4-flash` / `bulbul:v3` (safe 2,200-char chunking + playback speed/replay controls), and translate via `sarvam-translate:v1` / `mayura:v1` across English, Telugu, Hindi, Tamil, Kannada, Malayalam, Bengali, and Marathi.
- **Contextual Memory & AI Document Tools**: Token-budgeted chat history, automatic rolling conversation summaries, user-approved account memories, suggested follow-up prompts, and 8 grounded document intelligence tools (Summarize, Explain for Beginners, Extract Facts & Entities, Generate FAQs, Interactive Quiz, Study Flashcards, Study Notes, Compare Two Documents).
- **Strict Multi-User Security**: Firebase ID token verification on every protected route via `firebase-admin`, database-enforced `user_id` ownership checks across all tables and vector queries, prompt-injection delimiters, path-traversal confinement, and per-user rate limiting.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 18, Vite 7, Tailwind CSS v4, Lucide Icons, React Markdown + GFM |
| Backend | Node.js 22, Express 5, TypeScript (`tsx`), Multer |
| Database & Vector Search | Cloud SQL PostgreSQL + `pgvector` (`0.8.7`) HNSW index, Drizzle ORM |
| Authentication | Firebase Authentication (Client SDK + `firebase-admin` server verification) |
| LLM & Embeddings | `@google/genai` (`gemini-4-hydrogen`, `gemini-embedding-2`) + Sarvam AI (`sarvam-105b`) |
| Voice & Translation | Sarvam AI REST APIs (`saaras:v4`, `bulbul:v4-flash`, `bulbul:v3`, `sarvam-translate:v1`, `mayura:v1`) |
| Testing | Vitest |

---

## Environment Variables

Copy `.env.example` to `.env` for local development (never commit `.env` or secrets):

| Variable | Required | Purpose |
| --- | --- | --- |
| `SQL_HOST` | Yes | PostgreSQL host (or Unix socket path) |
| `SQL_PORT` | No | PostgreSQL port (default `5432`) |
| `SQL_DB_NAME` | Yes | Database name |
| `SQL_USER` | Yes | Runtime application DB user |
| `SQL_PASSWORD` | Yes | Runtime application DB password |
| `SQL_ADMIN_USER` | Migrations | Admin user for Drizzle schema push |
| `SQL_ADMIN_PASSWORD` | Migrations | Admin password for Drizzle schema push |
| `GEMINI_API_KEY` | Yes | Server-side Google Gemini API key (Chat, OCR, `gemini-embedding-2`) |
| `SARVAM_API_KEY` | For Sarvam | Server-side Sarvam AI subscription key (LLM, STT, TTS, Translate) |
| `DEFAULT_LLM_PROVIDER` | No | `gemini` (default) or `sarvam` |
| `RAG_CHUNK_SIZE` | No | Default chunk size in chars (default `1000`) |
| `RAG_CHUNK_OVERLAP` | No | Default overlap in chars (default `200`) |
| `RAG_TOP_K` | No | Default semantic retrieval count (default `5`) |
| `MAX_UPLOAD_SIZE_MB` | No | Max uploaded file size in MB (default `15`) |

> **Important**: `firebase-applet-config.json` provides the Firebase client configuration and `projectId` for `firebase-admin`.

---

## Running Locally

### Linux / macOS

```bash
npm install
cp .env.example .env
# Fill in SQL_*, GEMINI_API_KEY, and SARVAM_API_KEY in .env
npm run dev
```

### Windows (PowerShell)

```powershell
npm install
Copy-Item .env.example .env
# Fill in SQL_*, GEMINI_API_KEY, and SARVAM_API_KEY in .env
npm run dev
```

The unified full-stack server runs on `http://localhost:3000` (Express API under `/api/*` + Vite dev middleware for React).

### Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Express + Vite full-stack development server on port `3000` |
| `npm run build` | Build production React bundle into `dist/` |
| `npm start` | Run production server (`NODE_ENV=production tsx server.ts`) serving API + `dist/` |
| `npm test` | Execute the Vitest automated test suite (`25` unit & API integration tests) |
| `npm run lint` | Run ESLint across the codebase |

---

## Documentation Index

- [`ARCHITECTURE.md`](./ARCHITECTURE.md) — System design, data flows, and module boundaries
- [`API_DOCUMENTATION.md`](./API_DOCUMENTATION.md) — Complete REST & SSE API reference
- [`RAG_PIPELINE.md`](./RAG_PIPELINE.md) — Ingestion, OCR, chunking, embeddings, pgvector retrieval, and grounding
- [`DATABASE_SCHEMA.md`](./DATABASE_SCHEMA.md) — PostgreSQL + pgvector tables, relations, and indexes
- [`SECURITY.md`](./SECURITY.md) — Auth, user isolation, file validation, prompt-injection defense, and rate limiting
- [`TESTING.md`](./TESTING.md) — Automated test coverage and execution results
- [`PROJECT_AUDIT.md`](./PROJECT_AUDIT.md) — Phase 1 audit of the original imported Nami repository
- [`DEVELOPMENT_PROGRESS.md`](./DEVELOPMENT_PROGRESS.md) — Completed phases and engineering notes
