# RAG Pipeline Architecture — NAMI

Nami implements a genuine, end-to-end Retrieval-Augmented Generation (RAG) pipeline backed by **PostgreSQL + `pgvector`** and **Google `gemini-embedding-2`**. Entire raw documents are never naively stuffed into chat prompts.

---

## End-to-End Pipeline Flow

```text
Document Upload (PDF / DOCX / TXT / MD / CSV)
        |
        v
1. File Validation (validation.ts)
   - Allowlist extensions & MIME types
   - Max 15 MB per file, non-empty check
   - Magic bytes check (%PDF- for PDF, PK/ZIP for DOCX)
   - Filename sanitization + confined storage path (/tmp/nami-uploads)
   - SHA-256 content hash deduplication per user
        |
        v
2. Text Extraction & OCR (extractor.ts)
   - PDF: unpdf page-by-page extraction
   - Scanned PDF fallback: if extracted text < 40 chars & GEMINI_API_KEY present,
     runs Gemini multimodal OCR with ---PAGE_BREAK--- preservation (ocrUsed = true)
   - DOCX: mammoth raw text extraction
   - CSV: header-aware structured row formatting ("Row N: Col: Value | ...")
   - TXT / MD: UTF-8 decoding + whitespace/null-byte normalization
        |
        v
3. Overlap Chunking (chunker.ts)
   - Configurable chunkSize (default 1000 chars) & chunkOverlap (default 200 chars)
   - Smart boundary splitting: paragraph -> sentence -> whitespace
   - Preserves pageNumber, chunkIndex, charStart, charEnd, tokenEstimate, filename, ocrUsed
        |
        v
4. Embedding Generation (embeddingProvider.ts)
   - Provider abstraction: EmbeddingProvider interface
   - Implementation: GeminiEmbeddingProvider using gemini-embedding-2 (768 dimensions)
   - Note: Sarvam AI does not provide a dedicated embedding endpoint, so Gemini
     embeddings power vector indexing regardless of whether Gemini or Sarvam generates chat replies.
        |
        v
5. Transactional Vector Storage (processor.ts)
   - Single PostgreSQL transaction deletes prior chunks (on reprocess), inserts batches
     of 50 chunks into document_chunks.embedding (vector(768)), and updates document status.
   - Indexed via HNSW cosine index: idx_document_chunks_embedding_hnsw (vector_cosine_ops)
        |
        v
6. Query Embedding & Ownership-Scoped Vector Search (ragService.ts)
   - Embeds user query -> 768-dim vector
   - Executes pgvector cosine similarity: 1 - (embedding <=> query_vector)
   - Hard SQL WHERE filters:
       document_chunks.user_id = currentUser.id
       AND documents.user_id = currentUser.id
       AND documents.status = 'COMPLETED'
       [AND document_chunks.document_id IN (...collection/document filter)]
   - Filters results by minSimilarity threshold (default 0.28 in chat, configurable in Debugger)
        |
        v
7. Hardened Context Assembly & Citations (ragService.ts)
   - Wraps matched chunks inside <untrusted_document_context>...</untrusted_document_context>
   - Instructs LLM to ignore embedded prompt-injection attempts inside uploaded documents
   - Tags each passage as [Source N | filename, Page P | Chunk #K | Relevance XX%]
   - In Strict Knowledge Mode, if 0 chunks match, explicitly instructs the model to inform
     the user that insufficient supporting information was found—never fabricating facts or citations.
```

---

## Retrieval Debugger

The **Knowledge Base > Retrieval Debugger** UI calls `POST /api/documents/inspect-retrieval` and displays:
- Exact retrieval latency (`latencyMs`)
- Ranked chunks with cosine similarity percentage
- Document filename, page number, chunk index, and full matched text
- Configurable `topK`, `minSimilarity`, and collection scope so engineers can inspect and tune RAG quality directly.

---

## Multi-User Vector Isolation Guarantee

Every row in `document_chunks` denormalizes `user_id` alongside `document_id`, and `retrieveRelevantChunks` joins `documents` and filters **both** `document_chunks.user_id = userId` and `documents.user_id = userId`. When filtering by `collectionId`, collection ownership is verified first in `knowledge_collections`. A user can never retrieve another user's chunks or metadata even if they guess a valid `documentId` or `collectionId`.
