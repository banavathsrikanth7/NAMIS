export interface LanguageCapability {
  code: string;
  name: string;
  nativeName: string;
  sttSupported: boolean;
  ttsSupported: boolean;
  translateSarvamV1: boolean;
  translateMayura: boolean;
  defaultSpeakerV4: string;
  defaultSpeakerV3: string;
}

export interface VoiceOption {
  id: string;
  label: string;
  model: "bulbul:v4-flash" | "bulbul:v3";
  style: string;
}

export const SUPPORTED_LANGUAGES: LanguageCapability[] = [
  {
    code: "en-IN",
    name: "English (India)",
    nativeName: "English",
    sttSupported: true,
    ttsSupported: true,
    translateSarvamV1: true,
    translateMayura: true,
    defaultSpeakerV4: "simran_en_customer",
    defaultSpeakerV3: "simran",
  },
  {
    code: "te-IN",
    name: "Telugu",
    nativeName: "తెలుగు",
    sttSupported: true,
    ttsSupported: true,
    translateSarvamV1: true,
    translateMayura: true,
    defaultSpeakerV4: "simran_en_customer",
    defaultSpeakerV3: "ritu",
  },
  {
    code: "hi-IN",
    name: "Hindi",
    nativeName: "हिन्दी",
    sttSupported: true,
    ttsSupported: true,
    translateSarvamV1: true,
    translateMayura: true,
    defaultSpeakerV4: "shubh_enhi_ads",
    defaultSpeakerV3: "shubh",
  },
  {
    code: "ta-IN",
    name: "Tamil",
    nativeName: "தமிழ்",
    sttSupported: true,
    ttsSupported: true,
    translateSarvamV1: true,
    translateMayura: true,
    defaultSpeakerV4: "simran_en_customer",
    defaultSpeakerV3: "ritu",
  },
  {
    code: "kn-IN",
    name: "Kannada",
    nativeName: "ಕನ್ನಡ",
    sttSupported: true,
    ttsSupported: true,
    translateSarvamV1: true,
    translateMayura: true,
    defaultSpeakerV4: "simran_en_customer",
    defaultSpeakerV3: "ritu",
  },
  {
    code: "ml-IN",
    name: "Malayalam",
    nativeName: "മലയാളം",
    sttSupported: true,
    ttsSupported: true,
    translateSarvamV1: true,
    translateMayura: true,
    defaultSpeakerV4: "simran_en_customer",
    defaultSpeakerV3: "ritu",
  },
  {
    code: "bn-IN",
    name: "Bengali",
    nativeName: "বাংলা",
    sttSupported: true,
    ttsSupported: true,
    translateSarvamV1: true,
    translateMayura: true,
    defaultSpeakerV4: "shubh_enhi_ads",
    defaultSpeakerV3: "shubh",
  },
  {
    code: "mr-IN",
    name: "Marathi",
    nativeName: "मराठी",
    sttSupported: true,
    ttsSupported: true,
    translateSarvamV1: true,
    translateMayura: true,
    defaultSpeakerV4: "shubh_enhi_ads",
    defaultSpeakerV3: "shubh",
  },
];

export const SARVAM_VOICES: VoiceOption[] = [
  {
    id: "simran_en_customer",
    label: "Simran (Clear Assistant)",
    model: "bulbul:v4-flash",
    style: "Warm, articulate customer & knowledge assistant",
  },
  {
    id: "shubh_enhi_ads",
    label: "Shubh (Bilingual Dynamic)",
    model: "bulbul:v4-flash",
    style: "Expressive bilingual Indian English & Hindi",
  },
  {
    id: "ishita_hi_devotional",
    label: "Ishita (Calm Narrative)",
    model: "bulbul:v4-flash",
    style: "Steady, calm long-form narration",
  },
  {
    id: "shubh",
    label: "Shubh (Classic v3)",
    model: "bulbul:v3",
    style: "Balanced male studio voice",
  },
  {
    id: "ritu",
    label: "Ritu (Classic v3)",
    model: "bulbul:v3",
    style: "Natural female conversational voice",
  },
  {
    id: "simran",
    label: "Simran (Classic v3)",
    model: "bulbul:v3",
    style: "Crisp neutral assistant voice",
  },
];

export const STT_MODES = [
  { id: "transcribe", label: "Transcribe (Spoken Language)" },
  { id: "translate", label: "Translate to English" },
  { id: "codemix", label: "Code-Mixed Output" },
  { id: "verbatim", label: "Verbatim" },
  { id: "translit", label: "Romanized Transliteration" },
] as const;

export const LLM_MODELS = {
  gemini: [
    {
      id: "gemini-4-hydrogen",
      label: "Gemini 4 Hydrogen",
      description: "Fast, multimodal, grounded RAG & structured JSON",
      supportsStreaming: true,
      supportsJson: true,
    },
  ],
  sarvam: [
    {
      id: "sarvam-105b",
      label: "Sarvam 105B",
      description: "Flagship Indic reasoning, coding & multilingual synthesis",
      supportsStreaming: true,
      supportsJson: true,
    },
    {
      id: "sarvam-105b-conversations",
      label: "Sarvam 105B Conversations",
      description: "Low-latency multilingual dialogue & voice conversations",
      supportsStreaming: true,
      supportsJson: true,
    },
  ],
} as const;

export function getLanguageByCode(code: string): LanguageCapability {
  return (
    SUPPORTED_LANGUAGES.find((lang) => lang.code === code) ??
    SUPPORTED_LANGUAGES[0]
  );
}

export function resolveSarvamSttModel(raw?: string): string {
  const val = (raw || process.env.SARVAM_STT_MODEL || "saaras:v4").trim();
  if (val === "v4" || val === "v3" || val === "v2.5") {
    return `saaras:${val}`;
  }
  return val.includes(":") ? val : "saaras:v4";
}

export function resolveSarvamTtsModel(raw?: string): "bulbul:v4-flash" | "bulbul:v3" {
  const val = (raw || process.env.SARVAM_TTS_MODEL || "bulbul:v4-flash").trim();
  if (val === "v3" || val === "bulbul:v3") return "bulbul:v3";
  return "bulbul:v4-flash";
}

export function getRuntimeCapabilities() {
  return {
    providers: {
      gemini: {
        configured: Boolean(process.env.GEMINI_API_KEY),
        models: LLM_MODELS.gemini,
      },
      sarvam: {
        configured: Boolean(process.env.SARVAM_API_KEY),
        models: LLM_MODELS.sarvam,
      },
    },
    embeddings: {
      provider: "gemini",
      model: process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-2",
      dimensions: 768,
      configured: Boolean(process.env.GEMINI_API_KEY),
      note: "Sarvam AI does not expose a dedicated embedding API; Gemini embeddings (768-dim) power pgvector retrieval across all LLM providers.",
    },
    voice: {
      provider: "sarvam",
      configured: Boolean(process.env.SARVAM_API_KEY),
      sttModel: resolveSarvamSttModel(),
      ttsModel: resolveSarvamTtsModel(),
      translateModel: process.env.SARVAM_TRANSLATE_MODEL || "sarvam-translate:v1",
      voices: SARVAM_VOICES,
      sttModes: STT_MODES,
    },
    languages: SUPPORTED_LANGUAGES,
  };
}
