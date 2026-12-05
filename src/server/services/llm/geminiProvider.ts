import { GoogleGenAI } from "@google/genai";
import type {
  GenerateOptions,
  GenerateResult,
  LLMProvider,
  StreamCallbacks,
} from "./types.ts";

export function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured. Please check Settings > Secrets."
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes("503") || msg.includes("500") || msg.includes("ECONNRESET");
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }
  throw lastError;
}

export class GeminiProvider implements LLMProvider {
  readonly name = "gemini" as const;
  readonly defaultModel = process.env.GEMINI_CHAT_MODEL || "gemini-4-hydrogen";

  isConfigured(): boolean {
    return Boolean(process.env.GEMINI_API_KEY);
  }

  private buildContents(options: GenerateOptions) {
    return options.messages
      .filter((m) => m.role !== "system" && m.content.trim().length > 0)
      .map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      }));
  }

  async generate(options: GenerateOptions): Promise<GenerateResult> {
    const start = Date.now();
    const model = options.model || this.defaultModel;
    const ai = createGeminiClient();
    const contents = this.buildContents(options);

    const response = await withRetry(() =>
      ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction: options.systemInstruction,
          ...(options.jsonMode ? { responseMimeType: "application/json" } : {}),
        },
      })
    );

    const latencyMs = Date.now() - start;
    const tokensUsed = response.usageMetadata?.totalTokenCount ?? null;

    return {
      text: response.text ?? "",
      provider: this.name,
      model,
      tokensUsed,
      latencyMs,
    };
  }

  async generateStream(
    options: GenerateOptions,
    callbacks: StreamCallbacks
  ): Promise<GenerateResult> {
    const start = Date.now();
    const model = options.model || this.defaultModel;
    const ai = createGeminiClient();
    const contents = this.buildContents(options);

    const stream = await ai.models.generateContentStream({
      model,
      contents,
      config: {
        systemInstruction: options.systemInstruction,
        ...(options.jsonMode ? { responseMimeType: "application/json" } : {}),
      },
    });

    let fullText = "";
    let tokensUsed: number | null = null;

    for await (const chunk of stream) {
      if (options.signal?.aborted) {
        break;
      }
      const delta = chunk.text ?? "";
      if (delta) {
        fullText += delta;
        callbacks.onToken(delta);
      }
      if (chunk.usageMetadata?.totalTokenCount) {
        tokensUsed = chunk.usageMetadata.totalTokenCount;
      }
    }

    return {
      text: fullText,
      provider: this.name,
      model,
      tokensUsed,
      latencyMs: Date.now() - start,
    };
  }
}
