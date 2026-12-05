import { GeminiProvider } from "./geminiProvider.ts";
import { SarvamProvider } from "./sarvamProvider.ts";
import type { LLMProvider, LLMProviderName } from "./types.ts";

const providers: Record<LLMProviderName, LLMProvider> = {
  gemini: new GeminiProvider(),
  sarvam: new SarvamProvider(),
};

export function resolveProviderName(requested?: string | null): LLMProviderName {
  if (requested === "sarvam") return "sarvam";
  if (requested === "gemini") return "gemini";
  const envDefault = process.env.DEFAULT_LLM_PROVIDER;
  return envDefault === "sarvam" ? "sarvam" : "gemini";
}

export function getLLMProvider(requested?: string | null): LLMProvider {
  const name = resolveProviderName(requested);
  return providers[name];
}

export function listProvidersStatus() {
  return {
    gemini: {
      configured: providers.gemini.isConfigured(),
      defaultModel: providers.gemini.defaultModel,
    },
    sarvam: {
      configured: providers.sarvam.isConfigured(),
      defaultModel: providers.sarvam.defaultModel,
    },
  };
}
