# Nami — Complete Project Audit

## 1. Executive Summary

An exhaustive file-by-file audit was conducted on the imported `nami1` repository (`nami1/frontend` + `nami1/backend`). The original application was an early-stage full-stack chatbot prototype built with React (Vite + Tailwind CSS v4) and Python FastAPI + SQLAlchemy + Firebase Auth + Gemini (`gemini-2.5-flash`).

Because this deployment environment runs Node.js 22 with Cloud SQL for PostgreSQL (`pgvector` 0.8.7 enabled) and platform-managed Firebase Authentication (`firebase-applet-config.json`), the backend has been unified into a modular TypeScript Express + Drizzle ORM architecture mounted cleanly on port 3000, preserving all original domain capabilities while closing critical security, reliability, and architectural gaps.

---

## 2. What Currently Worked in the Original Codebase

- **React + Vite + Tailwind CSS v4 setup**: Modern Vite build pipeline with React Router v6, Lucide icons, and animated gradient styling.
- **Basic Firebase client login flow**: Email/password and Google OAuth popup handlers (`authService.js`, `LoginSignup.jsx`) synced users via `POST /auth/sync-user`.
- **Core chat loop**: Creating a conversation (`POST /conversation/create`), sending a user message (`POST /messages/send`), calling Gemini (`generate_content`), storing messages, and rendering responses in `ChatBox.jsx`.
- **Basic conversation listing**: Fetching a user's conversations (`GET /conversation/my-chats`) in `History.jsx`.

---

## 3. Broken, Partially Functional, or Missing Features

1. **No root entrypoint**: The repository nested `frontend/` and `backend/` inside `nami1/` with no root `package.json`, preventing dev server startup on port 3000.
2. **Broken `useChatHistory.jsx` hook**: Imported `../firebase/firebaseConfig`, a file that did not exist in the repository.
3. **Hardcoded `API_URL` failure**: `import.meta.env.VITE_API_URL` had no fallback, resolving to `"undefined/..."` when unset.
4. **Hardcoded `ChatBox.jsx` stub**: Contained unused Firestore imports and `const userId = "testUser"`.
5. **No conversation reload/reopening**: `History.jsx` displayed conversation IDs and `"new chat"` titles without allowing users to open, rename, search, pin, or delete past conversations.
6. **No streaming, markdown rendering, or conversation context**: `nami.py` sent only the single latest prompt string (`data.content`) to Gemini with zero conversation history, no system prompt, and no streaming.
7. **No RAG, document ingestion, embeddings, voice, or multilingual capabilities**: None of the document management, pgvector semantic search, Sarvam LLM/STT/TTS/Translate, or AI study/extraction tools existed.
8. **Zero automated tests**: No unit, integration, or security tests existed.

---

## 4. Critical Security & Architectural Weaknesses Identified

| Severity | Location (Original) | Issue | Remediation |
| :--- | :--- | :--- | :--- |
| **Critical** | `backend/app/routes/message.py` | `POST /messages/send` had **no authentication check** and **no conversation ownership check** — any unauthenticated caller could read/write messages into any `conversation_id`. | Enforce `requireAuth` (Firebase Admin ID token verification) and strict `user_id` ownership verification on every conversation and message route. |
| **Critical** | `backend/app/routes/conversation.py` | `GET /conversation/{conversation_id}` verified login (`get_current_user`) but **did not check `Conversation.user_id == current_user.id`**, enabling cross-user IDOR data leakage. | Filter every conversation, message, document, chunk, collection, memory, and voice record by authenticated `currentUser.id` in PostgreSQL queries. |
| **High** | `frontend/src/services/firebase.js` | Hardcoded Firebase production config credentials directly in source control. | Bind exclusively to platform-provisioned `firebase-applet-config.json` (client + `firebase-admin` backend). |
| **High** | `backend/app/routes/auth.py` & `current_user.py` | `authorization.split(" ")[1]` threw unhandled `IndexError` on malformed headers and lacked safe upsert concurrency handling. | Validate `Bearer <token>` format safely and use PostgreSQL `ON CONFLICT DO UPDATE` upsert via Drizzle ORM. |
| **Medium** | `frontend/src/pages/LoginSignup.jsx` | Used `window.alert()` for errors (breaks in sandboxed iframes). | Replace with accessible inline error banners. |
| **Medium** | `backend/app/main.py` | Mounted `message_router` twice (`/message` and `/messages`) and imported it twice; hardcoded CORS origins. | Consolidate clean versioned/namespaced Express routers under `/api/*` with proper same-origin and CORS handling. |
| **Medium** | `frontend/src/components/Navbar.jsx` | Used raw `<a href>` tags triggering full page reloads that broke in-memory auth state. | Use React Router `<Link>` / `<NavLink>` within a unified SaaS sidebar workspace. |

---

## 5. Reuse vs. Refactor vs. New Modules

- **Reused**: React 18, React Router v6, Tailwind CSS v4, Lucide React icons, Firebase Authentication model, Gemini `@google/genai` SDK, PostgreSQL relational core (`users`, `conversations`, `messages`).
- **Refactored**: Consolidated into root full-stack TypeScript/React project (`server.ts` + `src/server/*` + `src/db/*` + `src/*`), upgraded auth to real Firebase Admin token verification + Cloud SQL PostgreSQL via Drizzle ORM.
- **New Modules**:
  - `src/db/`: Drizzle schema with `pgvector` (`vector(768)`), connection pool, typed repositories.
  - `src/server/services/llm/`: `LLMProvider` abstraction (`GeminiProvider`, `SarvamProvider`) with streaming, JSON mode, token/latency tracking.
  - `src/server/services/embeddings/`: `EmbeddingProvider` (`GeminiEmbeddingProvider` using `gemini-embedding-2`, 768 dimensions).
  - `src/server/services/documents/`: Multipart validation, MIME/extension checks, PDF (`unpdf` + Gemini OCR fallback for scanned PDFs), DOCX (`mammoth`), TXT/MD/CSV extraction, chunking with overlap, async background processing queue with idempotent job states.
  - `src/server/services/rag/`: `pgvector` cosine similarity retrieval, metadata/collection filtering, prompt-injection-hardened context assembly, citation builder, retrieval debugger.
  - `src/server/services/voice/`: Sarvam AI STT (`saaras:v4`), TTS (`bulbul:v4-flash` with long-text chunking), and Translation (`sarvam-translate:v1` / `mayura:v1`).
  - `src/server/services/memory/`: Token-aware context windowing, conversation summarization, and user-approved memory management.
  - `src/server/services/tools/`: Grounded document analysis tools (Summarize, Beginner Explain, Key Facts/Entities, Study Notes, FAQs, Quiz, Flashcards, Document Comparison, and permission-checked tool calling).
  - `tests/`: Comprehensive Vitest suite covering auth, isolation, chunking, RAG, citations, LLM providers, voice error handling, and security boundaries.
