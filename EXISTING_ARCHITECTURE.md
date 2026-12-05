# Existing Architecture Analysis

## 1. Original Repository Topology

```text
nami1/
├── backend/                     # Python FastAPI (previously Render)
│   └── app/
│       ├── main.py              # FastAPI app, CORS, Base.metadata.create_all
│       ├── database.py          # SQLAlchemy sync engine (DATABASE_URL)
│       ├── firebase_config.py   # firebase-admin from FIREBASE_CREDENTIALS JSON
│       ├── dependencies/
│       │   └── current_user.py  # Bearer token decode -> DB User lookup
│       ├── models/              # User, Conversation, Message (3 tables)
│       ├── routes/              # auth, user, profile, conversation, message
│       ├── schemas/             # Pydantic request models
│       ├── services/
│       │   └── nami.py          # google-genai single-turn generate_content
│       └── utils/auth.py        # firebase_admin.auth.verify_id_token
└── frontend/                    # React + Vite + Tailwind v4 (previously Vercel)
    ├── public/Your_reference_video_202508141039.mp4
    └── src/
        ├── App.jsx              # Intro video -> BrowserRouter (/login, /chat, /history)
        ├── pages/               # LoginSignup, HomePage, History
        ├── components/          # Navbar, ChatBox, Loader, ProtectedRoute, Footer
        ├── hooks/               # useChatHistory (broken import, unused)
        └── services/            # firebase, authService, conversationServices, historyService, messageServices
```

## 2. Original Request Flow

1. User authenticated via Firebase Web SDK (`LoginSignup.jsx`).
2. Frontend obtained Firebase ID token and posted to `/auth/sync-user`.
3. Entering `/chat`, submitting a prompt called `POST /conversation/create` (if no active ID) and then `POST /messages/send` (unauthenticated).
4. FastAPI persisted the user message, invoked `gemini-2.5-flash` with only the single prompt (no history), persisted the assistant reply, and returned `{ reply }`.

## 3. Target Unified Architecture (AI Studio Cloud SQL + Node.js Runtime)

```text
Client (React 18 + Tailwind CSS v4 + Firebase Web SDK)
  │  Authorization: Bearer <Firebase ID Token>
  ▼
Express 5 Server (server.ts, Port 3000, Vite middleware in dev / static dist in prod)
  ├── Middleware: Rate Limiter, Structured Logger, Firebase Admin requireAuth
  ├── API Routers (/api/*)
  │     ├── /api/auth/*           User sync & profile
  │     ├── /api/conversations/*  CRUD, search, pin, folder, rename, summaries
  │     ├── /api/chat/*           Streaming SSE chat, regenerate, edit/resend, RAG mode, tool calls
  │     ├── /api/documents/*      Upload, async processing, status, preview, reprocess, delete, RAG inspect
  │     ├── /api/collections/*    Knowledge collections & document assignment
  │     ├── /api/voice/*          Sarvam STT (saaras:v4), TTS (bulbul:v4-flash), Translate, capabilities
  │     ├── /api/tools/*          Summarize, Explain, Entities, FAQs, Quiz, Flashcards, Compare, Study Notes
  │     ├── /api/memory/*         User memories inspect/create/delete
  │     └── /api/settings/*       Language, provider, voice, theme preferences
  ├── Domain Services (src/server/services/*)
  │     ├── llm/                  LLMProvider -> GeminiProvider | SarvamProvider
  │     ├── embeddings/           EmbeddingProvider -> GeminiEmbeddingProvider (gemini-embedding-2)
  │     ├── documents/            Validation, PDF/DOCX/TXT/MD/CSV + OCR extraction, chunking, async job runner
  │     ├── rag/                  pgvector cosine retrieval, context assembly, citations, injection guard
  │     ├── voice/                Sarvam REST client (STT, TTS chunked, Translate)
  │     ├── memory/               Token-budget context manager & conversation summarizer
  │     └── tools/                Grounded document intelligence generators & safe tool runner
  └── Data Layer (src/db/*)
        └── Drizzle ORM + pg Pool (Object Method) -> Cloud SQL PostgreSQL 16 + pgvector 0.8.7
```
