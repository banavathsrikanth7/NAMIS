import { Router } from "express";
import multer from "multer";
import { and, asc, desc, eq, ilike, inArray } from "drizzle-orm";
import { db } from "../../db/index.ts";
import {
  collectionDocuments,
  documentChunks,
  documents,
  knowledgeCollections,
  processingJobs,
} from "../../db/schema.ts";
import type { AuthRequest } from "../middleware/auth.ts";
import { createRateLimiter } from "../middleware/rateLimit.ts";
import {
  deleteRawFileFromDisk,
  enqueueDocumentProcessing,
  saveRawFileToDisk,
} from "../services/documents/processor.ts";
import {
  MAX_UPLOAD_SIZE_BYTES,
  validateUploadedFile,
} from "../services/documents/validation.ts";
import { retrieveRelevantChunks } from "../services/rag/ragService.ts";

export const documentsRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_SIZE_BYTES,
    files: 5,
  },
});

const uploadRateLimit = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 20,
  keyPrefix: "doc-upload",
});

documentsRouter.get("/", async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const search =
      typeof req.query.search === "string" ? req.query.search.trim() : "";
    const status =
      typeof req.query.status === "string" ? req.query.status.trim() : "";
    const collectionId = req.query.collectionId
      ? Number(req.query.collectionId)
      : null;

    const conditions = [eq(documents.userId, userId)];
    if (search) {
      conditions.push(ilike(documents.filename, `%${search}%`));
    }
    if (status && status !== "ALL") {
      conditions.push(eq(documents.status, status));
    }

    if (collectionId && Number.isInteger(collectionId)) {
      const [ownedCol] = await db
        .select({ id: knowledgeCollections.id })
        .from(knowledgeCollections)
        .where(
          and(
            eq(knowledgeCollections.id, collectionId),
            eq(knowledgeCollections.userId, userId)
          )
        )
        .limit(1);

      if (!ownedCol) {
        res.json([]);
        return;
      }

      const links = await db
        .select({ documentId: collectionDocuments.documentId })
        .from(collectionDocuments)
        .where(eq(collectionDocuments.collectionId, collectionId));

      const ids = links.map((l) => l.documentId);
      if (ids.length === 0) {
        res.json([]);
        return;
      }
      conditions.push(inArray(documents.id, ids));
    }

    const docs = await db
      .select({
        id: documents.id,
        filename: documents.filename,
        mimeType: documents.mimeType,
        fileSizeBytes: documents.fileSizeBytes,
        status: documents.status,
        errorMessage: documents.errorMessage,
        pageCount: documents.pageCount,
        chunkCount: documents.chunkCount,
        charCount: documents.charCount,
        ocrUsed: documents.ocrUsed,
        previewText: documents.previewText,
        createdAt: documents.createdAt,
        updatedAt: documents.updatedAt,
      })
      .from(documents)
      .where(and(...conditions))
      .orderBy(desc(documents.createdAt));

    const docIds = docs.map((d) => d.id);
    const [links, jobs] =
      docIds.length > 0
        ? await Promise.all([
            db
              .select()
              .from(collectionDocuments)
              .where(inArray(collectionDocuments.documentId, docIds)),
            db
              .select()
              .from(processingJobs)
              .where(
                and(
                  eq(processingJobs.userId, userId),
                  inArray(processingJobs.documentId, docIds)
                )
              )
              .orderBy(desc(processingJobs.createdAt)),
          ])
        : [[], []];

    const colMap = new Map<number, number[]>();
    for (const link of links) {
      const arr = colMap.get(link.documentId) ?? [];
      arr.push(link.collectionId);
      colMap.set(link.documentId, arr);
    }

    const latestJobMap = new Map<number, (typeof jobs)[number]>();
    for (const job of jobs) {
      if (!latestJobMap.has(job.documentId)) {
        latestJobMap.set(job.documentId, job);
      }
    }

    res.json(
      docs.map((doc) => ({
        ...doc,
        collectionIds: colMap.get(doc.id) ?? [],
        latestJob: latestJobMap.get(doc.id) ?? null,
      }))
    );
  } catch (error) {
    console.error("Failed to list documents:", error);
    res.status(500).json({ error: "Failed to load documents." });
  }
});

documentsRouter.post(
  "/upload",
  uploadRateLimit,
  upload.array("files", 5),
  async (req: AuthRequest, res) => {
    try {
      const userId = req.currentUser!.id;
      const uploadedFiles = (req.files as Express.Multer.File[]) ?? [];

      if (uploadedFiles.length === 0) {
        res.status(400).json({ error: "Please attach at least one document." });
        return;
      }

      const collectionIdRaw = req.body?.collectionId
        ? Number(req.body.collectionId)
        : null;
      let validCollectionId: number | null = null;
      if (collectionIdRaw && Number.isInteger(collectionIdRaw)) {
        const [ownedCol] = await db
          .select({ id: knowledgeCollections.id })
          .from(knowledgeCollections)
          .where(
            and(
              eq(knowledgeCollections.id, collectionIdRaw),
              eq(knowledgeCollections.userId, userId)
            )
          )
          .limit(1);
        if (ownedCol) validCollectionId = ownedCol.id;
      }

      const chunkSize = req.body?.chunkSize ? Number(req.body.chunkSize) : undefined;
      const chunkOverlap = req.body?.chunkOverlap
        ? Number(req.body.chunkOverlap)
        : undefined;

      const results: Array<{
        document?: typeof documents.$inferSelect;
        duplicate?: boolean;
        error?: string;
        filename: string;
      }> = [];

      for (const file of uploadedFiles) {
        try {
          const validated = validateUploadedFile({
            originalname: file.originalname,
            mimetype: file.mimetype,
            size: file.size,
            buffer: file.buffer,
          });

          // Deduplicate identical already-completed document per user
          const [existing] = await db
            .select()
            .from(documents)
            .where(
              and(
                eq(documents.userId, userId),
                eq(documents.contentHash, validated.contentHash),
                eq(documents.status, "COMPLETED")
              )
            )
            .limit(1);

          if (existing) {
            if (validCollectionId) {
              await db
                .insert(collectionDocuments)
                .values({
                  collectionId: validCollectionId,
                  documentId: existing.id,
                })
                .onConflictDoNothing();
            }
            results.push({
              document: existing,
              duplicate: true,
              filename: validated.safeFilename,
            });
            continue;
          }

          const [created] = await db
            .insert(documents)
            .values({
              userId,
              filename: validated.safeFilename,
              mimeType: validated.mimeType,
              fileSizeBytes: validated.sizeBytes,
              contentHash: validated.contentHash,
              status: "PENDING",
            })
            .returning();

          const storagePath = await saveRawFileToDisk(
            created.id,
            validated.safeFilename,
            file.buffer
          );

          await db
            .update(documents)
            .set({ storagePath })
            .where(eq(documents.id, created.id));

          if (validCollectionId) {
            await db
              .insert(collectionDocuments)
              .values({
                collectionId: validCollectionId,
                documentId: created.id,
              })
              .onConflictDoNothing();
          }

          enqueueDocumentProcessing({
            documentId: created.id,
            userId,
            buffer: file.buffer,
            chunkConfig: { chunkSize, chunkOverlap },
          });

          results.push({
            document: { ...created, storagePath },
            duplicate: false,
            filename: validated.safeFilename,
          });
        } catch (fileErr) {
          results.push({
            filename: file.originalname,
            error:
              fileErr instanceof Error ? fileErr.message : "Validation failed.",
          });
        }
      }

      const anySuccess = results.some((r) => Boolean(r.document));
      res.status(anySuccess ? 202 : 400).json({ results });
    } catch (error) {
      console.error("Document upload failed:", error);
      res.status(500).json({
        error:
          error instanceof Error ? error.message : "Failed to upload document.",
      });
    }
  }
);

documentsRouter.get("/:id", async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const documentId = Number(req.params.id);
    if (!Number.isInteger(documentId)) {
      res.status(400).json({ error: "Invalid document ID." });
      return;
    }

    const [doc] = await db
      .select()
      .from(documents)
      .where(and(eq(documents.id, documentId), eq(documents.userId, userId)))
      .limit(1);

    if (!doc) {
      res.status(404).json({ error: "Document not found." });
      return;
    }

    const [chunks, jobs] = await Promise.all([
      db
        .select({
          id: documentChunks.id,
          chunkIndex: documentChunks.chunkIndex,
          pageNumber: documentChunks.pageNumber,
          content: documentChunks.content,
          tokenEstimate: documentChunks.tokenEstimate,
          metadata: documentChunks.metadata,
        })
        .from(documentChunks)
        .where(
          and(
            eq(documentChunks.documentId, documentId),
            eq(documentChunks.userId, userId)
          )
        )
        .orderBy(asc(documentChunks.chunkIndex))
        .limit(100),
      db
        .select()
        .from(processingJobs)
        .where(
          and(
            eq(processingJobs.documentId, documentId),
            eq(processingJobs.userId, userId)
          )
        )
        .orderBy(desc(processingJobs.createdAt))
        .limit(10),
    ]);

    res.json({
      document: {
        id: doc.id,
        filename: doc.filename,
        mimeType: doc.mimeType,
        fileSizeBytes: doc.fileSizeBytes,
        status: doc.status,
        errorMessage: doc.errorMessage,
        pageCount: doc.pageCount,
        chunkCount: doc.chunkCount,
        charCount: doc.charCount,
        ocrUsed: doc.ocrUsed,
        previewText: doc.previewText,
        extractedText: doc.extractedText?.slice(0, 15000) ?? null,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
      },
      chunks,
      jobs,
    });
  } catch (error) {
    console.error("Failed to fetch document details:", error);
    res.status(500).json({ error: "Failed to fetch document details." });
  }
});

documentsRouter.post("/:id/reprocess", async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const documentId = Number(req.params.id);
    if (!Number.isInteger(documentId)) {
      res.status(400).json({ error: "Invalid document ID." });
      return;
    }

    const [doc] = await db
      .select()
      .from(documents)
      .where(and(eq(documents.id, documentId), eq(documents.userId, userId)))
      .limit(1);

    if (!doc) {
      res.status(404).json({ error: "Document not found." });
      return;
    }

    const chunkSize = req.body?.chunkSize ? Number(req.body.chunkSize) : undefined;
    const chunkOverlap = req.body?.chunkOverlap
      ? Number(req.body.chunkOverlap)
      : undefined;

    await db
      .update(documents)
      .set({ status: "PENDING", errorMessage: null, updatedAt: new Date() })
      .where(and(eq(documents.id, documentId), eq(documents.userId, userId)));

    enqueueDocumentProcessing({
      documentId,
      userId,
      chunkConfig: { chunkSize, chunkOverlap },
    });

    res.status(202).json({ queued: true, documentId });
  } catch (error) {
    console.error("Failed to reprocess document:", error);
    res.status(500).json({ error: "Failed to queue document reprocessing." });
  }
});

documentsRouter.delete("/:id", async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const documentId = Number(req.params.id);
    if (!Number.isInteger(documentId)) {
      res.status(400).json({ error: "Invalid document ID." });
      return;
    }

    const [deleted] = await db
      .delete(documents)
      .where(and(eq(documents.id, documentId), eq(documents.userId, userId)))
      .returning();

    if (!deleted) {
      res.status(404).json({ error: "Document not found." });
      return;
    }

    await deleteRawFileFromDisk(deleted.storagePath);
    res.json({ deleted: true, id: deleted.id });
  } catch (error) {
    console.error("Failed to delete document:", error);
    res.status(500).json({ error: "Failed to delete document." });
  }
});

documentsRouter.post("/inspect-retrieval", async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const query =
      typeof req.body?.query === "string" ? req.body.query.trim() : "";

    if (!query) {
      res.status(400).json({ error: "Query is required for retrieval inspection." });
      return;
    }

    const result = await retrieveRelevantChunks({
      userId,
      query,
      topK: typeof req.body?.topK === "number" ? req.body.topK : 5,
      minSimilarity:
        typeof req.body?.minSimilarity === "number" ? req.body.minSimilarity : 0.2,
      documentIds: Array.isArray(req.body?.documentIds)
        ? req.body.documentIds.map(Number).filter(Number.isInteger)
        : undefined,
      collectionId:
        typeof req.body?.collectionId === "number" ? req.body.collectionId : null,
    });

    res.json(result);
  } catch (error) {
    console.error("Retrieval inspection failed:", error);
    res.status(502).json({
      error:
        error instanceof Error
          ? error.message
          : "Semantic retrieval inspection failed.",
    });
  }
});
