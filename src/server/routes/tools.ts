import { Router } from "express";
import type { AuthRequest } from "../middleware/auth.ts";
import { createRateLimiter } from "../middleware/rateLimit.ts";
import {
  runDocumentTool,
  type DocumentToolType,
} from "../services/tools/documentToolsService.ts";

export const toolsRouter = Router();

const ALLOWED_TOOLS = new Set<DocumentToolType>([
  "summarize",
  "explain_beginner",
  "extract_facts",
  "generate_faqs",
  "generate_quiz",
  "generate_flashcards",
  "study_notes",
  "compare_documents",
]);

const toolRateLimit = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 20,
  keyPrefix: "ai-tools",
});

toolsRouter.post("/run", toolRateLimit, async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const tool = req.body?.tool as DocumentToolType;

    if (!ALLOWED_TOOLS.has(tool)) {
      res.status(400).json({ error: `Unsupported tool "${String(tool)}".` });
      return;
    }

    const documentIds = Array.isArray(req.body?.documentIds)
      ? req.body.documentIds.map(Number).filter(Number.isInteger)
      : [];

    const result = await runDocumentTool({
      userId,
      tool,
      documentIds,
      providerName: req.body?.provider,
      model: req.body?.model,
      languageCode: req.body?.languageCode,
      focusPrompt:
        typeof req.body?.focusPrompt === "string"
          ? req.body.focusPrompt.slice(0, 400)
          : undefined,
    });

    res.json(result);
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Tool execution failed.";
    const status = msg.includes("not found") || msg.includes("access denied")
      ? 404
      : msg.includes("Select") || msg.includes("Only completed")
      ? 400
      : 502;
    res.status(status).json({ error: msg });
  }
});
