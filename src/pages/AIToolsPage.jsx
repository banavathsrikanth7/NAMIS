import { useEffect, useState } from "react";
import {
  BookMarked,
  Check,
  Copy,
  FileDiff,
  FileText,
  GraduationCap,
  HelpCircle,
  Layers,
  ListChecks,
  Sparkles,
  X,
} from "lucide-react";
import MarkdownRenderer from "../components/MarkdownRenderer";
import { useAuth } from "../context/AuthContext";
import { apiFetch } from "../services/apiClient";

const TOOLS = [
  {
    id: "summarize",
    label: "Executive Summary",
    desc: "Structured overview, key takeaways, and action items",
    icon: FileText,
  },
  {
    id: "explain_beginner",
    label: "Explain for Beginners",
    desc: "Plain-language breakdown with intuitive analogies",
    icon: GraduationCap,
  },
  {
    id: "extract_facts",
    label: "Extract Facts & Entities",
    desc: "Dates, people, organizations, metrics, and key facts",
    icon: ListChecks,
  },
  {
    id: "generate_faqs",
    label: "Generate FAQs",
    desc: "Grounded Q&A pairs with source references",
    icon: HelpCircle,
  },
  {
    id: "generate_quiz",
    label: "Interactive Quiz",
    desc: "5 multiple-choice questions with instant grading",
    icon: Sparkles,
  },
  {
    id: "generate_flashcards",
    label: "Study Flashcards",
    desc: "8 flip-to-reveal active recall cards",
    icon: Layers,
  },
  {
    id: "study_notes",
    label: "Study Notes",
    desc: "Hierarchical Markdown outline & definitions",
    icon: BookMarked,
  },
  {
    id: "compare_documents",
    label: "Compare Two Documents",
    desc: "Side-by-side differences, overlaps, and synthesis",
    icon: FileDiff,
  },
];

export default function AIToolsPage() {
  const { preferences, capabilities } = useAuth();
  const [documents, setDocuments] = useState([]);
  const [selectedDocIds, setSelectedDocIds] = useState([]);
  const [selectedTool, setSelectedTool] = useState("summarize");
  const [provider, setProvider] = useState(preferences.preferredProvider || "gemini");
  const [languageCode, setLanguageCode] = useState(preferences.preferredLanguage || "en-IN");
  const [focusPrompt, setFocusPrompt] = useState("");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  // Interactive Quiz & Flashcard states
  const [quizAnswers, setQuizAnswers] = useState({});
  const [flippedCards, setFlippedCards] = useState({});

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

  useEffect(() => {
    apiFetch("/documents?status=COMPLETED")
      .then((docs) => {
        setDocuments(docs);
        if (docs.length > 0) {
          setSelectedDocIds([docs[0].id]);
        }
      })
      .catch((err) => setError(err.message));
  }, []);

  const toggleDoc = (id) => {
    setSelectedDocIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id].slice(-4)
    );
  };

  const handleRunTool = async () => {
    setError("");
    if (selectedDocIds.length === 0) {
      setError("Select at least one completed document.");
      return;
    }
    if (selectedTool === "compare_documents" && selectedDocIds.length < 2) {
      setError("Select two completed documents to compare.");
      return;
    }

    setRunning(true);
    setResult(null);
    setQuizAnswers({});
    setFlippedCards({});

    try {
      const res = await apiFetch("/tools/run", {
        method: "POST",
        body: {
          tool: selectedTool,
          documentIds: selectedDocIds,
          provider,
          languageCode,
          focusPrompt: focusPrompt.trim() || undefined,
        },
      });
      setResult(res);
    } catch (err) {
      setError(err.message || "Document analysis failed.");
    } finally {
      setRunning(false);
    }
  };

  const handleCopy = async () => {
    if (!result?.text) return;
    try {
      await navigator.clipboard.writeText(result.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const structured = result?.structured;

  return (
    <div className="max-w-6xl w-full mx-auto px-6 py-8 space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-neutral-950 dark:text-neutral-50">
          AI Document Intelligence Tools
        </h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
          Run structured summaries, quizzes, flashcards, entity extraction, FAQs, and comparisons strictly grounded in your indexed documents.
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 text-sm text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={() => setError("")} aria-label="Dismiss">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Config Column */}
        <div className="lg:col-span-4 space-y-5">
          {/* Document Selector */}
          <div className="p-5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-3">
            <h2 className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
              1. Select Completed Documents ({selectedDocIds.length} selected)
            </h2>
            {documents.length === 0 ? (
              <p className="text-xs text-neutral-500">
                No completed documents available. Upload and index documents in Knowledge Base first.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-52 overflow-y-auto">
                {documents.map((doc) => {
                  const checked = selectedDocIds.includes(doc.id);
                  return (
                    <label
                      key={doc.id}
                      className={`flex items-center gap-2.5 p-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                        checked
                          ? "border-blue-600 bg-blue-50/60 dark:bg-blue-950/40"
                          : "border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800/50"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleDoc(doc.id)}
                      />
                      <span className="truncate font-medium">{doc.filename}</span>
                      <span className="ml-auto font-mono text-neutral-400 shrink-0">
                        {doc.chunkCount}c
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* Tool Picker */}
          <div className="p-5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-3">
            <h2 className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
              2. Choose Analysis Tool
            </h2>
            <div className="space-y-1.5">
              {TOOLS.map(({ id, label, desc, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSelectedTool(id)}
                  className={`w-full text-left p-2.5 rounded-lg border transition-colors ${
                    selectedTool === id
                      ? "border-blue-600 bg-blue-50/60 dark:bg-blue-950/40"
                      : "border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800/50"
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                    <Icon className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span>{label}</span>
                  </div>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                    {desc}
                  </p>
                </button>
              ))}
            </div>
          </div>

          {/* Execution Options */}
          <div className="p-5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-neutral-600 dark:text-neutral-400">Provider</span>
                <select
                  value={provider}
                  onChange={(e) => setProvider(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
                >
                  <option value="gemini">Gemini</option>
                  <option value="sarvam">Sarvam AI</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-neutral-600 dark:text-neutral-400">Language</span>
                <select
                  value={languageCode}
                  onChange={(e) => setLanguageCode(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
                >
                  {languages.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-neutral-600 dark:text-neutral-400">
                Optional Focus Instruction
              </span>
              <input
                type="text"
                value={focusPrompt}
                onChange={(e) => setFocusPrompt(e.target.value)}
                placeholder="e.g., Focus on security requirements or chapter 3..."
                className="w-full px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
              />
            </label>

            <button
              type="button"
              onClick={handleRunTool}
              disabled={running || selectedDocIds.length === 0}
              className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium"
            >
              {running ? "Analyzing..." : "Run Analysis"}
            </button>
          </div>
        </div>

        {/* Right Result Column */}
        <div className="lg:col-span-8">
          <div className="p-6 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 min-h-[520px] space-y-4">
            <div className="flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                  Analysis Output
                </h2>
                {result && (
                  <p className="text-xs text-neutral-500 font-mono tabular-nums mt-0.5">
                    {result.model} · {(result.latencyMs / 1000).toFixed(1)}s ·{" "}
                    {result.documents?.map((d) => d.filename).join(", ")}
                  </p>
                )}
              </div>
              {result && (
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 text-xs font-medium"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? "Copied" : "Copy"}</span>
                </button>
              )}
            </div>

            {running ? (
              <p className="text-sm text-neutral-500 py-12 text-center">
                Processing selected document chunks with {provider}...
              </p>
            ) : !result ? (
              <p className="text-sm text-neutral-500 py-12 text-center">
                Select one or more documents and run a tool to see grounded results here.
              </p>
            ) : result.tool === "generate_quiz" && Array.isArray(structured?.questions) ? (
              <div className="space-y-5">
                {structured.title && (
                  <h3 className="text-base font-semibold">{structured.title}</h3>
                )}
                {structured.questions.map((q, qIdx) => {
                  const chosen = quizAnswers[qIdx];
                  const answered = chosen !== undefined;
                  return (
                    <div
                      key={qIdx}
                      className="p-4 rounded-lg border border-neutral-200 dark:border-neutral-800 space-y-3"
                    >
                      <p className="text-sm font-medium">
                        {qIdx + 1}. {q.question}
                      </p>
                      <div className="space-y-1.5">
                        {(q.options || []).map((opt, optIdx) => {
                          const isSelected = chosen === optIdx;
                          const isCorrect = optIdx === q.correctIndex;
                          let style =
                            "border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800";
                          if (answered && isCorrect) {
                            style =
                              "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300";
                          } else if (answered && isSelected && !isCorrect) {
                            style =
                              "border-red-500 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300";
                          }
                          return (
                            <button
                              key={optIdx}
                              type="button"
                              onClick={() =>
                                setQuizAnswers((prev) => ({ ...prev, [qIdx]: optIdx }))
                              }
                              className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition-colors ${style}`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                      {answered && q.explanation && (
                        <p className="text-xs text-neutral-600 dark:text-neutral-400 pt-1">
                          Explanation: {q.explanation}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : result.tool === "generate_flashcards" && Array.isArray(structured?.cards) ? (
              <div className="space-y-4">
                {structured.deckTitle && (
                  <h3 className="text-base font-semibold">{structured.deckTitle}</h3>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {structured.cards.map((card, idx) => {
                    const flipped = Boolean(flippedCards[idx]);
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() =>
                          setFlippedCards((prev) => ({ ...prev, [idx]: !prev[idx] }))
                        }
                        className="text-left p-4 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 hover:border-blue-500 transition-colors min-h-[140px] flex flex-col justify-between"
                      >
                        <span className="text-[11px] font-mono text-neutral-500">
                          Card {idx + 1} · {card.topic || "Study"} ·{" "}
                          {flipped ? "Answer" : "Tap to flip"}
                        </span>
                        <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100 mt-2">
                          {flipped ? card.back : card.front}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : result.tool === "generate_faqs" && Array.isArray(structured?.faqs) ? (
              <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {structured.faqs.map((item, idx) => (
                  <div key={idx} className="py-3.5 space-y-1">
                    <p className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                      {item.question}
                    </p>
                    <p className="text-sm text-neutral-700 dark:text-neutral-300 leading-relaxed">
                      {item.answer}
                    </p>
                    {item.sourceRef && (
                      <p className="text-xs text-neutral-500 font-mono">
                        Source: {item.sourceRef}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            ) : result.tool === "extract_facts" && structured ? (
              <div className="space-y-5 text-sm">
                {structured.summary && (
                  <p className="text-neutral-700 dark:text-neutral-300">
                    {structured.summary}
                  </p>
                )}
                {Array.isArray(structured.keyFacts) && structured.keyFacts.length > 0 && (
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                      Key Facts
                    </h3>
                    <ul className="list-disc pl-5 space-y-1">
                      {structured.keyFacts.map((fact, i) => (
                        <li key={i}>{fact}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {Array.isArray(structured.dates) && structured.dates.length > 0 && (
                    <div className="space-y-1.5">
                      <h3 className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                        Dates &amp; Timeline
                      </h3>
                      <div className="space-y-1 text-xs">
                        {structured.dates.map((d, i) => (
                          <p key={i}>
                            <span className="font-mono font-semibold">{d.date}</span> —{" "}
                            {d.context}
                          </p>
                        ))}
                      </div>
                    </div>
                  )}
                  {Array.isArray(structured.peopleAndOrganizations) &&
                    structured.peopleAndOrganizations.length > 0 && (
                      <div className="space-y-1.5">
                        <h3 className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                          People &amp; Organizations
                        </h3>
                        <div className="space-y-1 text-xs">
                          {structured.peopleAndOrganizations.map((p, i) => (
                            <p key={i}>
                              <span className="font-semibold">{p.name}</span> — {p.role}
                            </p>
                          ))}
                        </div>
                      </div>
                    )}
                </div>
              </div>
            ) : (
              <MarkdownRenderer content={result.text} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
