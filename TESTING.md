# Testing Guide & Results — NAMI

Nami uses **Vitest** (`npm test`) to run fast, deterministic unit and HTTP API integration tests without requiring live external API keys during CI runs.

---

## Running Tests

```bash
npm test
```

---

## Test Suite Coverage (`3` Files, `25` Passing Tests)

### 1. `tests/validation_and_chunking.test.ts` (`8` tests)
- Accepts valid `.txt`, `.md`, `.csv`, `.pdf` (`%PDF-` signature), and `.docx` (`PK` ZIP signature) uploads with SHA-256 content hashes.
- Rejects unsupported/dangerous file extensions (`.exe`, `.js`, `.html`, `.svg`).
- Rejects empty files and files exceeding `MAX_UPLOAD_SIZE_BYTES`.
- Rejects spoofed `.pdf` and `.docx` files failing magic-byte verification.
- Sanitizes `../../../etc/passwd` filenames and enforces confined storage paths via `resolveConfinedStoragePath`.
- Cleans null bytes and normalizes newlines in TXT/Markdown extraction.
- Extracts structured rows from CSV files including quoted commas.
- Chunks multi-page documents with configurable overlap while preserving page numbers, chunk indices, metadata, and token estimates.

### 2. `tests/rag_and_isolation.test.ts` (`8` tests)
- Enforces explicit refusal in strict knowledge mode when 0 chunks match (no hallucinated facts or fabricated citations).
- Returns empty RAG prompt block in hybrid mode when 0 chunks match.
- Wraps retrieved passages in `<untrusted_document_context>` delimiters with inline `[Source N]` tags and prompt-injection rules.
- Verifies public `GET /api/health` returns `200` without leaking API keys or DB credentials.
- Verifies unauthenticated requests to `/api/conversations`, `/api/documents`, and `/api/memories` return `401`.
- Verifies invalid/expired Firebase Bearer tokens return `401`.
- Verifies cross-user isolation: User A attempting to read or delete User B's conversation or document receives `404`, while User A can read their own conversation (`200`).
- Verifies failed LLM streaming on `POST /api/chat/stream` emits an SSE `event: error` and inserts **zero** empty or corrupt assistant messages into the database.

### 3. `tests/llm_and_voice.test.ts` (`9` tests)
- Resolves `gemini` and `sarvam` providers via `LLMProvider` registry and reports default models.
- Fails explicitly (never returns fake placeholder text) when `GEMINI_API_KEY` or `SARVAM_API_KEY` is missing.
- Streams SSE deltas from Sarvam's OpenAI-compatible Chat Completions endpoint (`POST https://api.sarvam.ai/v1/chat/completions`).
- Splits long multilingual text (including Hindi `।` sentence boundaries) safely within `maxChars`.
- Rejects empty/too-short audio buffers (`< 100` bytes) before calling Sarvam STT.
- Handles Sarvam STT HTTP `429` rate limits and empty speech transcripts cleanly.
- Chunks long TTS text across multiple Bulbul API requests and returns all base64 MP3 segments.
- Translates text via Sarvam Translate API and preserves detected `sourceLanguageCode`.
- Enforces per-user sliding-window rate limits (`429` + `Retry-After` header).

---

## Latest Executed Test Run

```text
> vitest run
 ✓ tests/llm_and_voice.test.ts (9 tests)
 ✓ tests/validation_and_chunking.test.ts (8 tests)
 ✓ tests/rag_and_isolation.test.ts (8 tests)

 Test Files  3 passed (3)
      Tests  25 passed (25)
```
