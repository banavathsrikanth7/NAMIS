# Implementation Roadmap — NAMI

| Phase | Scope | Status |
| --- | --- | --- |
| Phase 1 | Repository audit, architecture & DB analysis, roadmap | Completed |
| Phase 2 | Cloud SQL PostgreSQL + `pgvector` (13 tables, HNSW index) & Firebase Admin Auth | Completed |
| Phase 3 | Modular `LLMProvider` (`GeminiProvider` + `SarvamProvider`) with SSE streaming | Completed |
| Phase 4 | End-to-end RAG pipeline (validation, extraction, OCR, chunking, `gemini-embedding-2`, `pgvector`, citations) | Completed |
| Phase 5 | Document workspace, Knowledge Collections, reprocessing, Retrieval Debugger | Completed |
| Phase 6 | Sarvam AI Voice (`saaras:v4` STT, `bulbul:v4-flash`/`v3` TTS) & Multilingual Translate | Completed |
| Phase 7 | Contextual memory (token budgeting, rolling summaries, user memories) & 8 AI Document Tools | Completed |
| Phase 8 | Production SaaS React frontend (Dashboard, Chat, Knowledge Base, Voice Studio, AI Tools, Settings) | Completed |
| Phase 9 | Vitest automated test suite (25 tests), security hardening, full technical documentation | Completed |

## Post-Launch Enhancements (Optional Future Roadmap)
- Replace in-memory rate-limit map with Redis when scaling across multiple backend replicas.
- Move raw uploaded binary retention from `/tmp/nami-uploads` to Google Cloud Storage buckets for long-term archival and direct PDF viewer download links.
- Add hybrid BM25 + dense vector reciprocal rank fusion (RRF) for exact-keyword legal/technical queries alongside `pgvector` cosine search.
