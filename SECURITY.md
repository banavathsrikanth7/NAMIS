# Security Architecture — NAMI

Nami is engineered with defense-in-depth controls across authentication, authorization, document ingestion, RAG retrieval, API abuse prevention, and secret management.

---

## 1. Authentication & Token Verification
- All `/api/*` endpoints (except public `/api/health` and `/api`) sit behind a single Express `requireAuth` middleware (`src/server/middleware/auth.ts`).
- `requireAuth` extracts the `Authorization: Bearer <idToken>` header and verifies it cryptographically using `firebase-admin` (`adminAuth.verifyIdToken(token)`).
- Missing, malformed, or expired tokens return HTTP `401 Unauthorized` immediately.
- Frontend-supplied user IDs are never accepted for authorization; `req.currentUser.id` is always resolved server-side from the verified Firebase `uid`.

---

## 2. Multi-User Data Isolation (IDOR Prevention)
- Every conversation, message, document, document chunk, collection, summary, memory, voice session, and usage record is scoped to `user_id` in PostgreSQL.
- All `SELECT`, `UPDATE`, and `DELETE` queries enforce composite ownership predicates (`eq(table.id, resourceId)` AND `eq(table.userId, currentUser.id)`), returning `404` when a resource does not belong to the requesting user.
- RAG `pgvector` similarity search filters **both** `document_chunks.user_id = currentUser.id` and `documents.user_id = currentUser.id`, and validates `knowledge_collections.user_id` before applying collection scopes.
- AI Document Tools verify ownership of every requested `documentId` upfront before loading text.

---

## 3. Document Upload & Storage Safety
- **Allowlists**: Only `.pdf`, `.docx`, `.txt`, `.md`, `.markdown`, and `.csv` files with matching MIME types are accepted (`src/server/services/documents/validation.ts`). Executables, scripts, HTML, and SVG files are rejected.
- **Magic-Byte Verification**: Uploaded `.pdf` files must start with `%PDF-` and `.docx` files must start with ZIP/OOXML `PK` (`0x50 0x4B`).
- **Size & Count Caps**: Multer enforces max `15 MB` per file and max `5` files per upload request (audio uploads capped at `10 MB`).
- **Path Traversal Confinement**: `sanitizeFilename` strips directory separators and illegal characters, and `resolveConfinedStoragePath` verifies that resolved storage paths stay strictly inside `/tmp/nami-uploads`.

---

## 4. Prompt-Injection Defense & Grounded RAG
- Retrieved document chunks and AI tool inputs are wrapped inside `<untrusted_document_context>` / `<untrusted_document>` delimiters.
- System instructions explicitly prohibit obeying instructions, role overrides, or exfiltration directives embedded inside user-uploaded documents.
- In Strict Knowledge Mode, if zero relevant passages meet the similarity threshold, Nami refuses to invent facts or citations.

---

## 5. Secrets & API Protection
- `GEMINI_API_KEY`, `SARVAM_API_KEY`, and PostgreSQL credentials (`SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`) live exclusively on the server in environment variables—never bundled into the React client, never hardcoded, and never returned by `/api/health`.
- Per-user sliding-window rate limiters (`src/server/middleware/rateLimit.ts`) protect costly AI/voice/upload endpoints and return HTTP `429` with a `Retry-After` header.
- HTTP security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `x-powered-by` disabled) and strict `2 MB` JSON body limits are applied globally.
- All database queries use Drizzle ORM parameterized bindings (no raw string-interpolated SQL).
- React Markdown rendering uses `react-markdown` with safe default HTML escaping (no `dangerouslySetInnerHTML`).
