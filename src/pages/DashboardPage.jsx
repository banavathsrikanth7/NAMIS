import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowUpRight,
  BookOpen,
  FileText,
  FolderOpen,
  MessageSquare,
  Mic,
  Plus,
  Wrench,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { apiFetch } from "../services/apiClient";

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function DashboardPage() {
  const { profile, firebaseUser } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    apiFetch("/dashboard")
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err.message || "Unable to load workspace summary.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const firstName =
    (profile?.name || firebaseUser?.displayName || "there").split(" ")[0];

  const stats = data?.stats || {
    conversations: 0,
    documentsTotal: 0,
    documentsCompleted: 0,
    indexedChunks: 0,
    collections: 0,
  };

  return (
    <div className="max-w-6xl w-full mx-auto px-6 py-8 space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-950 dark:text-neutral-50">
            Welcome back, {firstName}
          </h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
            Manage conversations, grounded knowledge documents, multilingual voice workflows, and AI analysis tools.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate("/chat", { state: { newChatTrigger: Date.now() } })}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors self-start sm:self-auto whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>Start New Chat</span>
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* 4-column KPI strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: "Conversations",
            value: stats.conversations,
            sub: "Active chat threads",
            icon: MessageSquare,
          },
          {
            label: "Documents Ready",
            value: `${stats.documentsCompleted} / ${stats.documentsTotal}`,
            sub: "Indexed in Knowledge Base",
            icon: FileText,
          },
          {
            label: "Vector Chunks",
            value: stats.indexedChunks,
            sub: "768-dim pgvector entries",
            icon: BookOpen,
          },
          {
            label: "Collections",
            value: stats.collections,
            sub: "Organized document groups",
            icon: FolderOpen,
          },
        ].map(({ label, value, sub, icon: Icon }) => (
          <div
            key={label}
            className="p-5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-2"
          >
            <div className="flex items-center justify-between text-neutral-500 dark:text-neutral-400">
              <span className="text-xs font-medium">{label}</span>
              <Icon className="w-4 h-4" />
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums text-neutral-950 dark:text-neutral-50">
              {loading ? "—" : value}
            </p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">{sub}</p>
          </div>
        ))}
      </section>

      {/* Quick Actions */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          Quick Actions
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            {
              title: "Chat with Knowledge",
              desc: "Stream cited answers from Gemini or Sarvam",
              icon: MessageSquare,
              to: "/chat",
            },
            {
              title: "Upload Documents",
              desc: "PDF, DOCX, Markdown, TXT, CSV with OCR",
              icon: BookOpen,
              to: "/knowledge",
            },
            {
              title: "Voice & Translate",
              desc: "Saaras v4 STT, Bulbul v4 Flash TTS, 8 languages",
              icon: Mic,
              to: "/voice",
            },
            {
              title: "AI Document Tools",
              desc: "Summaries, quizzes, flashcards, entity extraction",
              icon: Wrench,
              to: "/tools",
            },
          ].map(({ title, desc, icon: Icon, to }) => (
            <button
              key={title}
              type="button"
              onClick={() => navigate(to)}
              className="text-left p-4 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 hover:border-neutral-300 dark:hover:border-neutral-700 transition-colors group"
            >
              <div className="flex items-center justify-between mb-2">
                <Icon className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <ArrowUpRight className="w-4 h-4 text-neutral-400 group-hover:text-neutral-700 dark:group-hover:text-neutral-200 transition-colors" />
              </div>
              <p className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                {title}
              </p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                {desc}
              </p>
            </button>
          ))}
        </div>
      </section>

      {/* Two-column Recent Tables */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent Conversations */}
        <div className="rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              Recent Conversations
            </h2>
            <button
              type="button"
              onClick={() => navigate("/chat")}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              Open Chat
            </button>
          </div>
          <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {loading ? (
              <div className="p-5 text-sm text-neutral-500">Loading conversations...</div>
            ) : !data?.recentConversations?.length ? (
              <div className="p-6 text-center space-y-2">
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  No conversations yet.
                </p>
                <button
                  type="button"
                  onClick={() => navigate("/chat")}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  Start your first conversation
                </button>
              </div>
            ) : (
              data.recentConversations.map((conv) => (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() =>
                    navigate("/chat", { state: { conversationId: conv.id } })
                  }
                  className="w-full text-left px-5 py-3 hover:bg-neutral-50 dark:hover:bg-neutral-800/50 transition-colors flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                      {conv.title}
                    </p>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                      {conv.folder} · {conv.provider} · {conv.language}
                    </p>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-neutral-400 shrink-0">
                    {formatDate(conv.updatedAt)}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Recent Documents */}
        <div className="rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              Recent Knowledge Documents
            </h2>
            <button
              type="button"
              onClick={() => navigate("/knowledge")}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              Manage All
            </button>
          </div>
          <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {loading ? (
              <div className="p-5 text-sm text-neutral-500">Loading documents...</div>
            ) : !data?.recentDocuments?.length ? (
              <div className="p-6 text-center space-y-2">
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  No documents uploaded yet.
                </p>
                <button
                  type="button"
                  onClick={() => navigate("/knowledge")}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  Upload your first document
                </button>
              </div>
            ) : (
              data.recentDocuments.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => navigate("/knowledge")}
                  className="w-full text-left px-5 py-3 hover:bg-neutral-50 dark:hover:bg-neutral-800/50 transition-colors flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                      {doc.filename}
                    </p>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 tabular-nums">
                      {formatBytes(doc.fileSizeBytes)} · {doc.chunkCount} chunks ·{" "}
                      <span
                        className={
                          doc.status === "COMPLETED"
                            ? "text-emerald-600 dark:text-emerald-400 font-medium"
                            : doc.status === "FAILED"
                            ? "text-red-600 dark:text-red-400 font-medium"
                            : "text-amber-600 dark:text-amber-400 font-medium"
                        }
                      >
                        {doc.status}
                      </span>
                    </p>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-neutral-400 shrink-0">
                    {formatDate(doc.createdAt)}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
