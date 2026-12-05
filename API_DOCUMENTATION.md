# API Documentation — NAMI

All authenticated endpoints require a valid Firebase ID token in the `Authorization` header:

```http
Authorization: Bearer <firebase_id_token>
```

Never send a trusted `userId` from the client—the server derives the authenticated user exclusively from the verified Firebase token.

---

## Public Endpoints

### `GET /api/health`
Returns service health and safe runtime capability flags (configured providers, supported languages, TTS voices). Never exposes API keys or secrets.

### `GET /api`
Returns `{ "message": "NAMI Backend Running" }`.

---

## Workspace, Profile, Settings & Memory

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/auth/sync-user` | Syncs authenticated Firebase user into PostgreSQL `users` table |
| `GET` | `/api/profile` | Returns current user's profile (`id`, `uid`, `email`, `name`, `photoUrl`) |
| `GET` | `/api/dashboard` | Returns workspace counts, recent conversations/documents, usage summary, and capabilities |
| `GET` | `/api/settings` | Returns user preferences (`preferredLanguage`, `preferredProvider`, `preferredModel`, `preferredVoice`, `voiceAutoPlay`, `theme`, `systemPrompt`) |
| `PATCH` | `/api/settings` | Updates user preferences |
| `GET` | `/api/memories` | Lists user-approved account memories |
| `POST` | `/api/memories` | Creates a memory (`{ content, category }`) |
| `DELETE` | `/api/memories/:id` | Deletes an owned memory |

---

## Conversations

Legacy aliases (`/api/conversation/*`, `/api/conversations/my-chats`, `/api/conversations/create`) are preserved alongside REST endpoints.

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/conversations` | Lists owned conversations (supports `?search=` and `?folder=`) |
| `POST` | `/api/conversations` | Creates a conversation (`{ title?, folder?, provider?, language?, collectionId? }`) |
| `GET` | `/api/conversations/:id` | Returns owned conversation, chronological messages, and rolling summary |
| `PATCH` | `/api/conversations/:id` | Updates `title`, `folder`, `isPinned`, `provider`, `language`, `collectionId` |
| `DELETE` | `/api/conversations/:id` | Deletes owned conversation and cascades messages/summaries |
| `POST` | `/api/conversations/:id/summarize` | Triggers or refreshes rolling conversation summary |

---

## Streaming Chat (Server-Sent Events)

Rate limit: **30 requests / minute / user**.

### `POST /api/chat/stream`
Request body:
```json
{
  "conversationId": 12,
  "content": "What are the refund terms in my policy PDF?",
  "provider": "gemini",
  "model": "gemini-4-hydrogen",
  "language": "en-IN",
  "useRag": true,
  "strictRag": true,
  "collectionId": null,
  "documentIds": [4]
}
```

SSE Events emitted:
- `event: user_message` — Persisted user message record
- `event: citations` — `{ citations, latencyMs, totalMatches }` from `pgvector` retrieval
- `event: warning` — Non-fatal RAG retrieval warning if applicable
- `event: token` — `{ delta }` streamed text chunk
- `event: done` — `{ message, conversationTitle, userMessageId, suggestions }`
- `event: error` — `{ error }` (assistant message is **not** persisted on failure)

### `POST /api/chat/regenerate`
Deletes the latest assistant reply (if any) and streams a fresh response for the preceding user prompt.

### `POST /api/chat/edit-resend`
Deletes the target user message and subsequent turns, inserts the edited prompt, and streams a fresh response.

---

## Documents & Retrieval Debugging

Upload rate limit: **20 requests / minute / user**.

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/documents` | Lists owned documents (`?search=`, `?status=`, `?collectionId=`) with latest processing job & collection IDs |
| `POST` | `/api/documents/upload` | Multipart upload (`files[]`, max 5 files, 15 MB each; optional `collectionId`, `chunkSize`, `chunkOverlap`). Returns `202` with per-file status |
| `GET` | `/api/documents/:id` | Returns owned document details, extracted text preview, indexed chunks, and job history |
| `POST` | `/api/documents/:id/reprocess` | Re-queues extraction/chunking/embedding with optional `{ chunkSize, chunkOverlap }` |
| `DELETE` | `/api/documents/:id` | Deletes owned document, cascades `document_chunks` & `processing_jobs`, and removes temp raw file |
| `POST` | `/api/documents/inspect-retrieval` | Retrieval Debugger: `{ query, topK?, minSimilarity?, documentIds?, collectionId? }` -> returns ranked chunks, cosine similarity scores, latency, and citations |

---

## Knowledge Collections

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/collections` | Lists owned collections with `documentIds` and `documentCount` |
| `POST` | `/api/collections` | Creates collection (`{ name, description? }`) |
| `PATCH` | `/api/collections/:id` | Updates collection metadata |
| `DELETE` | `/api/collections/:id` | Deletes owned collection |
| `POST` | `/api/collections/:id/documents` | Adds or removes an owned document (`{ documentId, action: "add" | "remove" }`) |

---

## Sarvam Voice & Multilingual Translation

Rate limit: **25 requests / minute / user**.

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/voice/capabilities` | Returns configured voice models, languages, and speaker catalog |
| `POST` | `/api/voice/stt` | Multipart audio (`audio`, max 10 MB) + `{ mode?, languageCode? }` -> Sarvam `saaras:v4` transcript |
| `POST` | `/api/voice/tts` | `{ text, languageCode, speaker?, model?, pace? }` -> Sarvam `bulbul:v4-flash` / `bulbul:v3` base64 MP3 `audioChunks[]` |
| `POST` | `/api/voice/translate` | `{ input, sourceLanguageCode?, targetLanguageCode, model? }` -> Sarvam `sarvam-translate:v1` / `mayura:v1` |
| `GET` | `/api/voice/sessions` | Lists latest 25 voice/translation sessions for the current user |

---

## AI Document Intelligence Tools

Rate limit: **20 requests / minute / user**.

### `POST /api/tools/run`
Request body:
```json
{
  "tool": "generate_quiz",
  "documentIds": [4],
  "provider": "gemini",
  "languageCode": "te-IN",
  "focusPrompt": "Focus on key dates and obligations"
}
```

Supported `tool` values: `summarize`, `explain_beginner`, `extract_facts`, `generate_faqs`, `generate_quiz`, `generate_flashcards`, `study_notes`, `compare_documents` (requires 2 completed document IDs).
