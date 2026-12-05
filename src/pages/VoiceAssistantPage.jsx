import { useEffect, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Send,
  Square,
  Volume2,
  X,
} from "lucide-react";
import MarkdownRenderer from "../components/MarkdownRenderer";
import { useAuth } from "../context/AuthContext";
import { apiFetch, apiStream } from "../services/apiClient";
import {
  createAudioRecorder,
  createChunkedAudioPlayer,
  synthesizeSpeech,
  transcribeAudioBlob,
  translateText,
} from "../services/voiceService";

export default function VoiceAssistantPage() {
  const { preferences, capabilities } = useAuth();
  const [tab, setTab] = useState("assistant"); // assistant | translator

  // Voice conversation state
  const [languageCode, setLanguageCode] = useState(preferences.preferredLanguage || "en-IN");
  const [sttMode, setSttMode] = useState("transcribe");
  const [provider, setProvider] = useState(preferences.preferredProvider || "gemini");
  const [useRag, setUseRag] = useState(true);
  const [speaker, setSpeaker] = useState(preferences.preferredVoice || "simran_en_customer");
  const [ttsModel, setTtsModel] = useState("bulbul:v4-flash");
  const [pace, setPace] = useState(1.0);
  const [autoSpeak, setAutoSpeak] = useState(true);

  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [transcript, setTranscript] = useState("");
  const [detectedLanguage, setDetectedLanguage] = useState("");
  const [replyText, setReplyText] = useState("");
  const [citations, setCitations] = useState([]);
  const [generating, setGenerating] = useState(false);
  const [synthesizing, setSynthesizing] = useState(false);
  const [playerState, setPlayerState] = useState("idle");
  const [voiceConvId, setVoiceConvId] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [error, setError] = useState("");

  // Translator state
  const [srcLang, setSrcLang] = useState("auto");
  const [tgtLang, setTgtLang] = useState("te-IN");
  const [translateModel, setTranslateModel] = useState("sarvam-translate:v1");
  const [sourceText, setSourceText] = useState("");
  const [translatedText, setTranslatedText] = useState("");
  const [translating, setTranslating] = useState(false);

  const recorderRef = useRef(null);
  const playerRef = useRef(null);

  const languages = capabilities?.languages || [
    { code: "en-IN", name: "English (India)" },
    { code: "te-IN", name: "Telugu" },
    { code: "hi-IN", name: "Hindi" },
    { code: "ta-IN", name: "Tamil" },
    { code: "kn-IN", name: "Kannada" },
    { code: "ml-IN", name: "Malayalam" },
    { code: "bn-IN", name: "Bengali" },
    { code: "mr-IN", name: "Marathi" },
  ];

  const voices = (capabilities?.voice?.voices || [
    { id: "simran_en_customer", label: "Simran (Clear Assistant)", model: "bulbul:v4-flash" },
    { id: "shubh_enhi_ads", label: "Shubh (Bilingual Dynamic)", model: "bulbul:v4-flash" },
    { id: "ishita_hi_devotional", label: "Ishita (Calm Narrative)", model: "bulbul:v4-flash" },
    { id: "shubh", label: "Shubh (Classic v3)", model: "bulbul:v3" },
    { id: "ritu", label: "Ritu (Classic v3)", model: "bulbul:v3" },
    { id: "simran", label: "Simran (Classic v3)", model: "bulbul:v3" },
  ]).filter((v) => v.model === ttsModel);

  const sttModes = capabilities?.voice?.sttModes || [
    { id: "transcribe", label: "Transcribe (Spoken Language)" },
    { id: "translate", label: "Translate to English" },
    { id: "codemix", label: "Code-Mixed Output" },
    { id: "verbatim", label: "Verbatim" },
    { id: "translit", label: "Romanized Transliteration" },
  ];

  useEffect(() => {
    if (voices.length > 0 && !voices.some((v) => v.id === speaker)) {
      setSpeaker(voices[0].id);
    }
  }, [ttsModel, voices, speaker]);

  const loadSessions = async () => {
    try {
      const list = await apiFetch("/voice/sessions");
      setSessions(list);
    } catch {
      // ignore non-critical session history load failure
    }
  };

  useEffect(() => {
    loadSessions();
    return () => {
      recorderRef.current?.cancel();
      playerRef.current?.dispose();
    };
  }, []);

  const handleToggleRecording = async () => {
    setError("");
    if (isRecording) {
      setIsRecording(false);
      setIsTranscribing(true);
      try {
        const blob = await recorderRef.current.stop();
        const res = await transcribeAudioBlob(blob, {
          languageCode: languageCode || "unknown",
          mode: sttMode,
        });
        setTranscript(res.transcript);
        setDetectedLanguage(res.languageCode || languageCode);
        loadSessions();
      } catch (err) {
        setError(err.message || "Transcription failed.");
      } finally {
        setIsTranscribing(false);
      }
      return;
    }

    try {
      const recorder = createAudioRecorder({
        onLevel: (lvl) => setAudioLevel(lvl),
      });
      recorderRef.current = recorder;
      await recorder.start();
      setIsRecording(true);
    } catch (err) {
      setError(err.message || "Unable to start microphone recording.");
    }
  };

  const speakResponse = async (textToSpeak, langOverride) => {
    const clean = (textToSpeak || "").trim();
    if (!clean) return;

    playerRef.current?.dispose();
    setSynthesizing(true);
    setError("");

    try {
      const res = await synthesizeSpeech({
        text: clean,
        languageCode: langOverride || languageCode,
        speaker,
        model: ttsModel,
        pace: Number(pace),
      });

      const player = createChunkedAudioPlayer(
        res.audioChunks,
        res.mimeType,
        (next) => setPlayerState(next)
      );
      playerRef.current = player;
      player.play();
      loadSessions();
    } catch (err) {
      setError(err.message || "Speech synthesis failed.");
    } finally {
      setSynthesizing(false);
    }
  };

  const handleAskNami = async () => {
    const query = transcript.trim();
    if (!query || generating) return;

    setError("");
    setGenerating(true);
    setReplyText("");
    setCitations([]);

    try {
      let convId = voiceConvId;
      if (!convId) {
        const created = await apiFetch("/conversations", {
          method: "POST",
          body: {
            title: `Voice: ${query.slice(0, 48)}`,
            folder: "Voice",
            provider,
            language: detectedLanguage || languageCode,
          },
        });
        convId = created.id;
        setVoiceConvId(convId);
      }

      let fullReply = "";
      await apiStream(
        "/chat/stream",
        {
          conversationId: convId,
          content: query,
          provider,
          language: detectedLanguage && detectedLanguage !== "unknown" ? detectedLanguage : languageCode,
          useRag,
        },
        {
          onCitations: (data) => setCitations(data.citations || []),
          onToken: (delta) => {
            fullReply += delta;
            setReplyText(fullReply);
          },
          onDone: (data) => {
            const finalText = data.message?.content || fullReply;
            setReplyText(finalText);
            if (autoSpeak && finalText) {
              void speakResponse(finalText, languageCode);
            }
          },
          onError: (msg) => setError(msg),
        }
      );
    } catch (err) {
      setError(err.message || "Failed to generate assistant response.");
    } finally {
      setGenerating(false);
    }
  };

  const handleTranslate = async (e) => {
    e.preventDefault();
    if (!sourceText.trim() || translating) return;
    setTranslating(true);
    setError("");
    try {
      const res = await translateText({
        input: sourceText.trim(),
        sourceLanguageCode: srcLang,
        targetLanguageCode: tgtLang,
        model: translateModel,
      });
      setTranslatedText(res.translatedText);
      loadSessions();
    } catch (err) {
      setError(err.message || "Translation failed.");
    } finally {
      setTranslating(false);
    }
  };

  const sarvamConfigured = capabilities?.voice?.configured !== false;

  return (
    <div className="max-w-6xl w-full mx-auto px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-950 dark:text-neutral-50">
            Voice &amp; Multilingual Studio
          </h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
            Speak via Sarvam Saaras v4, query your Knowledge Base, listen with Bulbul v4 Flash, or translate across 8 Indian languages and English.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 self-start">
          <button
            type="button"
            onClick={() => setTab("assistant")}
            className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap ${
              tab === "assistant"
                ? "bg-white dark:bg-neutral-800 text-neutral-950 dark:text-neutral-50 shadow-sm"
                : "text-neutral-600 dark:text-neutral-400"
            }`}
          >
            Voice Assistant
          </button>
          <button
            type="button"
            onClick={() => setTab("translator")}
            className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap ${
              tab === "translator"
                ? "bg-white dark:bg-neutral-800 text-neutral-950 dark:text-neutral-50 shadow-sm"
                : "text-neutral-600 dark:text-neutral-400"
            }`}
          >
            Multilingual Translator
          </button>
        </div>
      </div>

      {!sarvamConfigured && (
        <div className="p-4 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-800 dark:text-amber-300">
          SARVAM_API_KEY is not currently set on the server. Add your key in Settings &gt; Secrets to enable live Saaras v4 STT, Bulbul v4 Flash TTS, and Sarvam Translate requests.
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 text-sm text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={() => setError("")} aria-label="Dismiss">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {tab === "assistant" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Voice Controls & Capture */}
          <div className="lg:col-span-5 space-y-5">
            <div className="p-6 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-5">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="font-medium text-neutral-600 dark:text-neutral-400">
                    Language
                  </span>
                  <select
                    value={languageCode}
                    onChange={(e) => setLanguageCode(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
                  >
                    <option value="unknown">Auto-Detect</option>
                    {languages.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-medium text-neutral-600 dark:text-neutral-400">
                    Saaras v4 Mode
                  </span>
                  <select
                    value={sttMode}
                    onChange={(e) => setSttMode(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
                  >
                    {sttModes.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-medium text-neutral-600 dark:text-neutral-400">
                    TTS Model
                  </span>
                  <select
                    value={ttsModel}
                    onChange={(e) => setTtsModel(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
                  >
                    <option value="bulbul:v4-flash">Bulbul v4 Flash</option>
                    <option value="bulbul:v3">Bulbul v3</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-medium text-neutral-600 dark:text-neutral-400">
                    Voice Persona
                  </span>
                  <select
                    value={speaker}
                    onChange={(e) => setSpeaker(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
                  >
                    {voices.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 text-xs pt-1">
                <label className="inline-flex items-center gap-2 text-neutral-600 dark:text-neutral-400">
                  <span>LLM:</span>
                  <select
                    value={provider}
                    onChange={(e) => setProvider(e.target.value)}
                    className="px-2 py-1 rounded border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
                  >
                    <option value="gemini">Gemini</option>
                    <option value="sarvam">Sarvam AI</option>
                  </select>
                </label>

                <label className="inline-flex items-center gap-1.5 text-neutral-600 dark:text-neutral-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useRag}
                    onChange={(e) => setUseRag(e.target.checked)}
                  />
                  <span>Use Knowledge RAG</span>
                </label>

                <label className="inline-flex items-center gap-1.5 text-neutral-600 dark:text-neutral-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoSpeak}
                    onChange={(e) => setAutoSpeak(e.target.checked)}
                  />
                  <span>Auto-speak reply</span>
                </label>
              </div>

              {/* Microphone Capture Area */}
              <div className="py-6 flex flex-col items-center justify-center gap-4 border-t border-neutral-100 dark:border-neutral-800">
                <button
                  type="button"
                  onClick={handleToggleRecording}
                  disabled={isTranscribing}
                  className={`w-20 h-20 rounded-full flex items-center justify-center transition-transform active:scale-95 ${
                    isRecording
                      ? "bg-red-600 hover:bg-red-700 text-white"
                      : "bg-blue-600 hover:bg-blue-700 text-white"
                  }`}
                  aria-label={isRecording ? "Stop recording" : "Start recording"}
                >
                  {isRecording ? (
                    <Square className="w-7 h-7" />
                  ) : (
                    <Mic className="w-8 h-8" />
                  )}
                </button>

                {/* Waveform Bars */}
                <div className="h-8 flex items-center gap-1.5" aria-hidden="true">
                  {Array.from({ length: 14 }).map((_, i) => {
                    const wave = isRecording
                      ? Math.max(
                          18,
                          Math.min(
                            100,
                            Math.round(
                              audioLevel * 100 * (0.6 + ((i * 37) % 10) / 14)
                            )
                          )
                        )
                      : 14;
                    return (
                      <div
                        key={i}
                        className={`w-1 rounded-full transition-all duration-75 ${
                          isRecording
                            ? "bg-blue-600 dark:bg-blue-400"
                            : "bg-neutral-300 dark:bg-neutral-700"
                        }`}
                        style={{ height: `${wave}%` }}
                      />
                    );
                  })}
                </div>

                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  {isRecording
                    ? "Listening... tap to stop and transcribe"
                    : isTranscribing
                    ? "Transcribing with Sarvam Saaras v4..."
                    : "Tap microphone to record up to 30 seconds"}
                </p>
              </div>

              <div className="flex items-center justify-between text-xs text-neutral-500 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                <span>Playback speed: {pace.toFixed(1)}x</span>
                <input
                  type="range"
                  min={0.7}
                  max={1.5}
                  step={0.1}
                  value={pace}
                  onChange={(e) => setPace(Number(e.target.value))}
                  className="w-32"
                />
              </div>
            </div>
          </div>

          {/* Right: Transcript Preview & Spoken Reply */}
          <div className="lg:col-span-7 space-y-5">
            <div className="p-5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">
                  1. Transcript Preview (Editable)
                </h2>
                {detectedLanguage && (
                  <span className="font-mono text-neutral-500">
                    Detected: {detectedLanguage}
                  </span>
                )}
              </div>
              <textarea
                rows={4}
                value={transcript}
                onChange={(e) => setTranscript(e.target.value)}
                placeholder="Your Saaras v4 transcript will appear here — or type directly in any supported language..."
                className="w-full p-3 rounded-lg text-sm border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 focus:outline-none focus:border-blue-500"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleAskNami}
                  disabled={!transcript.trim() || generating}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{generating ? "Generating..." : "Ask Nami"}</span>
                </button>
              </div>
            </div>

            <div className="p-5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                  2. Assistant Response &amp; Audio Playback
                </h2>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!replyText || synthesizing}
                    onClick={() => speakResponse(replyText, languageCode)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 text-xs font-medium hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-50"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>{synthesizing ? "Synthesizing..." : "Speak"}</span>
                  </button>
                  {playerRef.current && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          playerState === "playing"
                            ? playerRef.current.pause()
                            : playerRef.current.play()
                        }
                        className="p-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700"
                        title={playerState === "playing" ? "Pause" : "Play"}
                      >
                        {playerState === "playing" ? (
                          <Pause className="w-3.5 h-3.5" />
                        ) : (
                          <Play className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => playerRef.current.replay()}
                        className="p-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700"
                        title="Replay"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {replyText ? (
                <div className="pt-1">
                  <MarkdownRenderer content={replyText} />
                </div>
              ) : (
                <p className="text-sm text-neutral-500 py-4">
                  Record or enter a prompt above to hear Nami respond.
                </p>
              )}

              {citations.length > 0 && (
                <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800 text-xs text-neutral-600 dark:text-neutral-400">
                  Sources:{" "}
                  {citations
                    .map(
                      (c, idx) =>
                        `[${idx + 1}] ${c.filename}${c.pageNumber ? ` (p.${c.pageNumber})` : ""}`
                    )
                    .join(" · ")}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Multilingual Translator Tab */
        <form
          onSubmit={handleTranslate}
          className="p-6 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-4"
        >
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <select
              value={srcLang}
              onChange={(e) => setSrcLang(e.target.value)}
              className="px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
            >
              <option value="auto">Auto-Detect Source</option>
              {languages.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                if (srcLang !== "auto") {
                  const prevSrc = srcLang;
                  setSrcLang(tgtLang);
                  setTgtLang(prevSrc);
                }
              }}
              className="p-2 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              title="Swap languages"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
            </button>

            <select
              value={tgtLang}
              onChange={(e) => setTgtLang(e.target.value)}
              className="px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
            >
              {languages.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>

            <select
              value={translateModel}
              onChange={(e) => setTranslateModel(e.target.value)}
              className="px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 ml-auto"
            >
              <option value="sarvam-translate:v1">Sarvam Translate v1 (All 22+ Languages)</option>
              <option value="mayura:v1">Mayura v1 (Colloquial / Code-Mixed)</option>
            </select>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <textarea
              rows={6}
              value={sourceText}
              onChange={(e) => setSourceText(e.target.value)}
              placeholder="Enter text to translate..."
              className="w-full p-3.5 rounded-lg text-sm border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 focus:outline-none focus:border-blue-500"
            />
            <div className="p-3.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 flex flex-col justify-between min-h-[156px]">
              <p className="text-sm whitespace-pre-wrap text-neutral-900 dark:text-neutral-100">
                {translatedText || (
                  <span className="text-neutral-400">
                    Translation output will appear here...
                  </span>
                )}
              </p>
              {translatedText && (
                <div className="pt-3 flex justify-end">
                  <button
                    type="button"
                    onClick={() => speakResponse(translatedText, tgtLang)}
                    disabled={synthesizing}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>{synthesizing ? "Synthesizing..." : "Listen"}</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!sourceText.trim() || translating}
              className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium"
            >
              {translating ? "Translating..." : "Translate"}
            </button>
          </div>
        </form>
      )}

      {/* Recent Voice Sessions */}
      {sessions.length > 0 && (
        <div className="rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 overflow-hidden">
          <div className="px-5 py-3 border-b border-neutral-200 dark:border-neutral-800">
            <h2 className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              Recent Voice &amp; Translation Activity
            </h2>
          </div>
          <div className="divide-y divide-neutral-100 dark:divide-neutral-800 text-xs">
            {sessions.slice(0, 6).map((s) => (
              <div
                key={s.id}
                className="px-5 py-2.5 flex items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <span className="font-mono uppercase text-blue-600 dark:text-blue-400 mr-2">
                    {s.direction}
                  </span>
                  <span className="text-neutral-800 dark:text-neutral-200 truncate">
                    {s.transcriptOrText}
                  </span>
                </div>
                <span className="font-mono tabular-nums text-neutral-500 shrink-0">
                  {s.model} · {s.languageCode} · {s.latencyMs}ms
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
