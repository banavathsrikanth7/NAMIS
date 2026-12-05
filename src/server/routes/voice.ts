import { Router } from "express";
import multer from "multer";
import { desc, eq } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { usageRecords, voiceSessions } from "../../db/schema.ts";
import { getRuntimeCapabilities } from "../config/capabilities.ts";
import type { AuthRequest } from "../middleware/auth.ts";
import { createRateLimiter } from "../middleware/rateLimit.ts";
import {
  synthesizeWithSarvam,
  transcribeWithSarvam,
  translateWithSarvam,
} from "../services/voice/sarvamVoiceService.ts";

export const voiceRouter = Router();

const audioUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB audio cap
    files: 1,
  },
});

const voiceRateLimit = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 25,
  keyPrefix: "voice",
});

voiceRouter.get("/capabilities", (_req, res) => {
  res.json(getRuntimeCapabilities());
});

voiceRouter.post(
  "/stt",
  voiceRateLimit,
  audioUpload.single("audio"),
  async (req: AuthRequest, res) => {
    try {
      const userId = req.currentUser!.id;
      const file = req.file;
      if (!file || !file.buffer || file.buffer.length === 0) {
        res.status(400).json({ error: "No audio recording received." });
        return;
      }

      const mode = req.body?.mode || "transcribe";
      const languageCode = req.body?.languageCode || "unknown";

      const result = await transcribeWithSarvam({
        buffer: file.buffer,
        filename: file.originalname || "recording.webm",
        mimeType: file.mimetype || "audio/webm",
        languageCode,
        mode,
      });

      await Promise.all([
        db.insert(voiceSessions).values({
          userId,
          direction: "stt",
          provider: "sarvam",
          model: result.model,
          languageCode: result.languageCode,
          transcriptOrText: result.transcript.slice(0, 2000),
          latencyMs: result.latencyMs,
        }),
        db.insert(usageRecords).values({
          userId,
          feature: "stt",
          provider: "sarvam",
          model: result.model,
          inputUnits: file.size,
          outputUnits: result.transcript.length,
          latencyMs: result.latencyMs,
        }),
      ]);

      res.json(result);
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "Speech-to-text failed.";
      const status = msg.includes("rate limit")
        ? 429
        : msg.includes("not configured")
        ? 503
        : msg.includes("empty") || msg.includes("No speech")
        ? 422
        : 502;
      res.status(status).json({ error: msg });
    }
  }
);

voiceRouter.post("/tts", voiceRateLimit, async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (!text) {
      res.status(400).json({ error: "Text is required for speech synthesis." });
      return;
    }

    const result = await synthesizeWithSarvam({
      text,
      languageCode: req.body?.languageCode || "en-IN",
      speaker: req.body?.speaker,
      model: req.body?.model,
      pace: typeof req.body?.pace === "number" ? req.body.pace : 1.0,
    });

    await Promise.all([
      db.insert(voiceSessions).values({
        userId,
        direction: "tts",
        provider: "sarvam",
        model: result.model,
        languageCode: result.languageCode,
        transcriptOrText: text.slice(0, 1000),
        latencyMs: result.latencyMs,
      }),
      db.insert(usageRecords).values({
        userId,
        feature: "tts",
        provider: "sarvam",
        model: result.model,
        inputUnits: text.length,
        outputUnits: result.audioChunks.length,
        latencyMs: result.latencyMs,
      }),
    ]);

    res.json(result);
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "Text-to-speech failed.";
    const status = msg.includes("rate limit")
      ? 429
      : msg.includes("not configured")
      ? 503
      : 502;
    res.status(status).json({ error: msg });
  }
});

voiceRouter.post("/translate", voiceRateLimit, async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const input =
      typeof req.body?.input === "string" ? req.body.input.trim() : "";
    const targetLanguageCode =
      typeof req.body?.targetLanguageCode === "string"
        ? req.body.targetLanguageCode.trim()
        : "";

    if (!input || !targetLanguageCode) {
      res
        .status(400)
        .json({ error: "input and targetLanguageCode are required." });
      return;
    }

    const result = await translateWithSarvam({
      input,
      sourceLanguageCode: req.body?.sourceLanguageCode || "auto",
      targetLanguageCode,
      model: req.body?.model,
    });

    await Promise.all([
      db.insert(voiceSessions).values({
        userId,
        direction: "translate",
        provider: "sarvam",
        model: result.model,
        languageCode: `${result.sourceLanguageCode}->${result.targetLanguageCode}`,
        transcriptOrText: result.translatedText.slice(0, 1500),
        latencyMs: result.latencyMs,
      }),
      db.insert(usageRecords).values({
        userId,
        feature: "translate",
        provider: "sarvam",
        model: result.model,
        inputUnits: input.length,
        outputUnits: result.translatedText.length,
        latencyMs: result.latencyMs,
      }),
    ]);

    res.json(result);
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Translation failed.";
    const status = msg.includes("not configured") ? 503 : 502;
    res.status(status).json({ error: msg });
  }
});

voiceRouter.get("/sessions", async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const sessions = await db
      .select()
      .from(voiceSessions)
      .where(eq(voiceSessions.userId, userId))
      .orderBy(desc(voiceSessions.createdAt))
      .limit(25);
    res.json(sessions);
  } catch (error) {
    console.error("Failed to fetch voice sessions:", error);
    res.status(500).json({ error: "Failed to load voice sessions." });
  }
});
