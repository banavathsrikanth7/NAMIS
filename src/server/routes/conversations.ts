import { Router } from "express";
import { and, asc, desc, eq, ilike, sql } from "drizzle-orm";
import { db } from "../../db/index.ts";
import {
  conversations,
  conversationSummaries,
  knowledgeCollections,
  messages,
} from "../../db/schema.ts";
import type { AuthRequest } from "../middleware/auth.ts";
import { maybeUpdateConversationSummary } from "../services/memory/memoryService.ts";

export const conversationsRouter = Router();

conversationsRouter.get("/", async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const search =
      typeof req.query.search === "string" ? req.query.search.trim() : "";
    const folder =
      typeof req.query.folder === "string" ? req.query.folder.trim() : "";

    const conditions = [eq(conversations.userId, userId)];
    if (search) {
      conditions.push(ilike(conversations.title, `%${search}%`));
    }
    if (folder && folder !== "All") {
      conditions.push(eq(conversations.folder, folder));
    }

    const rows = await db
      .select({
        id: conversations.id,
        title: conversations.title,
        folder: conversations.folder,
        isPinned: conversations.isPinned,
        provider: conversations.provider,
        language: conversations.language,
        collectionId: conversations.collectionId,
        createdAt: conversations.createdAt,
        updatedAt: conversations.updatedAt,
        messageCount: sql<number>`(SELECT count(*)::int FROM messages WHERE messages.conversation_id = ${conversations.id})`,
      })
      .from(conversations)
      .where(and(...conditions))
      .orderBy(desc(conversations.isPinned), desc(conversations.updatedAt));

    res.json(rows);
  } catch (error) {
    console.error("Failed to list conversations:", error);
    res.status(500).json({ error: "Failed to load conversations." });
  }
});

// Legacy alias preserved for backward compatibility
conversationsRouter.get("/my-chats", async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const rows = await db
      .select()
      .from(conversations)
      .where(eq(conversations.userId, userId))
      .orderBy(desc(conversations.updatedAt));
    res.json(rows);
  } catch (error) {
    console.error("Failed to fetch my-chats:", error);
    res.status(500).json({ error: "Failed to load chat history." });
  }
});

const createHandler = async (req: AuthRequest, res: import("express").Response) => {
  try {
    const userId = req.currentUser!.id;
    const title =
      typeof req.body?.title === "string" && req.body.title.trim()
        ? req.body.title.trim().slice(0, 120)
        : "New Chat";
    const folder =
      typeof req.body?.folder === "string" && req.body.folder.trim()
        ? req.body.folder.trim().slice(0, 60)
        : "General";
    const provider =
      req.body?.provider === "sarvam" ? "sarvam" : "gemini";
    const language =
      typeof req.body?.language === "string" && req.body.language.trim()
        ? req.body.language.trim()
        : "en-IN";

    let collectionId: number | null = null;
    if (req.body?.collectionId) {
      const parsedId = Number(req.body.collectionId);
      if (Number.isInteger(parsedId)) {
        const [ownedCol] = await db
          .select({ id: knowledgeCollections.id })
          .from(knowledgeCollections)
          .where(
            and(
              eq(knowledgeCollections.id, parsedId),
              eq(knowledgeCollections.userId, userId)
            )
          )
          .limit(1);
        if (ownedCol) collectionId = ownedCol.id;
      }
    }

    const [created] = await db
      .insert(conversations)
      .values({
        userId,
        title,
        folder,
        provider,
        language,
        collectionId,
      })
      .returning();

    res.status(201).json({
      ...created,
      conversation_id: created.id,
      message: "Conversation created",
    });
  } catch (error) {
    console.error("Failed to create conversation:", error);
    res.status(500).json({ error: "Failed to create conversation." });
  }
};

conversationsRouter.post("/", createHandler);
conversationsRouter.post("/create", createHandler);

conversationsRouter.get("/:id", async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const conversationId = Number(req.params.id);
    if (!Number.isInteger(conversationId)) {
      res.status(400).json({ error: "Invalid conversation ID." });
      return;
    }

    const [conv] = await db
      .select()
      .from(conversations)
      .where(
        and(eq(conversations.id, conversationId), eq(conversations.userId, userId))
      )
      .limit(1);

    if (!conv) {
      res.status(404).json({ error: "Conversation not found." });
      return;
    }

    const [threadMessages, summaryRows] = await Promise.all([
      db
        .select()
        .from(messages)
        .where(eq(messages.conversationId, conversationId))
        .orderBy(asc(messages.createdAt)),
      db
        .select()
        .from(conversationSummaries)
        .where(
          and(
            eq(conversationSummaries.conversationId, conversationId),
            eq(conversationSummaries.userId, userId)
          )
        )
        .limit(1),
    ]);

    res.json({
      conversation: conv,
      messages: threadMessages,
      summary: summaryRows[0]?.summary ?? null,
    });
  } catch (error) {
    console.error("Failed to load conversation:", error);
    res.status(500).json({ error: "Failed to load conversation." });
  }
});

conversationsRouter.patch("/:id", async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const conversationId = Number(req.params.id);
    if (!Number.isInteger(conversationId)) {
      res.status(400).json({ error: "Invalid conversation ID." });
      return;
    }

    const updates: Partial<typeof conversations.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (typeof req.body?.title === "string" && req.body.title.trim()) {
      updates.title = req.body.title.trim().slice(0, 120);
    }
    if (typeof req.body?.folder === "string" && req.body.folder.trim()) {
      updates.folder = req.body.folder.trim().slice(0, 60);
    }
    if (typeof req.body?.isPinned === "boolean") {
      updates.isPinned = req.body.isPinned;
    }
    if (req.body?.provider === "gemini" || req.body?.provider === "sarvam") {
      updates.provider = req.body.provider;
    }
    if (typeof req.body?.language === "string" && req.body.language.trim()) {
      updates.language = req.body.language.trim();
    }
    if (req.body?.collectionId === null) {
      updates.collectionId = null;
    } else if (typeof req.body?.collectionId === "number") {
      const [ownedCol] = await db
        .select({ id: knowledgeCollections.id })
        .from(knowledgeCollections)
        .where(
          and(
            eq(knowledgeCollections.id, req.body.collectionId),
            eq(knowledgeCollections.userId, userId)
          )
        )
        .limit(1);
      if (ownedCol) {
        updates.collectionId = ownedCol.id;
      }
    }

    const [updated] = await db
      .update(conversations)
      .set(updates)
      .where(
        and(eq(conversations.id, conversationId), eq(conversations.userId, userId))
      )
      .returning();

    if (!updated) {
      res.status(404).json({ error: "Conversation not found." });
      return;
    }

    res.json(updated);
  } catch (error) {
    console.error("Failed to update conversation:", error);
    res.status(500).json({ error: "Failed to update conversation." });
  }
});

conversationsRouter.delete("/:id", async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const conversationId = Number(req.params.id);
    if (!Number.isInteger(conversationId)) {
      res.status(400).json({ error: "Invalid conversation ID." });
      return;
    }

    const [deleted] = await db
      .delete(conversations)
      .where(
        and(eq(conversations.id, conversationId), eq(conversations.userId, userId))
      )
      .returning();

    if (!deleted) {
      res.status(404).json({ error: "Conversation not found." });
      return;
    }

    res.json({ deleted: true, id: deleted.id });
  } catch (error) {
    console.error("Failed to delete conversation:", error);
    res.status(500).json({ error: "Failed to delete conversation." });
  }
});

conversationsRouter.post("/:id/summarize", async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const conversationId = Number(req.params.id);
    if (!Number.isInteger(conversationId)) {
      res.status(400).json({ error: "Invalid conversation ID." });
      return;
    }

    const [conv] = await db
      .select()
      .from(conversations)
      .where(
        and(eq(conversations.id, conversationId), eq(conversations.userId, userId))
      )
      .limit(1);

    if (!conv) {
      res.status(404).json({ error: "Conversation not found." });
      return;
    }

    await maybeUpdateConversationSummary({
      userId,
      conversationId,
      providerName: conv.provider,
    });

    const [summaryRow] = await db
      .select()
      .from(conversationSummaries)
      .where(
        and(
          eq(conversationSummaries.conversationId, conversationId),
          eq(conversationSummaries.userId, userId)
        )
      )
      .limit(1);

    res.json({ summary: summaryRow?.summary ?? null });
  } catch (error) {
    console.error("Failed to summarize conversation:", error);
    res.status(500).json({ error: "Failed to summarize conversation." });
  }
});
