import { Router } from "express";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "../../db/index.ts";
import {
  collectionDocuments,
  documents,
  knowledgeCollections,
} from "../../db/schema.ts";
import type { AuthRequest } from "../middleware/auth.ts";

export const collectionsRouter = Router();

collectionsRouter.get("/", async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const cols = await db
      .select()
      .from(knowledgeCollections)
      .where(eq(knowledgeCollections.userId, userId))
      .orderBy(desc(knowledgeCollections.updatedAt));

    const colIds = cols.map((c) => c.id);
    const links =
      colIds.length > 0
        ? await db
            .select()
            .from(collectionDocuments)
            .where(inArray(collectionDocuments.collectionId, colIds))
        : [];

    const docMap = new Map<number, number[]>();
    for (const link of links) {
      const list = docMap.get(link.collectionId) ?? [];
      list.push(link.documentId);
      docMap.set(link.collectionId, list);
    }

    res.json(
      cols.map((col) => {
        const documentIds = docMap.get(col.id) ?? [];
        return {
          ...col,
          documentIds,
          documentCount: documentIds.length,
        };
      })
    );
  } catch (error) {
    console.error("Failed to list collections:", error);
    res.status(500).json({ error: "Failed to load collections." });
  }
});

collectionsRouter.post("/", async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const name =
      typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 100) : "";
    const description =
      typeof req.body?.description === "string"
        ? req.body.description.trim().slice(0, 400)
        : null;

    if (!name) {
      res.status(400).json({ error: "Collection name is required." });
      return;
    }

    const [created] = await db
      .insert(knowledgeCollections)
      .values({ userId, name, description })
      .returning();

    res.status(201).json({ ...created, documentIds: [], documentCount: 0 });
  } catch (error) {
    console.error("Failed to create collection:", error);
    res.status(500).json({ error: "Failed to create collection." });
  }
});

collectionsRouter.patch("/:id", async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const collectionId = Number(req.params.id);
    if (!Number.isInteger(collectionId)) {
      res.status(400).json({ error: "Invalid collection ID." });
      return;
    }

    const updates: Partial<typeof knowledgeCollections.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (typeof req.body?.name === "string" && req.body.name.trim()) {
      updates.name = req.body.name.trim().slice(0, 100);
    }
    if (typeof req.body?.description === "string") {
      updates.description = req.body.description.trim().slice(0, 400);
    }

    const [updated] = await db
      .update(knowledgeCollections)
      .set(updates)
      .where(
        and(
          eq(knowledgeCollections.id, collectionId),
          eq(knowledgeCollections.userId, userId)
        )
      )
      .returning();

    if (!updated) {
      res.status(404).json({ error: "Collection not found." });
      return;
    }

    res.json(updated);
  } catch (error) {
    console.error("Failed to update collection:", error);
    res.status(500).json({ error: "Failed to update collection." });
  }
});

collectionsRouter.delete("/:id", async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const collectionId = Number(req.params.id);
    if (!Number.isInteger(collectionId)) {
      res.status(400).json({ error: "Invalid collection ID." });
      return;
    }

    const [deleted] = await db
      .delete(knowledgeCollections)
      .where(
        and(
          eq(knowledgeCollections.id, collectionId),
          eq(knowledgeCollections.userId, userId)
        )
      )
      .returning();

    if (!deleted) {
      res.status(404).json({ error: "Collection not found." });
      return;
    }

    res.json({ deleted: true, id: deleted.id });
  } catch (error) {
    console.error("Failed to delete collection:", error);
    res.status(500).json({ error: "Failed to delete collection." });
  }
});

collectionsRouter.post("/:id/documents", async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const collectionId = Number(req.params.id);
    const documentId = Number(req.body?.documentId);
    const action = req.body?.action === "remove" ? "remove" : "add";

    if (!Number.isInteger(collectionId) || !Number.isInteger(documentId)) {
      res
        .status(400)
        .json({ error: "Valid collectionId and documentId are required." });
      return;
    }

    const [[ownedCol], [ownedDoc]] = await Promise.all([
      db
        .select({ id: knowledgeCollections.id })
        .from(knowledgeCollections)
        .where(
          and(
            eq(knowledgeCollections.id, collectionId),
            eq(knowledgeCollections.userId, userId)
          )
        )
        .limit(1),
      db
        .select({ id: documents.id })
        .from(documents)
        .where(and(eq(documents.id, documentId), eq(documents.userId, userId)))
        .limit(1),
    ]);

    if (!ownedCol || !ownedDoc) {
      res.status(404).json({ error: "Collection or document not found." });
      return;
    }

    if (action === "remove") {
      await db
        .delete(collectionDocuments)
        .where(
          and(
            eq(collectionDocuments.collectionId, collectionId),
            eq(collectionDocuments.documentId, documentId)
          )
        );
    } else {
      await db
        .insert(collectionDocuments)
        .values({ collectionId, documentId })
        .onConflictDoNothing();
    }

    res.json({ ok: true, collectionId, documentId, action });
  } catch (error) {
    console.error("Failed to update collection membership:", error);
    res.status(500).json({ error: "Failed to update collection membership." });
  }
});
