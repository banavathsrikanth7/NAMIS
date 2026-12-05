import type {
  GenerateOptions,
  GenerateResult,
  LLMProvider,
  StreamCallbacks,
} from "./types.ts";

const SARVAM_CHAT_ENDPOINT = "https://api.sarvam.ai/v1/chat/completions";

export class SarvamProvider implements LLMProvider {
  readonly name = "sarvam" as const;
  readonly defaultModel = process.env.SARVAM_LLM_MODEL || "sarvam-105b";

  isConfigured(): boolean {
    return Boolean(process.env.SARVAM_API_KEY);
  }

  private getApiKey(): string {
    const apiKey = process.env.SARVAM_API_KEY;
    if (!apiKey) {
      throw new Error(
        "SARVAM_API_KEY is not configured on the server. Add SARVAM_API_KEY in Settings > Secrets to use Sarvam models."
      );
    }
    return apiKey;
  }

  private buildMessages(options: GenerateOptions) {
    const out: Array<{ role: "system" | "user" | "assistant"; content: string }> =
      [];
    if (options.systemInstruction) {
      out.push({ role: "system", content: options.systemInstruction });
    }
    for (const msg of options.messages) {
      if (msg.content.trim().length > 0) {
        out.push({ role: msg.role, content: msg.content });
      }
    }
    return out;
  }

  async generate(options: GenerateOptions): Promise<GenerateResult> {
    const start = Date.now();
    const apiKey = this.getApiKey();
    const model = options.model || this.defaultModel;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45000);

    try {
      const response = await fetch(SARVAM_CHAT_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "api-subscription-key": apiKey,
        },
        body: JSON.stringify({
          model,
          messages: this.buildMessages(options),
          stream: false,
          ...(options.jsonMode
            ? { response_format: { type: "json_object" } }
            : {}),
        }),
        signal: options.signal ?? controller.signal,
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => "");
        throw new Error(
          `Sarvam LLM request failed (${response.status}): ${errBody.slice(0, 300) || response.statusText}`
        );
      }

      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { total_tokens?: number };
      };

      const text = data.choices?.[0]?.message?.content ?? "";
      return {
        text,
        provider: this.name,
        model,
        tokensUsed: data.usage?.total_tokens ?? null,
        latencyMs: Date.now() - start,
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  async generateStream(
    options: GenerateOptions,
    callbacks: StreamCallbacks
  ): Promise<GenerateResult> {
    const start = Date.now();
    const apiKey = this.getApiKey();
    const model = options.model || this.defaultModel;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);

    try {
      const response = await fetch(SARVAM_CHAT_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "api-subscription-key": apiKey,
        },
        body: JSON.stringify({
          model,
          messages: this.buildMessages(options),
          stream: true,
        }),
        signal: options.signal ?? controller.signal,
      });

      if (!response.ok || !response.body) {
        const errBody = await response.text().catch(() => "");
        throw new Error(
          `Sarvam streaming request failed (${response.status}): ${errBody.slice(0, 300) || response.statusText}`
        );
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let fullText = "";
      let tokensUsed: number | null = null;

      while (true) {
        if (options.signal?.aborted) {
          await reader.cancel();
          break;
        }
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          try {
            const parsed = JSON.parse(payload) as {
              choices?: Array<{ delta?: { content?: string } }>;
              usage?: { total_tokens?: number };
            };
            const delta = parsed.choices?.[0]?.delta?.content ?? "";
            if (delta) {
              fullText += delta;
              callbacks.onToken(delta);
            }
            if (parsed.usage?.total_tokens) {
              tokensUsed = parsed.usage.total_tokens;
            }
          } catch {
            // Skip partial or keep-alive frames
          }
        }
      }

      return {
        text: fullText,
        provider: this.name,
        model,
        tokensUsed,
        latencyMs: Date.now() - start,
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}
