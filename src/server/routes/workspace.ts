import { Router } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../../db/index.ts";
import {
  conversations,
  documentChunks,
  documents,
  knowledgeCollections,
  usageRecords,
  userMemories,
} from "../../db/schema.ts";
import { getUserPreferences, updateUserPreferences } from "../../db/users.ts";
import { getRuntimeCapabilities } from "../config/capabilities.ts";
import type { AuthRequest } from "../middleware/auth.ts";

export const workspaceRouter = Router();

workspaceRouter.post("/auth/sync-user", (req: AuthRequest, res) => {
  const user = req.currentUser!;
  res.json({
    message: "User synced",
    user_id: user.id,
    user,
  });
});

workspaceRouter.get("/profile", (req: AuthRequest, res) => {
  const user = req.currentUser!;
  res.json({
    id: user.id,
    uid: user.uid,
    email: user.email,
    name: user.name,
    photoUrl: user.photoUrl,
  });
});

workspaceRouter.get("/dashboard", async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;

    const [
      convCountRows,
      docStatsRows,
      chunkCountRows,
      colCountRows,
      recentConversations,
      recentDocuments,
      recentUsage,
    ] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(conversations)
        .where(eq(conversations.userId, userId)),
      db
        .select({
          total: sql<number>`count(*)::int`,
          completed: sql<number>`count(*) FILTER (WHERE ${documents.status} = 'COMPLETED')::int`,
          processing: sql<number>`count(*) FILTER (WHERE ${documents.status} IN ('PENDING', 'PROCESSING'))::int`,
        })
        .from(documents)
        .where(eq(documents.userId, userId)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(documentChunks)
        .where(eq(documentChunks.userId, userId)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(knowledgeCollections)
        .where(eq(knowledgeCollections.userId, userId)),
      db
        .select({
          id: conversations.id,
          title: conversations.title,
          folder: conversations.folder,
          isPinned: conversations.isPinned,
          provider: conversations.provider,
          language: conversations.language,
          updatedAt: conversations.updatedAt,
        })
        .from(conversations)
        .where(eq(conversations.userId, userId))
        .orderBy(desc(conversations.updatedAt))
        .limit(6),
      db
        .select({
          id: documents.id,
          filename: documents.filename,
          status: documents.status,
          pageCount: documents.pageCount,
          chunkCount: documents.chunkCount,
          fileSizeBytes: documents.fileSizeBytes,
          createdAt: documents.createdAt,
        })
        .from(documents)
        .where(eq(documents.userId, userId))
        .orderBy(desc(documents.createdAt))
        .limit(6),
      db
        .select({
          feature: usageRecords.feature,
          provider: usageRecords.provider,
          requests: sql<number>`count(*)::int`,
          avgLatencyMs: sql<number>`coalesce(avg(${usageRecords.latencyMs})::int, 0)`,
        })
        .from(usageRecords)
        .where(eq(usageRecords.userId, userId))
        .groupBy(usageRecords.feature, usageRecords.provider),
    ]);

    res.json({
      stats: {
        conversations: convCountRows[0]?.count ?? 0,
        documentsTotal: docStatsRows[0]?.total ?? 0,
        documentsCompleted: docStatsRows[0]?.completed ?? 0,
        documentsProcessing: docStatsRows[0]?.processing ?? 0,
        indexedChunks: chunkCountRows[0]?.count ?? 0,
        collections: colCountRows[0]?.count ?? 0,
      },
      recentConversations,
      recentDocuments,
      usageSummary: recentUsage,
      capabilities: getRuntimeCapabilities(),
    });
  } catch (error) {
    console.error("Failed to load dashboard:", error);
    res.status(500).json({ error: "Failed to load dashboard data." });
  }
});

workspaceRouter.get("/settings", async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const preferences = await getUserPreferences(userId);
    res.json({
      preferences,
      capabilities: getRuntimeCapabilities(),
    });
  } catch (error) {
    console.error("Failed to fetch settings:", error);
    res.status(500).json({ error: "Failed to load settings." });
  }
});

workspaceRouter.patch("/settings", async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const updates: Parameters<typeof updateUserPreferences>[1] = {};

    if (typeof req.body?.preferredLanguage === "string") {
      updates.preferredLanguage = req.body.preferredLanguage.trim();
    }
    if (
      req.body?.preferredProvider === "gemini" ||
      req.body?.preferredProvider === "sarvam"
    ) {
      updates.preferredProvider = req.body.preferredProvider;
    }
    if (typeof req.body?.preferredModel === "string") {
      updates.preferredModel = req.body.preferredModel.trim();
    }
    if (typeof req.body?.preferredVoice === "string") {
      updates.preferredVoice = req.body.preferredVoice.trim();
    }
    if (typeof req.body?.voiceAutoPlay === "boolean") {
      updates.voiceAutoPlay = req.body.voiceAutoPlay;
    }
    if (req.body?.theme === "light" || req.body?.theme === "dark") {
      updates.theme = req.body.theme;
    }
    if (typeof req.body?.systemPrompt === "string") {
      updates.systemPrompt = req.body.systemPrompt.trim().slice(0, 1500) || null;
    } else if (req.body?.systemPrompt === null) {
      updates.systemPrompt = null;
    }

    const updated = await updateUserPreferences(userId, updates);
    res.json({ preferences: updated });
  } catch (error) {
    console.error("Failed to update settings:", error);
    res.status(500).json({ error: "Failed to save settings." });
  }
});

workspaceRouter.get("/memories", async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const rows = await db
      .select()
      .from(userMemories)
      .where(eq(userMemories.userId, userId))
      .orderBy(desc(userMemories.createdAt));
    res.json(rows);
  } catch (error) {
    console.error("Failed to list memories:", error);
    res.status(500).json({ error: "Failed to load memories." });
  }
});

workspaceRouter.post("/memories", async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const content =
      typeof req.body?.content === "string"
        ? req.body.content.trim().slice(0, 500)
        : "";
    const category =
      typeof req.body?.category === "string" && req.body.category.trim()
        ? req.body.category.trim().slice(0, 40)
        : "preference";

    if (!content) {
      res.status(400).json({ error: "Memory content is required." });
      return;
    }

    const [created] = await db
      .insert(userMemories)
      .values({ userId, category, content })
      .returning();

    res.status(201).json(created);
  } catch (error) {
    console.error("Failed to create memory:", error);
    res.status(500).json({ error: "Failed to save memory." });
  }
});

workspaceRouter.delete("/memories/:id", async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const memoryId = Number(req.params.id);
    if (!Number.isInteger(memoryId)) {
      res.status(400).json({ error: "Invalid memory ID." });
      return;
    }

    const [deleted] = await db
      .delete(userMemories)
      .where(and(eq(userMemories.id, memoryId), eq(userMemories.userId, userId)))
      .returning();

    if (!deleted) {
      res.status(404).json({ error: "Memory not found." });
      return;
    }

    res.json({ deleted: true, id: deleted.id });
  } catch (error) {
    console.error("Failed to delete memory:", error);
    res.status(500).json({ error: "Failed to delete memory." });
  }
});
