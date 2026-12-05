import {
  resolveSarvamSttModel,
  resolveSarvamTtsModel,
} from "../../config/capabilities.ts";

const SARVAM_STT_URL = "https://api.sarvam.ai/speech-to-text";
const SARVAM_TTS_URL = "https://api.sarvam.ai/text-to-speech";
const SARVAM_TRANSLATE_URL = "https://api.sarvam.ai/translate";

function requireSarvamApiKey(): string {
  const key = process.env.SARVAM_API_KEY;
  if (!key) {
    throw new Error(
      "SARVAM_API_KEY is not configured on the server. Add SARVAM_API_KEY in Settings > Secrets to enable Sarvam Voice and Translation."
    );
  }
  return key;
}

export function splitTextSafely(text: string, maxChars: number): string[] {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];

  const chunks: string[] = [];
  let remaining = cleaned;

  while (remaining.length > maxChars) {
    const window = remaining.slice(0, maxChars);
    const splitAt = Math.max(
      window.lastIndexOf(". "),
      window.lastIndexOf("। "),
      window.lastIndexOf("? "),
      window.lastIndexOf("! "),
      window.lastIndexOf(", "),
      window.lastIndexOf(" ")
    );
    const cut = splitAt > Math.floor(maxChars * 0.4) ? splitAt + 1 : maxChars;
    chunks.push(remaining.slice(0, cut).trim());
    remaining = remaining.slice(cut).trim();
  }

  if (remaining.length > 0) {
    chunks.push(remaining);
  }
  return chunks;
}

export interface TranscribeOptions {
  buffer: Buffer;
  filename: string;
  mimeType: string;
  languageCode?: string;
  mode?: "transcribe" | "translate" | "verbatim" | "translit" | "codemix";
}

export interface TranscribeResult {
  transcript: string;
  languageCode: string;
  model: string;
  mode: string;
  latencyMs: number;
  requestId?: string;
}

export async function transcribeWithSarvam(
  options: TranscribeOptions
): Promise<TranscribeResult> {
  if (!options.buffer || options.buffer.length < 100) {
    throw new Error("Audio recording is empty or too short to transcribe.");
  }

  const apiKey = requireSarvamApiKey();
  const model = resolveSarvamSttModel();
  const mode = options.mode || "transcribe";
  const languageCode = options.languageCode || "unknown";
  const start = Date.now();

  const formData = new FormData();
  const blob = new Blob([new Uint8Array(options.buffer)], {
    type: options.mimeType || "audio/webm",
  });
  formData.append("file", blob, options.filename || "recording.webm");
  formData.append("model", model);
  formData.append("mode", mode);
  formData.append("language_code", languageCode);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 35000);

  try {
    const response = await fetch(SARVAM_STT_URL, {
      method: "POST",
      headers: {
        "api-subscription-key": apiKey,
      },
      body: formData,
      signal: controller.signal,
    });

    if (response.status === 429) {
      throw new Error(
        "Sarvam Speech-to-Text rate limit reached. Please wait a moment and try again."
      );
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      throw new Error(
        `Sarvam Speech-to-Text failed (${response.status}): ${errText.slice(0, 300) || response.statusText}`
      );
    }

    const data = (await response.json()) as {
      transcript?: string;
      language_code?: string;
      request_id?: string;
    };

    const transcript = (data.transcript ?? "").trim();
    if (!transcript) {
      throw new Error(
        "No speech was detected in the recording. Please speak clearly and try again."
      );
    }

    return {
      transcript,
      languageCode: data.language_code || languageCode,
      model,
      mode,
      latencyMs: Date.now() - start,
      requestId: data.request_id,
    };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("Sarvam Speech-to-Text timed out. Please try a shorter recording.");
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export interface SynthesizeOptions {
  text: string;
  languageCode: string;
  speaker?: string;
  model?: "bulbul:v4-flash" | "bulbul:v3";
  pace?: number;
}

export interface SynthesizeResult {
  audioChunks: string[];
  mimeType: string;
  model: string;
  speaker: string;
  languageCode: string;
  latencyMs: number;
}

export async function synthesizeWithSarvam(
  options: SynthesizeOptions
): Promise<SynthesizeResult> {
  const cleanText = options.text.replace(/[#*`>_]/g, " ").replace(/\s+/g, " ").trim();
  if (!cleanText) {
    throw new Error("Cannot synthesize empty text.");
  }

  const apiKey = requireSarvamApiKey();
  const model = resolveSarvamTtsModel(options.model);
  const speaker =
    options.speaker || (model === "bulbul:v3" ? "shubh" : "simran_en_customer");
  const pace = Math.max(0.5, Math.min(2.0, options.pace ?? 1.0));
  const start = Date.now();

  // Bulbul REST API supports up to 2,500 chars per request; chunk at 2,200 safely
  const segments = splitTextSafely(cleanText, 2200);
  const audioChunks: string[] = [];

  for (const segment of segments) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 35000);

    try {
      const response = await fetch(SARVAM_TTS_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "api-subscription-key": apiKey,
        },
        body: JSON.stringify({
          text: segment,
          model,
          language_code: options.languageCode || "en-IN",
          speaker,
          pace,
          output_audio_codec: "mp3",
          speech_sample_rate: 22050,
        }),
        signal: controller.signal,
      });

      if (response.status === 429) {
        throw new Error(
          "Sarvam Text-to-Speech rate limit reached. Please wait a moment and try again."
        );
      }

      if (!response.ok) {
        const errText = await response.text().catch(() => "");
        throw new Error(
          `Sarvam Text-to-Speech failed (${response.status}): ${errText.slice(0, 300) || response.statusText}`
        );
      }

      const data = (await response.json()) as { audios?: string[] };
      if (!data.audios || data.audios.length === 0) {
        throw new Error("Sarvam Text-to-Speech returned empty audio.");
      }
      audioChunks.push(...data.audios);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new Error("Sarvam Text-to-Speech timed out.");
      }
      throw err;
    } finally {
      clearTimeout(timeout);
    }
  }

  return {
    audioChunks,
    mimeType: "audio/mpeg",
    model,
    speaker,
    languageCode: options.languageCode || "en-IN",
    latencyMs: Date.now() - start,
  };
}

export interface TranslateOptions {
  input: string;
  sourceLanguageCode: string;
  targetLanguageCode: string;
  model?: "sarvam-translate:v1" | "mayura:v1";
}

export interface TranslateResult {
  translatedText: string;
  sourceLanguageCode: string;
  targetLanguageCode: string;
  model: string;
  latencyMs: number;
}

export async function translateWithSarvam(
  options: TranslateOptions
): Promise<TranslateResult> {
  const cleanInput = options.input.trim();
  if (!cleanInput) {
    throw new Error("Text to translate cannot be empty.");
  }

  const apiKey = requireSarvamApiKey();
  const model =
    options.model ||
    (process.env.SARVAM_TRANSLATE_MODEL as "sarvam-translate:v1" | "mayura:v1") ||
    "sarvam-translate:v1";
  const maxChunk = model === "mayura:v1" ? 900 : 1800;
  const start = Date.now();

  const segments = splitTextSafely(cleanInput, maxChunk);
  const translatedSegments: string[] = [];
  let detectedSource = options.sourceLanguageCode || "auto";

  for (const segment of segments) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);

    try {
      const response = await fetch(SARVAM_TRANSLATE_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "api-subscription-key": apiKey,
        },
        body: JSON.stringify({
          input: segment,
          source_language_code: options.sourceLanguageCode || "auto",
          target_language_code: options.targetLanguageCode,
          model,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => "");
        throw new Error(
          `Sarvam Translation failed (${response.status}): ${errText.slice(0, 300) || response.statusText}`
        );
      }

      const data = (await response.json()) as {
        translated_text?: string;
        source_language_code?: string;
      };
      translatedSegments.push((data.translated_text ?? "").trim());
      if (data.source_language_code) {
        detectedSource = data.source_language_code;
      }
    } finally {
      clearTimeout(timeout);
    }
  }

  return {
    translatedText: translatedSegments.join(" ").trim(),
    sourceLanguageCode: detectedSource,
    targetLanguageCode: options.targetLanguageCode,
    model,
    latencyMs: Date.now() - start,
  };
}
