import { afterEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import {
  getLLMProvider,
  listProvidersStatus,
  resolveProviderName,
} from "../src/server/services/llm/registry.ts";
import { SarvamProvider } from "../src/server/services/llm/sarvamProvider.ts";
import { GeminiProvider } from "../src/server/services/llm/geminiProvider.ts";
import {
  splitTextSafely,
  synthesizeWithSarvam,
  transcribeWithSarvam,
  translateWithSarvam,
} from "../src/server/services/voice/sarvamVoiceService.ts";
import { createRateLimiter } from "../src/server/middleware/rateLimit.ts";

describe("Modular LLM Provider Layer", () => {
  const originalSarvam = process.env.SARVAM_API_KEY;
  const originalGemini = process.env.GEMINI_API_KEY;

  afterEach(() => {
    if (originalSarvam === undefined) delete process.env.SARVAM_API_KEY;
    else process.env.SARVAM_API_KEY = originalSarvam;

    if (originalGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalGemini;

    vi.restoreAllMocks();
  });

  it("resolves Gemini and Sarvam providers cleanly via the registry", () => {
    expect(resolveProviderName("gemini")).toBe("gemini");
    expect(resolveProviderName("sarvam")).toBe("sarvam");
    expect(getLLMProvider("gemini").name).toBe("gemini");
    expect(getLLMProvider("sarvam").name).toBe("sarvam");

    const status = listProvidersStatus();
    expect(status.gemini.defaultModel).toContain("gemini");
    expect(status.sarvam.defaultModel).toContain("sarvam");
  });

  it("fails explicitly instead of returning fake output when API keys are missing", async () => {
    delete process.env.SARVAM_API_KEY;
    delete process.env.GEMINI_API_KEY;

    const sarvam = new SarvamProvider();
    const gemini = new GeminiProvider();

    expect(sarvam.isConfigured()).toBe(false);
    expect(gemini.isConfigured()).toBe(false);

    await expect(
      sarvam.generate({ messages: [{ role: "user", content: "Hello" }] })
    ).rejects.toThrow(/SARVAM_API_KEY is not configured/i);

    await expect(
      gemini.generate({ messages: [{ role: "user", content: "Hello" }] })
    ).rejects.toThrow(/GEMINI_API_KEY is not configured/i);
  });

  it("streams tokens from Sarvam OpenAI-compatible SSE chat endpoint", async () => {
    process.env.SARVAM_API_KEY = "test-sarvam-key";
    const encoder = new TextEncoder();
    const ssePayload = [
      'data: {"choices":[{"delta":{"content":"Namaste "}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"world!"}}]}\n\n',
      "data: [DONE]\n\n",
    ].join("");

    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(ssePayload));
        controller.close();
      },
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(stream, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      })
    );

    const tokens: string[] = [];
    const provider = new SarvamProvider();
    const result = await provider.generateStream(
      { messages: [{ role: "user", content: "Greet me" }] },
      { onToken: (t) => tokens.push(t) }
    );

    expect(tokens).toEqual(["Namaste ", "world!"]);
    expect(result.text).toBe("Namaste world!");
    expect(result.provider).toBe("sarvam");
  });
});

describe("Sarvam Voice (STT / TTS / Translate) Safety & Chunking", () => {
  const originalSarvam = process.env.SARVAM_API_KEY;

  afterEach(() => {
    if (originalSarvam === undefined) delete process.env.SARVAM_API_KEY;
    else process.env.SARVAM_API_KEY = originalSarvam;
    vi.restoreAllMocks();
  });

  it("splits long multilingual text safely within maxChars at sentence boundaries", () => {
    const longHindi = Array.from(
      { length: 40 },
      (_, i) => `यह वाक्य संख्या ${i + 1} है जो सुरक्षित विभाजन की जांच करता है।`
    ).join(" ");

    const chunks = splitTextSafely(longHindi, 300);
    expect(chunks.length).toBeGreaterThan(4);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(300);
      expect(chunk.length).toBeGreaterThan(0);
    }
  });

  it("rejects empty or too-short audio buffers before calling Sarvam STT", async () => {
    process.env.SARVAM_API_KEY = "test-key";
    await expect(
      transcribeWithSarvam({
        buffer: Buffer.from("tiny"),
        filename: "empty.webm",
        mimeType: "audio/webm",
      })
    ).rejects.toThrow(/empty or too short/i);
  });

  it("handles Sarvam STT rate limits and empty transcripts cleanly", async () => {
    process.env.SARVAM_API_KEY = "test-key";
    const validAudio = Buffer.alloc(1024, 1);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("Too Many Requests", { status: 429 })
    );
    await expect(
      transcribeWithSarvam({
        buffer: validAudio,
        filename: "clip.webm",
        mimeType: "audio/webm",
      })
    ).rejects.toThrow(/rate limit/i);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ transcript: "   ", language_code: "en-IN" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    await expect(
      transcribeWithSarvam({
        buffer: validAudio,
        filename: "silence.webm",
        mimeType: "audio/webm",
      })
    ).rejects.toThrow(/No speech was detected/i);
  });

  it("chunks long TTS input across multiple Bulbul API requests and returns all audio segments", async () => {
    process.env.SARVAM_API_KEY = "test-key";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      new Response(JSON.stringify({ audios: ["BASE64_MP3_SEGMENT"] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    const longText = "This is a detailed explanation of retrieval augmented generation. ".repeat(60);
    const result = await synthesizeWithSarvam({
      text: longText,
      languageCode: "en-IN",
      model: "bulbul:v4-flash",
      speaker: "simran_en_customer",
    });

    expect(fetchSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(result.audioChunks.length).toBe(fetchSpy.mock.calls.length);
    expect(result.mimeType).toBe("audio/mpeg");
  });

  it("translates text via Sarvam Translate API and preserves detected source language", async () => {
    process.env.SARVAM_API_KEY = "test-key";
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          translated_text: "నమస్కారం, నేను నామి.",
          source_language_code: "en-IN",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const result = await translateWithSarvam({
      input: "Hello, I am Nami.",
      sourceLanguageCode: "auto",
      targetLanguageCode: "te-IN",
    });

    expect(result.translatedText).toBe("నమస్కారం, నేను నామి.");
    expect(result.sourceLanguageCode).toBe("en-IN");
    expect(result.targetLanguageCode).toBe("te-IN");
  });
});

describe("Per-User Rate Limiter Middleware", () => {
  it("enforces maxRequests within window and responds with 429 and Retry-After", () => {
    const limiter = createRateLimiter({
      windowMs: 60_000,
      maxRequests: 2,
      keyPrefix: "test-limiter",
    });

    const req = { currentUser: { id: 42 }, ip: "127.0.0.1" } as unknown as Request;
    let statusCode = 200;
    let retryAfterHeader = "";
    const res = {
      setHeader: (name: string, val: string) => {
        if (name === "Retry-After") retryAfterHeader = val;
      },
      status: (code: number) => {
        statusCode = code;
        return res;
      },
      json: () => res,
    } as unknown as Response;

    let passed = 0;
    const next = () => {
      passed += 1;
    };

    limiter(req, res, next);
    limiter(req, res, next);
    limiter(req, res, next);

    expect(passed).toBe(2);
    expect(statusCode).toBe(429);
    expect(Number(retryAfterHeader)).toBeGreaterThan(0);
  });
});
