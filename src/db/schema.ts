import { relations } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  vector,
} from "drizzle-orm/pg-core";

export interface CitationItem {
  chunkId: number;
  documentId: number;
  filename: string;
  pageNumber: number | null;
  chunkIndex: number;
  similarity: number;
  excerpt: string;
}

export interface ChunkMetadata {
  filename: string;
  mimeType: string;
  pageNumber: number | null;
  sectionTitle?: string;
  charStart?: number;
  charEnd?: number;
  ocrUsed?: boolean;
}

// 1. Users (synced with Firebase Auth UID)
export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  uid: text("uid").notNull().unique(),
  email: text("email").notNull(),
  name: text("name"),
  photoUrl: text("photo_url"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// 2. User Preferences (Language, Provider, Voice, Theme)
export const userPreferences = pgTable("user_preferences", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .references(() => users.id, { onDelete: "cascade" })
    .notNull()
    .unique(),
  preferredLanguage: text("preferred_language").default("en-IN").notNull(),
  preferredProvider: text("preferred_provider").default("gemini").notNull(),
  preferredModel: text("preferred_model").default("gemini-4-hydrogen").notNull(),
  preferredVoice: text("preferred_voice").default("simran_en_customer").notNull(),
  voiceAutoPlay: boolean("voice_auto_play").default(false).notNull(),
  theme: text("theme").default("light").notNull(),
  systemPrompt: text("system_prompt"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// 3. Knowledge Collections
export const knowledgeCollections = pgTable(
  "knowledge_collections",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    name: text("name").notNull(),
    description: text("description"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [index("idx_collections_user_id").on(table.userId)]
);

// 4. Conversations
export const conversations = pgTable(
  "conversations",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    title: text("title").default("New Chat").notNull(),
    folder: text("folder").default("General").notNull(),
    isPinned: boolean("is_pinned").default(false).notNull(),
    provider: text("provider").default("gemini").notNull(),
    language: text("language").default("en-IN").notNull(),
    collectionId: integer("collection_id").references(
      () => knowledgeCollections.id,
      { onDelete: "set null" }
    ),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("idx_conversations_user_updated").on(table.userId, table.updatedAt),
  ]
);

// 5. Messages
export const messages = pgTable(
  "messages",
  {
    id: serial("id").primaryKey(),
    conversationId: integer("conversation_id")
      .references(() => conversations.id, { onDelete: "cascade" })
      .notNull(),
    role: text("role").notNull(), // 'user' | 'assistant' | 'system'
    content: text("content").notNull(),
    citations: jsonb("citations").$type<CitationItem[]>().default([]),
    provider: text("provider"),
    model: text("model"),
    language: text("language"),
    tokensUsed: integer("tokens_used"),
    latencyMs: integer("latency_ms"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("idx_messages_conversation_created").on(
      table.conversationId,
      table.createdAt
    ),
  ]
);

// 6. Conversation Summaries (Token-aware Rolling Memory)
export const conversationSummaries = pgTable(
  "conversation_summaries",
  {
    id: serial("id").primaryKey(),
    conversationId: integer("conversation_id")
      .references(() => conversations.id, { onDelete: "cascade" })
      .notNull()
      .unique(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    summary: text("summary").notNull(),
    messageCountCovered: integer("message_count_covered").default(0).notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [index("idx_conv_summaries_user").on(table.userId)]
);

// 7. User Memories (User-approved persistent facts)
export const userMemories = pgTable(
  "user_memories",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    category: text("category").default("preference").notNull(),
    content: text("content").notNull(),
    sourceConversationId: integer("source_conversation_id").references(
      () => conversations.id,
      { onDelete: "set null" }
    ),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [index("idx_user_memories_user").on(table.userId)]
);

// 8. Documents
export const documents = pgTable(
  "documents",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    fileSizeBytes: integer("file_size_bytes").notNull(),
    contentHash: text("content_hash").notNull(),
    storagePath: text("storage_path"),
    status: text("status").default("PENDING").notNull(), // PENDING | UPLOADING | PROCESSING | COMPLETED | FAILED
    errorMessage: text("error_message"),
    pageCount: integer("page_count").default(0).notNull(),
    chunkCount: integer("chunk_count").default(0).notNull(),
    charCount: integer("char_count").default(0).notNull(),
    ocrUsed: boolean("ocr_used").default(false).notNull(),
    previewText: text("preview_text"),
    extractedText: text("extracted_text"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("idx_documents_user_status").on(table.userId, table.status),
    index("idx_documents_user_hash").on(table.userId, table.contentHash),
  ]
);

// 9. Collection <-> Document join table
export const collectionDocuments = pgTable(
  "collection_documents",
  {
    collectionId: integer("collection_id")
      .references(() => knowledgeCollections.id, { onDelete: "cascade" })
      .notNull(),
    documentId: integer("document_id")
      .references(() => documents.id, { onDelete: "cascade" })
      .notNull(),
    addedAt: timestamp("added_at").defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.collectionId, table.documentId] }),
  ]
);

// 10. Document Chunks + pgvector 768-dim Embeddings
export const documentChunks = pgTable(
  "document_chunks",
  {
    id: serial("id").primaryKey(),
    documentId: integer("document_id")
      .references(() => documents.id, { onDelete: "cascade" })
      .notNull(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    chunkIndex: integer("chunk_index").notNull(),
    pageNumber: integer("page_number"),
    content: text("content").notNull(),
    tokenEstimate: integer("token_estimate").default(0).notNull(),
    metadata: jsonb("metadata").$type<ChunkMetadata>().notNull(),
    embedding: vector("embedding", { dimensions: 768 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("idx_chunks_user_doc").on(table.userId, table.documentId),
    index("idx_chunks_embedding_hnsw").using(
      "hnsw",
      table.embedding.op("vector_cosine_ops")
    ),
  ]
);

// 11. Async Processing Jobs
export const processingJobs = pgTable(
  "processing_jobs",
  {
    id: serial("id").primaryKey(),
    documentId: integer("document_id")
      .references(() => documents.id, { onDelete: "cascade" })
      .notNull(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    status: text("status").default("PENDING").notNull(),
    stage: text("stage").default("QUEUED").notNull(),
    attempts: integer("attempts").default(0).notNull(),
    errorMessage: text("error_message"),
    startedAt: timestamp("started_at"),
    completedAt: timestamp("completed_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("idx_jobs_doc_created").on(table.documentId, table.createdAt),
  ]
);

// 12. Voice Sessions (STT / TTS audit)
export const voiceSessions = pgTable(
  "voice_sessions",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    direction: text("direction").notNull(), // 'stt' | 'tts' | 'translate'
    provider: text("provider").default("sarvam").notNull(),
    model: text("model").notNull(),
    languageCode: text("language_code"),
    transcriptOrText: text("transcript_or_text"),
    latencyMs: integer("latency_ms"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [index("idx_voice_user_created").on(table.userId, table.createdAt)]
);

// 13. Usage Records
export const usageRecords = pgTable(
  "usage_records",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    feature: text("feature").notNull(), // 'chat' | 'rag' | 'embedding' | 'stt' | 'tts' | 'translate' | 'tool'
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    inputUnits: integer("input_units").default(0).notNull(),
    outputUnits: integer("output_units").default(0).notNull(),
    latencyMs: integer("latency_ms").default(0).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [index("idx_usage_user_created").on(table.userId, table.createdAt)]
);

// Relations
export const usersRelations = relations(users, ({ one, many }) => ({
  preferences: one(userPreferences, {
    fields: [users.id],
    references: [userPreferences.userId],
  }),
  conversations: many(conversations),
  documents: many(documents),
  collections: many(knowledgeCollections),
  memories: many(userMemories),
}));

export const conversationsRelations = relations(conversations, ({ one, many }) => ({
  user: one(users, { fields: [conversations.userId], references: [users.id] }),
  collection: one(knowledgeCollections, {
    fields: [conversations.collectionId],
    references: [knowledgeCollections.id],
  }),
  messages: many(messages),
  summary: one(conversationSummaries, {
    fields: [conversations.id],
    references: [conversationSummaries.conversationId],
  }),
}));

export const messagesRelations = relations(messages, ({ one }) => ({
  conversation: one(conversations, {
    fields: [messages.conversationId],
    references: [conversations.id],
  }),
}));

export const documentsRelations = relations(documents, ({ one, many }) => ({
  user: one(users, { fields: [documents.userId], references: [users.id] }),
  chunks: many(documentChunks),
  jobs: many(processingJobs),
  collectionLinks: many(collectionDocuments),
}));

export const documentChunksRelations = relations(documentChunks, ({ one }) => ({
  document: one(documents, {
    fields: [documentChunks.documentId],
    references: [documents.id],
  }),
  user: one(users, {
    fields: [documentChunks.userId],
    references: [users.id],
  }),
}));
