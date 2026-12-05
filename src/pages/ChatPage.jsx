import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import {
  BookmarkPlus,
  BookOpen,
  Check,
  Copy,
  Edit3,
  FileText,
  Mic,
  Pause,
  Pin,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Square,
  Trash2,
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
} from "../services/voiceService";

const FOLDERS = ["All", "General", "Research", "Work", "Study", "Voice"];

export default function ChatPage() {
  const { preferences, capabilities } = useAuth();
  const location = useLocation();

  const [conversations, setConversations] = useState([]);
  const [collections, setCollections] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [activeConvId, setActiveConvId] = useState(null);
  const [activeConversation, setActiveConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [threadSummary, setThreadSummary] = useState(null);
  const [showSummary, setShowSummary] = useState(false);

  const [searchTerm, setSearchTerm] = useState("");
  const [folderFilter, setFolderFilter] = useState("All");
  const [renamingId, setRenamingId] = useState(null);
  const [renameText, setRenameText] = useState("");

  // Active chat configuration
  const [provider, setProvider] = useState(preferences.preferredProvider || "gemini");
  const [model, setModel] = useState(preferences.preferredModel || "gemini-4-hydrogen");
  const [language, setLanguage] = useState(preferences.preferredLanguage || "en-IN");
  const [useRag, setUseRag] = useState(false);
  const [strictRag, setStrictRag] = useState(false);
  const [selectedCollectionId, setSelectedCollectionId] = useState("");
  const [selectedDocId, setSelectedDocId] = useState("");

  // Composer & streaming state
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [streamingCitations, setStreamingCitations] = useState([]);
  const [suggestions, setSuggestions] = useState([]);
  const [errorBanner, setErrorBanner] = useState("");
  const [copiedMsgId, setCopiedMsgId] = useState(null);
  const [editingMsgId, setEditingMsgId] = useState(null);
  const [editingText, setEditingText] = useState("");
  const [savedMemoryId, setSavedMemoryId] = useState(null);

  // Voice recording & TTS playback state
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [transcriptPreview, setTranscriptPreview] = useState("");
  const [detectedVoiceLang, setDetectedVoiceLang] = useState("");
  const [playingMsgId, setPlayingMsgId] = useState(null);
  const [ttsState, setTtsState] = useState("idle");
  const [ttsLoadingMsgId, setTtsLoadingMsgId] = useState(null);

  const abortRef = useRef(null);
  const recorderRef = useRef(null);
  const audioPlayerRef = useRef(null);
  const messagesEndRef = useRef(null);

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

  const availableModels = useMemo(
    () =>
      capabilities?.providers?.[provider]?.models ||
      (provider === "sarvam"
        ? [
            { id: "sarvam-105b", label: "Sarvam 105B" },
            { id: "sarvam-105b-conversations", label: "Sarvam 105B Conversations" },
          ]
        : [{ id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen" }]),
    [capabilities, provider]
  );

  useEffect(() => {
    setProvider(preferences.preferredProvider || "gemini");
    setLanguage(preferences.preferredLanguage || "en-IN");
  }, [preferences.preferredProvider, preferences.preferredLanguage]);

  useEffect(() => {
    if (!availableModels.some((m) => m.id === model)) {
      setModel(availableModels[0]?.id || "gemini-4-hydrogen");
    }
  }, [provider, availableModels, model]);

  const loadSidebarData = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (searchTerm.trim()) qs.set("search", searchTerm.trim());
      if (folderFilter !== "All") qs.set("folder", folderFilter);
      const [convList, colList, docList] = await Promise.all([
        apiFetch(`/conversations?${qs.toString()}`),
        apiFetch("/collections"),
        apiFetch("/documents?status=COMPLETED"),
      ]);
      setConversations(convList);
      setCollections(colList);
      setDocuments(docList);
    } catch (err) {
      console.error("Failed to load chat workspace data:", err);
    }
  }, [searchTerm, folderFilter]);

  useEffect(() => {
    loadSidebarData();
  }, [loadSidebarData]);

  const loadConversation = useCallback(async (id) => {
    try {
      setErrorBanner("");
      const data = await apiFetch(`/conversations/${id}`);
      setActiveConvId(id);
      setActiveConversation(data.conversation);
      setMessages(data.messages || []);
      setThreadSummary(data.summary || null);
      setSuggestions([]);
      if (data.conversation?.provider) setProvider(data.conversation.provider);
      if (data.conversation?.language) setLanguage(data.conversation.language);
      if (data.conversation?.collectionId) {
        setSelectedCollectionId(String(data.conversation.collectionId));
        setUseRag(true);
      }
    } catch (err) {
      setErrorBanner(err.message || "Failed to load conversation.");
    }
  }, []);

  useEffect(() => {
    if (location.state?.conversationId) {
      loadConversation(location.state.conversationId);
    } else if (location.state?.newChatTrigger) {
      setActiveConvId(null);
      setActiveConversation(null);
      setMessages([]);
      setThreadSummary(null);
      setSuggestions([]);
      setErrorBanner("");
    }
  }, [location.state, loadConversation]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamingText]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      recorderRef.current?.cancel();
      audioPlayerRef.current?.dispose();
    };
  }, []);

  const startFreshChat = () => {
    abortRef.current?.abort();
    setActiveConvId(null);
    setActiveConversation(null);
    setMessages([]);
    setThreadSummary(null);
    setSuggestions([]);
    setStreaming(false);
    setStreamingText("");
    setStreamingCitations([]);
    setErrorBanner("");
  };

  const ensureConversation = async () => {
    if (activeConvId) return activeConvId;
    const created = await apiFetch("/conversations", {
      method: "POST",
      body: {
        title: "New Chat",
        folder: folderFilter === "All" ? "General" : folderFilter,
        provider,
        language,
        collectionId: selectedCollectionId ? Number(selectedCollectionId) : null,
      },
    });
    setActiveConvId(created.id);
    setActiveConversation(created);
    return created.id;
  };

  const handlePlayMessageTts = async (msg) => {
    if (playingMsgId === msg.id && audioPlayerRef.current) {
      if (ttsState === "playing") {
        audioPlayerRef.current.pause();
      } else {
        audioPlayerRef.current.play();
      }
      return;
    }

    audioPlayerRef.current?.dispose();
    setTtsLoadingMsgId(msg.id);
    setErrorBanner("");
    try {
      const res = await synthesizeSpeech({
        text: msg.content,
        languageCode: msg.language || language,
        speaker: preferences.preferredVoice || "simran_en_customer",
      });
      const player = createChunkedAudioPlayer(
        res.audioChunks,
        res.mimeType,
        (nextState) => {
          setTtsState(nextState);
          if (nextState === "ended" || nextState === "idle") {
            setPlayingMsgId(null);
          }
        }
      );
      audioPlayerRef.current = player;
      setPlayingMsgId(msg.id);
      player.play();
    } catch (err) {
      setErrorBanner(err.message || "Voice playback failed.");
    } finally {
      setTtsLoadingMsgId(null);
    }
  };

  const runStreamEndpoint = async (endpoint, payload) => {
    setErrorBanner("");
    setStreaming(true);
    setStreamingText("");
    setStreamingCitations([]);
    setSuggestions([]);

    const controller = new AbortController();
    abortRef.current = controller;

    let accumulated = "";

    try {
      await apiStream(
        endpoint,
        payload,
        {
          onUserMessage: (userMsg) => {
            setMessages((prev) => [...prev, userMsg]);
          },
          onCitations: (data) => {
            setStreamingCitations(data.citations || []);
          },
          onToken: (delta) => {
            accumulated += delta;
            setStreamingText(accumulated);
          },
          onWarning: (msg) => {
            setErrorBanner(msg);
          },
          onDone: (data) => {
            if (data.message) {
              setMessages((prev) => [...prev, data.message]);
              if (preferences.voiceAutoPlay) {
                void handlePlayMessageTts(data.message);
              }
            }
            if (Array.isArray(data.suggestions)) {
              setSuggestions(data.suggestions);
            }
            setStreamingText("");
            setStreamingCitations([]);
            loadSidebarData();
          },
          onError: (errMsg) => {
            setErrorBanner(errMsg);
          },
        },
        controller.signal
      );
    } catch (err) {
      if (err?.name !== "AbortError") {
        setErrorBanner(err.message || "Streaming request failed.");
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  };

  const handleSend = async (promptOverride) => {
    const prompt = (promptOverride ?? input).trim();
    if (!prompt || streaming) return;

    setInput("");
    setTranscriptPreview("");

    try {
      const convId = await ensureConversation();
      await runStreamEndpoint("/chat/stream", {
        conversationId: convId,
        content: prompt,
        provider,
        model,
        language,
        useRag,
        strictRag,
        collectionId: selectedCollectionId ? Number(selectedCollectionId) : null,
        documentIds: selectedDocId ? [Number(selectedDocId)] : undefined,
      });
    } catch (err) {
      setErrorBanner(err.message || "Unable to send message.");
    }
  };

  const handleStopGeneration = () => {
    abortRef.current?.abort();
    setStreaming(false);
  };

  const handleRegenerate = async () => {
    if (!activeConvId || streaming) return;
    setMessages((prev) =>
      prev.length > 0 && prev[prev.length - 1].role === "assistant"
        ? prev.slice(0, -1)
        : prev
    );
    await runStreamEndpoint("/chat/regenerate", {
      conversationId: activeConvId,
      provider,
      model,
      language,
      useRag,
      strictRag,
      collectionId: selectedCollectionId ? Number(selectedCollectionId) : null,
      documentIds: selectedDocId ? [Number(selectedDocId)] : undefined,
    });
  };

  const handleEditResend = async (msgId) => {
    const updated = editingText.trim();
    if (!updated || !activeConvId || streaming) return;
    const idx = messages.findIndex((m) => m.id === msgId);
    if (idx !== -1) {
      setMessages((prev) => prev.slice(0, idx));
    }
    setEditingMsgId(null);
    setEditingText("");
    await runStreamEndpoint("/chat/edit-resend", {
      conversationId: activeConvId,
      messageId: msgId,
      content: updated,
      provider,
      model,
      language,
      useRag,
      strictRag,
      collectionId: selectedCollectionId ? Number(selectedCollectionId) : null,
      documentIds: selectedDocId ? [Number(selectedDocId)] : undefined,
    });
  };

  const handleTogglePin = async (conv, e) => {
    e.stopPropagation();
    try {
      await apiFetch(`/conversations/${conv.id}`, {
        method: "PATCH",
        body: { isPinned: !conv.isPinned },
      });
      loadSidebarData();
    } catch (err) {
      setErrorBanner(err.message);
    }
  };

  const handleRenameSubmit = async (id) => {
    if (!renameText.trim()) {
      setRenamingId(null);
      return;
    }
    try {
      await apiFetch(`/conversations/${id}`, {
        method: "PATCH",
        body: { title: renameText.trim() },
      });
      setRenamingId(null);
      loadSidebarData();
    } catch (err) {
      setErrorBanner(err.message);
    }
  };

  const handleDeleteConv = async (id, e) => {
    e.stopPropagation();
    try {
      await apiFetch(`/conversations/${id}`, { method: "DELETE" });
      if (activeConvId === id) {
        startFreshChat();
      }
      loadSidebarData();
    } catch (err) {
      setErrorBanner(err.message);
    }
  };

  const handleToggleVoiceRecord = async () => {
    setErrorBanner("");
    if (isRecording) {
      setIsRecording(false);
      setIsTranscribing(true);
      try {
        const blob = await recorderRef.current.stop();
        const res = await transcribeAudioBlob(blob, {
          languageCode: language || "unknown",
          mode: "transcribe",
        });
        setTranscriptPreview(res.transcript);
        setDetectedVoiceLang(res.languageCode || language);
      } catch (err) {
        setErrorBanner(err.message || "Voice transcription failed.");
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
      setErrorBanner(err.message || "Could not start recording.");
    }
  };

  const handleCopyMessage = async (msg) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedMsgId(msg.id);
      setTimeout(() => setCopiedMsgId(null), 1600);
    } catch {
      // ignore
    }
  };

  const handleSaveToMemory = async (msg) => {
    try {
      await apiFetch("/memories", {
        method: "POST",
        body: {
          category: "conversation",
          content: msg.content.slice(0, 480),
        },
      });
      setSavedMemoryId(msg.id);
      setTimeout(() => setSavedMemoryId(null), 2000);
    } catch (err) {
      setErrorBanner(err.message);
    }
  };

  return (
    <div className="flex-1 flex min-h-0 h-[calc(100vh-3.5rem)]">
      {/* Conversation History Panel */}
      <aside className="hidden md:flex flex-col w-72 shrink-0 border-r border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900">
        <div className="p-3 border-b border-neutral-200 dark:border-neutral-800 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              Conversations
            </h2>
            <button
              type="button"
              onClick={startFreshChat}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New</span>
            </button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search chats..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg text-xs bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            {FOLDERS.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFolderFilter(f)}
                className={`px-2 py-1 rounded text-[11px] font-medium whitespace-nowrap transition-colors ${
                  folderFilter === f
                    ? "bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900"
                    : "text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800/70">
          {conversations.length === 0 ? (
            <div className="p-5 text-xs text-neutral-500 dark:text-neutral-400 text-center">
              No conversations match your filter.
            </div>
          ) : (
            conversations.map((conv) => (
              <div
                key={conv.id}
                onClick={() => loadConversation(conv.id)}
                className={`px-3.5 py-2.5 cursor-pointer group transition-colors ${
                  activeConvId === conv.id
                    ? "bg-neutral-100 dark:bg-neutral-800"
                    : "hover:bg-neutral-50 dark:hover:bg-neutral-800/40"
                }`}
              >
                {renamingId === conv.id ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleRenameSubmit(conv.id);
                    }}
                    onClick={(e) => e.stopPropagation()}
                    className="flex items-center gap-1"
                  >
                    <input
                      type="text"
                      value={renameText}
                      onChange={(e) => setRenameText(e.target.value)}
                      autoFocus
                      className="flex-1 min-w-0 px-2 py-1 text-xs rounded border border-blue-500 bg-white dark:bg-neutral-950"
                    />
                    <button
                      type="submit"
                      className="p-1 text-blue-600"
                      aria-label="Save title"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  </form>
                ) : (
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-neutral-900 dark:text-neutral-100 truncate">
                        {conv.isPinned ? "★ " : ""}
                        {conv.title}
                      </p>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5 tabular-nums">
                        {conv.folder} · {conv.messageCount || 0} msgs · {conv.provider}
                      </p>
                    </div>
                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                      <button
                        type="button"
                        onClick={(e) => handleTogglePin(conv, e)}
                        className={`p-1 rounded hover:bg-neutral-200 dark:hover:bg-neutral-700 ${
                          conv.isPinned ? "text-blue-600" : "text-neutral-500"
                        }`}
                        title={conv.isPinned ? "Unpin" : "Pin"}
                      >
                        <Pin className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRenamingId(conv.id);
                          setRenameText(conv.title);
                        }}
                        className="p-1 rounded text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-700"
                        title="Rename"
                      >
                        <Edit3 className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleDeleteConv(conv.id, e)}
                        className="p-1 rounded text-neutral-500 hover:text-red-600 hover:bg-neutral-200 dark:hover:bg-neutral-700"
                        title="Delete"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Main Chat Column */}
      <div className="flex-1 flex flex-col min-w-0 bg-neutral-50 dark:bg-neutral-950">
        {/* Compact Workspace Controls Bar */}
        <div className="px-4 py-2.5 bg-white dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center gap-2.5 text-xs">
          <select
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
            aria-label="AI Provider"
            className="px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 font-medium"
          >
            <option value="gemini">Gemini</option>
            <option value="sarvam">Sarvam AI</option>
          </select>

          <select
            value={model}
            onChange={(e) => setModel(e.target.value)}
            aria-label="AI Model"
            className="px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
          >
            {availableModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>

          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            aria-label="Response Language"
            className="px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
          >
            {languages.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.name}
              </option>
            ))}
          </select>

          <div className="h-4 w-px bg-neutral-200 dark:bg-neutral-800 hidden sm:block" />

          <button
            type="button"
            onClick={() => setUseRag((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-medium transition-colors whitespace-nowrap ${
              useRag
                ? "border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300"
                : "border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-400 hover:text-neutral-900"
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Knowledge RAG: {useRag ? "On" : "Off"}</span>
          </button>

          {useRag && (
            <>
              <select
                value={selectedCollectionId}
                onChange={(e) => {
                  setSelectedCollectionId(e.target.value);
                  if (e.target.value) setSelectedDocId("");
                }}
                aria-label="Filter by collection"
                className="px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 max-w-[160px]"
              >
                <option value="">All Collections</option>
                {collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.documentCount})
                  </option>
                ))}
              </select>

              <select
                value={selectedDocId}
                onChange={(e) => {
                  setSelectedDocId(e.target.value);
                  if (e.target.value) setSelectedCollectionId("");
                }}
                aria-label="Filter by document"
                className="px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 max-w-[180px]"
              >
                <option value="">All Documents ({documents.length})</option>
                {documents.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.filename}
                  </option>
                ))}
              </select>

              <label className="inline-flex items-center gap-1.5 text-neutral-600 dark:text-neutral-400 cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={strictRag}
                  onChange={(e) => setStrictRag(e.target.checked)}
                  className="rounded border-neutral-300"
                />
                <span>Strict citations</span>
              </label>
            </>
          )}

          {threadSummary && (
            <button
              type="button"
              onClick={() => setShowSummary((s) => !s)}
              className="ml-auto text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:text-neutral-950 underline underline-offset-2 whitespace-nowrap"
            >
              {showSummary ? "Hide Context Summary" : "Context Summary"}
            </button>
          )}
        </div>

        {showSummary && threadSummary && (
          <div className="px-6 py-3 bg-neutral-100 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-700 dark:text-neutral-300">
            <span className="font-semibold text-neutral-900 dark:text-neutral-100 mr-2">
              Rolling Conversation Memory:
            </span>
            {threadSummary}
          </div>
        )}

        {errorBanner && (
          <div className="mx-4 mt-3 px-4 py-2.5 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
            <span>{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner("")}
              className="shrink-0"
              aria-label="Dismiss error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Messages Viewport */}
        <div className="flex-1 overflow-y-auto px-4 lg:px-8 py-6">
          <div className="max-w-3xl mx-auto space-y-6">
            {messages.length === 0 && !streaming ? (
              <div className="py-16 text-center space-y-4">
                <h2 className="text-2xl font-bold text-neutral-900 dark:text-neutral-50">
                  {activeConversation ? activeConversation.title : "How can Nami help today?"}
                </h2>
                <p className="text-sm text-neutral-600 dark:text-neutral-400 max-w-md mx-auto">
                  Switch between Gemini and Sarvam AI, enable Knowledge RAG to query your indexed documents with citations, or tap the microphone to speak.
                </p>
                <div className="pt-3 flex flex-wrap justify-center gap-2">
                  {[
                    "Summarize key findings from my uploaded documents",
                    "Explain vector embeddings and cosine similarity clearly",
                    "Write a polite follow-up email in Telugu and English",
                  ].map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => handleSend(prompt)}
                      className="px-3.5 py-2 rounded-lg text-xs text-left bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-600 text-neutral-700 dark:text-neutral-300 transition-colors"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {messages.map((msg) => {
                  const isUser = msg.role === "user";
                  const citations = Array.isArray(msg.citations) ? msg.citations : [];
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
                    >
                      <div
                        className={`max-w-[92%] sm:max-w-[85%] rounded-xl px-4 py-3 ${
                          isUser
                            ? "bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-950"
                            : "bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 w-full"
                        }`}
                      >
                        {editingMsgId === msg.id ? (
                          <div className="space-y-2 min-w-[260px]">
                            <textarea
                              value={editingText}
                              onChange={(e) => setEditingText(e.target.value)}
                              rows={3}
                              className="w-full p-2 rounded-md text-sm bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 border border-neutral-300 dark:border-neutral-700"
                            />
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingMsgId(null)}
                                className="px-2.5 py-1 text-xs rounded border border-neutral-500"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => handleEditResend(msg.id)}
                                className="px-3 py-1 text-xs rounded bg-blue-600 text-white font-medium"
                              >
                                Save &amp; Resend
                              </button>
                            </div>
                          </div>
                        ) : isUser ? (
                          <p className="text-[14.5px] leading-relaxed whitespace-pre-wrap">
                            {msg.content}
                          </p>
                        ) : (
                          <MarkdownRenderer content={msg.content} />
                        )}

                        {/* Grounded RAG Source Citations */}
                        {!isUser && citations.length > 0 && (
                          <div className="mt-4 pt-3 border-t border-neutral-200 dark:border-neutral-800 space-y-2">
                            <p className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                              Grounded Sources ({citations.length})
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {citations.map((cite, idx) => (
                                <div
                                  key={`${cite.chunkId}-${idx}`}
                                  className="p-2.5 rounded-lg bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs space-y-1"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-medium text-neutral-900 dark:text-neutral-100 truncate flex items-center gap-1.5">
                                      <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                      [{idx + 1}] {cite.filename}
                                    </span>
                                    <span className="font-mono tabular-nums text-[11px] text-neutral-500 shrink-0">
                                      {Math.round(cite.similarity * 100)}%
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                                    {cite.pageNumber ? `Page ${cite.pageNumber}` : `Chunk ${cite.chunkIndex + 1}`}
                                  </p>
                                  <p className="text-[11px] text-neutral-600 dark:text-neutral-400 line-clamp-2">
                                    {cite.excerpt}
                                  </p>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Message metadata & action row */}
                      <div className="mt-1.5 px-1 flex flex-wrap items-center gap-3 text-[11px] text-neutral-500 dark:text-neutral-400">
                        <span className="font-mono tabular-nums">
                          {msg.createdAt
                            ? new Date(msg.createdAt).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            : ""}
                        </span>
                        {!isUser && msg.model && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{msg.model}</span>
                          </>
                        )}
                        {!isUser && msg.latencyMs && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {(msg.latencyMs / 1000).toFixed(1)}s
                            </span>
                          </>
                        )}

                        {isUser ? (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMsgId(msg.id);
                              setEditingText(msg.content);
                            }}
                            className="inline-flex items-center gap-1 hover:text-neutral-900 dark:hover:text-neutral-200"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleCopyMessage(msg)}
                              className="inline-flex items-center gap-1 hover:text-neutral-900 dark:hover:text-neutral-200"
                            >
                              {copiedMsgId === msg.id ? (
                                <Check className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>{copiedMsgId === msg.id ? "Copied" : "Copy"}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handlePlayMessageTts(msg)}
                              disabled={ttsLoadingMsgId === msg.id}
                              className="inline-flex items-center gap-1 hover:text-neutral-900 dark:hover:text-neutral-200"
                            >
                              {playingMsgId === msg.id && ttsState === "playing" ? (
                                <Pause className="w-3 h-3 text-blue-600" />
                              ) : playingMsgId === msg.id && ttsState === "paused" ? (
                                <Play className="w-3 h-3 text-blue-600" />
                              ) : (
                                <Volume2 className="w-3 h-3" />
                              )}
                              <span>
                                {ttsLoadingMsgId === msg.id
                                  ? "Synthesizing..."
                                  : playingMsgId === msg.id && ttsState === "playing"
                                  ? "Pause"
                                  : "Listen"}
                              </span>
                            </button>

                            {playingMsgId === msg.id && audioPlayerRef.current && (
                              <button
                                type="button"
                                onClick={() => audioPlayerRef.current.replay()}
                                className="inline-flex items-center gap-1 hover:text-neutral-900 dark:hover:text-neutral-200"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Replay</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => handleSaveToMemory(msg)}
                              className="inline-flex items-center gap-1 hover:text-neutral-900 dark:hover:text-neutral-200"
                            >
                              <BookmarkPlus className="w-3 h-3" />
                              <span>
                                {savedMemoryId === msg.id ? "Saved" : "Remember"}
                              </span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}

                {/* Live Streaming Bubble */}
                {streaming && (
                  <div className="flex flex-col items-start">
                    <div className="w-full rounded-xl px-4 py-3 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
                      {streamingText ? (
                        <MarkdownRenderer content={streamingText} />
                      ) : (
                        <p className="text-sm text-neutral-500">
                          {useRag
                            ? "Searching knowledge base and generating grounded answer..."
                            : "Generating response..."}
                        </p>
                      )}
                      {streamingCitations.length > 0 && (
                        <p className="mt-2 pt-2 border-t border-neutral-100 dark:border-neutral-800 text-xs text-neutral-500">
                          Retrieved {streamingCitations.length} matching source passage(s).
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {/* Regenerate & Follow-up Suggestions */}
                {!streaming && messages.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap gap-2">
                      {suggestions.map((sug) => (
                        <button
                          key={sug}
                          type="button"
                          onClick={() => handleSend(sug)}
                          className="px-3 py-1.5 rounded-lg text-xs bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 hover:border-blue-500 text-neutral-700 dark:text-neutral-300 transition-colors"
                        >
                          {sug}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={handleRegenerate}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200/70 dark:hover:bg-neutral-800 transition-colors whitespace-nowrap"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Regenerate</span>
                    </button>
                  </div>
                )}
              </>
            )}
            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Editable Voice Transcript Preview Bar */}
        {(transcriptPreview || isTranscribing || isRecording) && (
          <div className="px-4 lg:px-8 py-2.5 bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800">
            <div className="max-w-3xl mx-auto">
              {isRecording ? (
                <div className="flex items-center justify-between gap-4 text-xs">
                  <div className="flex items-center gap-3">
                    <span className="font-medium text-red-600 dark:text-red-400">
                      Recording audio...
                    </span>
                    <div className="w-32 h-2 rounded-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden">
                      <div
                        className="h-full bg-blue-600 transition-all duration-75"
                        style={{ width: `${Math.max(8, Math.round(audioLevel * 100))}%` }}
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleVoiceRecord}
                    className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-medium"
                  >
                    Stop &amp; Transcribe
                  </button>
                </div>
              ) : isTranscribing ? (
                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  Transcribing speech with Sarvam Saaras v4...
                </p>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-neutral-500">
                    <span>
                      Transcript Preview ({detectedVoiceLang || language}) — review or edit before sending
                    </span>
                    <button
                      type="button"
                      onClick={() => setTranscriptPreview("")}
                      className="text-neutral-500 hover:text-neutral-900"
                    >
                      Discard
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={transcriptPreview}
                      onChange={(e) => setTranscriptPreview(e.target.value)}
                      className="flex-1 px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
                    />
                    <button
                      type="button"
                      onClick={() => handleSend(transcriptPreview)}
                      className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap"
                    >
                      Send Transcript
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Composer */}
        <div className="p-4 lg:px-8 bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="max-w-3xl mx-auto flex items-end gap-2"
          >
            <button
              type="button"
              onClick={handleToggleVoiceRecord}
              disabled={isTranscribing || streaming}
              className={`p-3 rounded-lg border transition-colors shrink-0 ${
                isRecording
                  ? "border-red-500 bg-red-50 dark:bg-red-950/60 text-red-600"
                  : "border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              }`}
              title={isRecording ? "Stop recording" : "Voice input (Saaras v4)"}
              aria-label={isRecording ? "Stop recording" : "Start voice recording"}
            >
              <Mic className="w-4 h-4" />
            </button>

            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              rows={1}
              placeholder={
                useRag
                  ? "Ask a question grounded in your Knowledge Base..."
                  : "Message Nami... (Enter to send, Shift+Enter for new line)"
              }
              className="flex-1 px-4 py-2.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm focus:outline-none focus:border-blue-500 resize-none max-h-40"
            />

            {streaming ? (
              <button
                type="button"
                onClick={handleStopGeneration}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-950 text-sm font-medium shrink-0 whitespace-nowrap"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium transition-colors shrink-0 whitespace-nowrap"
              >
                <Send className="w-4 h-4" />
                <span>Send</span>
              </button>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
