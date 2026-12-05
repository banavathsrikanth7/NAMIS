import fs from "fs/promises";
import path from "path";
import { and, eq } from "drizzle-orm";
import { db } from "../../../db/index.ts";
import {
  documentChunks,
  documents,
  processingJobs,
  usageRecords,
} from "../../../db/schema.ts";
import {
  defaultEmbeddingProvider,
  type EmbeddingProvider,
} from "../embeddings/embeddingProvider.ts";
import { extractDocumentContent } from "./extractor.ts";
import { chunkDocumentPages, type ChunkingConfig } from "./chunker.ts";
import { resolveConfinedStoragePath } from "./validation.ts";

export const UPLOAD_STORAGE_DIR = path.resolve("/tmp/nami-uploads");

const activeDocumentJobs = new Set<number>();

export async function saveRawFileToDisk(
  documentId: number,
  safeFilename: string,
  buffer: Buffer
): Promise<string> {
  await fs.mkdir(UPLOAD_STORAGE_DIR, { recursive: true });
  const targetPath = resolveConfinedStoragePath(
    UPLOAD_STORAGE_DIR,
    `${documentId}_${safeFilename}`
  );
  await fs.writeFile(targetPath, buffer);
  return targetPath;
}

export async function deleteRawFileFromDisk(storagePath: string | null) {
  if (!storagePath) return;
  try {
    const resolvedBase = path.resolve(UPLOAD_STORAGE_DIR);
    const resolvedTarget = path.resolve(storagePath);
    if (resolvedTarget.startsWith(resolvedBase + path.sep)) {
      await fs.unlink(resolvedTarget).catch(() => undefined);
    }
  } catch {
    // Ignore cleanup error for ephemeral storage
  }
}

export interface ProcessDocumentOptions {
  documentId: number;
  userId: number;
  buffer?: Buffer;
  chunkConfig?: Partial<ChunkingConfig>;
  embeddingProvider?: EmbeddingProvider;
}

export async function processDocumentSync(
  options: ProcessDocumentOptions
): Promise<{ status: "COMPLETED" | "FAILED"; chunkCount: number; error?: string }> {
  const { documentId, userId } = options;

  if (activeDocumentJobs.has(documentId)) {
    return {
      status: "FAILED",
      chunkCount: 0,
      error: "Document is already being processed.",
    };
  }

  activeDocumentJobs.add(documentId);
  const startTime = Date.now();
  const embedder = options.embeddingProvider ?? defaultEmbeddingProvider;

  let jobId: number | null = null;

  try {
    const [doc] = await db
      .select()
      .from(documents)
      .where(and(eq(documents.id, documentId), eq(documents.userId, userId)))
      .limit(1);

    if (!doc) {
      throw new Error("Document not found or access denied.");
    }

    const [job] = await db
      .insert(processingJobs)
      .values({
        documentId,
        userId,
        status: "PROCESSING",
        stage: "EXTRACTING",
        attempts: 1,
        startedAt: new Date(),
      })
      .returning();
    jobId = job.id;

    await db
      .update(documents)
      .set({
        status: "PROCESSING",
        errorMessage: null,
        updatedAt: new Date(),
      })
      .where(and(eq(documents.id, documentId), eq(documents.userId, userId)));

    // 1. Load file buffer (either passed directly or from confined disk path or cached extracted text)
    let fileBuffer = options.buffer;
    if (!fileBuffer && doc.storagePath) {
      try {
        fileBuffer = await fs.readFile(doc.storagePath);
      } catch {
        fileBuffer = undefined;
      }
    }

    let pages: Array<{ pageNumber: number | null; text: string }>;
    let fullText: string;
    let pageCount: number;
    let ocrUsed = doc.ocrUsed;

    if (fileBuffer) {
      const ext = path.extname(doc.filename).toLowerCase();
      const extracted = await extractDocumentContent({
        buffer: fileBuffer,
        extension: ext,
      });
      pages = extracted.pages;
      fullText = extracted.fullText;
      pageCount = extracted.pageCount;
      ocrUsed = extracted.ocrUsed;
    } else if (doc.extractedText && doc.extractedText.trim().length > 0) {
      pages = [{ pageNumber: 1, text: doc.extractedText }];
      fullText = doc.extractedText;
      pageCount = Math.max(1, doc.pageCount);
    } else {
      throw new Error(
        "Original file bytes are no longer available for reprocessing. Please re-upload the document."
      );
    }

    if (!fullText || fullText.trim().length === 0) {
      throw new Error(
        "No readable text could be extracted from this file. If it is a scanned PDF, ensure GEMINI_API_KEY is configured for OCR."
      );
    }

    // 2. Chunking stage
    await db
      .update(processingJobs)
      .set({ stage: "CHUNKING" })
      .where(eq(processingJobs.id, jobId));

    const chunkDrafts = chunkDocumentPages({
      pages,
      filename: doc.filename,
      mimeType: doc.mimeType,
      ocrUsed,
      config: options.chunkConfig,
    });

    if (chunkDrafts.length === 0) {
      throw new Error("Chunking produced zero non-empty text chunks.");
    }

    // 3. Embedding generation stage
    await db
      .update(processingJobs)
      .set({ stage: "EMBEDDING" })
      .where(eq(processingJobs.id, jobId));

    const vectors = await embedder.embedBatch(chunkDrafts.map((c) => c.content));

    // 4. Atomic storage into PostgreSQL pgvector
    await db
      .update(processingJobs)
      .set({ stage: "STORING" })
      .where(eq(processingJobs.id, jobId));

    await db.transaction(async (tx) => {
      await tx
        .delete(documentChunks)
        .where(
          and(
            eq(documentChunks.documentId, documentId),
            eq(documentChunks.userId, userId)
          )
        );

      const rows = chunkDrafts.map((chunk, idx) => ({
        documentId,
        userId,
        chunkIndex: chunk.chunkIndex,
        pageNumber: chunk.pageNumber,
        content: chunk.content,
        tokenEstimate: chunk.tokenEstimate,
        metadata: chunk.metadata,
        embedding: vectors[idx],
      }));

      // Insert in batches of 50
      for (let i = 0; i < rows.length; i += 50) {
        await tx.insert(documentChunks).values(rows.slice(i, i + 50));
      }

      await tx
        .update(documents)
        .set({
          status: "COMPLETED",
          errorMessage: null,
          pageCount,
          chunkCount: chunkDrafts.length,
          charCount: fullText.length,
          ocrUsed,
          previewText: fullText.slice(0, 600),
          extractedText: fullText.slice(0, 200000),
          updatedAt: new Date(),
        })
        .where(and(eq(documents.id, documentId), eq(documents.userId, userId)));
    });

    const elapsed = Date.now() - startTime;
    await db
      .update(processingJobs)
      .set({
        status: "COMPLETED",
        stage: "DONE",
        completedAt: new Date(),
      })
      .where(eq(processingJobs.id, jobId));

    await db.insert(usageRecords).values({
      userId,
      feature: "embedding",
      provider: "gemini",
      model: embedder.model,
      inputUnits: chunkDrafts.reduce((acc, c) => acc + c.tokenEstimate, 0),
      outputUnits: chunkDrafts.length,
      latencyMs: elapsed,
    });

    return { status: "COMPLETED", chunkCount: chunkDrafts.length };
  } catch (error) {
    const errMsg =
      error instanceof Error ? error.message : "Document processing failed.";
    console.error(`[DocumentProcessor] Failed for document ${documentId}:`, error);

    await db
      .update(documents)
      .set({
        status: "FAILED",
        errorMessage: errMsg,
        updatedAt: new Date(),
      })
      .where(and(eq(documents.id, documentId), eq(documents.userId, userId)))
      .catch(() => undefined);

    if (jobId !== null) {
      await db
        .update(processingJobs)
        .set({
          status: "FAILED",
          stage: "FAILED",
          errorMessage: errMsg,
          completedAt: new Date(),
        })
        .where(eq(processingJobs.id, jobId))
        .catch(() => undefined);
    }

    return { status: "FAILED", chunkCount: 0, error: errMsg };
  } finally {
    activeDocumentJobs.delete(documentId);
  }
}

export function enqueueDocumentProcessing(options: ProcessDocumentOptions): void {
  setImmediate(() => {
    void processDocumentSync(options);
  });
}
