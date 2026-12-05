export type LLMProviderName = "gemini" | "sarvam";

export interface ChatTurn {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface GenerateOptions {
  messages: ChatTurn[];
  systemInstruction?: string;
  model?: string;
  jsonMode?: boolean;
  signal?: AbortSignal;
}

export interface GenerateResult {
  text: string;
  provider: LLMProviderName;
  model: string;
  tokensUsed: number | null;
  latencyMs: number;
}

export interface StreamCallbacks {
  onToken: (delta: string) => void;
}

export interface LLMProvider {
  readonly name: LLMProviderName;
  readonly defaultModel: string;
  isConfigured(): boolean;
  generate(options: GenerateOptions): Promise<GenerateResult>;
  generateStream(
    options: GenerateOptions,
    callbacks: StreamCallbacks
  ): Promise<GenerateResult>;
}
