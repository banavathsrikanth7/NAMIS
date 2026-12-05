import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  FolderPlus,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { apiFetch } from "../services/apiClient";

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function KnowledgeBasePage() {
  const [activeTab, setActiveTab] = useState("documents"); // documents | collections | debugger
  const [documents, setDocuments] = useState([]);
  const [collections, setCollections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Filters & upload config
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [collectionFilter, setCollectionFilter] = useState("");
  const [uploadCollectionId, setUploadCollectionId] = useState("");
  const [chunkSize, setChunkSize] = useState(1000);
  const [chunkOverlap, setChunkOverlap] = useState(200);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Document preview modal
  const [previewDoc, setPreviewDoc] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  // New collection form
  const [newColName, setNewColName] = useState("");
  const [newColDesc, setNewColDesc] = useState("");

  // Retrieval Debugger state
  const [debugQuery, setDebugQuery] = useState("");
  const [debugTopK, setDebugTopK] = useState(5);
  const [debugMinSim, setDebugMinSim] = useState(0.2);
  const [debugCollectionId, setDebugCollectionId] = useState("");
  const [debugResult, setDebugResult] = useState(null);
  const [debugging, setDebugging] = useState(false);

  const fileInputRef = useRef(null);

  const loadData = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set("search", search.trim());
      if (statusFilter !== "ALL") qs.set("status", statusFilter);
      if (collectionFilter) qs.set("collectionId", collectionFilter);

      const [docsRes, colsRes] = await Promise.all([
        apiFetch(`/documents?${qs.toString()}`),
        apiFetch("/collections"),
      ]);
      setDocuments(docsRes);
      setCollections(colsRes);
    } catch (err) {
      setError(err.message || "Failed to load knowledge base.");
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, collectionFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Poll automatically while any document is PENDING or PROCESSING
  useEffect(() => {
    const hasPending = documents.some(
      (d) => d.status === "PENDING" || d.status === "PROCESSING"
    );
    if (!hasPending) return undefined;
    const timer = setInterval(() => {
      loadData();
    }, 2500);
    return () => clearInterval(timer);
  }, [documents, loadData]);

  const handleUploadFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    setUploading(true);
    setError("");
    setNotice("");

    try {
      const formData = new FormData();
      files.slice(0, 5).forEach((f) => formData.append("files", f));
      if (uploadCollectionId) formData.append("collectionId", uploadCollectionId);
      formData.append("chunkSize", String(chunkSize));
      formData.append("chunkOverlap", String(chunkOverlap));

      const res = await apiFetch("/documents/upload", {
        method: "POST",
        body: formData,
      });

      const failed = (res.results || []).filter((r) => r.error);
      const succeeded = (res.results || []).filter((r) => r.document);

      if (succeeded.length > 0) {
        setNotice(
          `Queued ${succeeded.length} document(s) for extraction, chunking, and pgvector embedding.`
        );
      }
      if (failed.length > 0) {
        setError(failed.map((f) => `${f.filename}: ${f.error}`).join(" | "));
      }
      await loadData();
    } catch (err) {
      setError(err.message || "Upload failed.");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handlePreview = async (docId) => {
    setPreviewLoading(true);
    setPreviewDoc({ loading: true });
    try {
      const detail = await apiFetch(`/documents/${docId}`);
      setPreviewDoc(detail);
    } catch (err) {
      setError(err.message || "Failed to load document preview.");
      setPreviewDoc(null);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleReprocess = async (docId) => {
    setError("");
    try {
      await apiFetch(`/documents/${docId}/reprocess`, {
        method: "POST",
        body: { chunkSize, chunkOverlap },
      });
      setNotice("Document queued for reprocessing.");
      loadData();
    } catch (err) {
      setError(err.message || "Reprocess failed.");
    }
  };

  const handleDeleteDoc = async (docId) => {
    setError("");
    try {
      await apiFetch(`/documents/${docId}`, { method: "DELETE" });
      if (previewDoc?.document?.id === docId) setPreviewDoc(null);
      loadData();
    } catch (err) {
      setError(err.message || "Failed to delete document.");
    }
  };

  const handleCreateCollection = async (e) => {
    e.preventDefault();
    if (!newColName.trim()) return;
    setError("");
    try {
      await apiFetch("/collections", {
        method: "POST",
        body: { name: newColName.trim(), description: newColDesc.trim() },
      });
      setNewColName("");
      setNewColDesc("");
      loadData();
    } catch (err) {
      setError(err.message || "Failed to create collection.");
    }
  };

  const handleDeleteCollection = async (id) => {
    try {
      await apiFetch(`/collections/${id}`, { method: "DELETE" });
      loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleToggleCollectionDoc = async (collectionId, documentId, isMember) => {
    try {
      await apiFetch(`/collections/${collectionId}/documents`, {
        method: "POST",
        body: { documentId, action: isMember ? "remove" : "add" },
      });
      loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRunRetrievalDebug = async (e) => {
    e.preventDefault();
    if (!debugQuery.trim()) return;
    setDebugging(true);
    setError("");
    try {
      const res = await apiFetch("/documents/inspect-retrieval", {
        method: "POST",
        body: {
          query: debugQuery.trim(),
          topK: Number(debugTopK),
          minSimilarity: Number(debugMinSim),
          collectionId: debugCollectionId ? Number(debugCollectionId) : null,
        },
      });
      setDebugResult(res);
    } catch (err) {
      setError(err.message || "Retrieval inspection failed.");
    } finally {
      setDebugging(false);
    }
  };

  return (
    <div className="max-w-6xl w-full mx-auto px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-950 dark:text-neutral-50">
            Knowledge Base
          </h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
            Upload, index, organize, and inspect semantic vector retrieval across your private documents.
          </p>
        </div>

        {/* Segmented Tabs */}
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 self-start">
          {[
            { id: "documents", label: "Documents" },
            { id: "collections", label: "Collections" },
            { id: "debugger", label: "Retrieval Debugger" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === tab.id
                  ? "bg-white dark:bg-neutral-800 text-neutral-950 dark:text-neutral-50 shadow-sm"
                  : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 text-sm text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={() => setError("")} aria-label="Dismiss">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/50 text-sm text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label="Dismiss">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {activeTab === "documents" && (
        <div className="space-y-6">
          {/* Drag-and-drop Upload Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              handleUploadFiles(e.dataTransfer.files);
            }}
            className={`p-6 rounded-xl border-2 border-dashed transition-colors bg-white dark:bg-neutral-900 ${
              isDragging
                ? "border-blue-500 bg-blue-50/40 dark:bg-blue-950/20"
                : "border-neutral-300 dark:border-neutral-700"
            }`}
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <Upload className="w-5 h-5 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                    Drag and drop documents here, or browse files
                  </p>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                    Supports PDF (including scanned OCR), DOCX, TXT, Markdown, and CSV · Up to 15 MB per file · Up to 5 files at once
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  value={uploadCollectionId}
                  onChange={(e) => setUploadCollectionId(e.target.value)}
                  className="px-2.5 py-2 rounded-lg text-xs border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
                  aria-label="Target collection"
                >
                  <option value="">No Collection</option>
                  {collections.map((c) => (
                    <option key={c.id} value={c.id}>
                      Add to: {c.name}
                    </option>
                  ))}
                </select>

                <label className="inline-flex items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-400">
                  <span>Chunk:</span>
                  <input
                    type="number"
                    min={200}
                    max={4000}
                    step={100}
                    value={chunkSize}
                    onChange={(e) => setChunkSize(Number(e.target.value))}
                    className="w-20 px-2 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 font-mono tabular-nums"
                  />
                </label>

                <label className="inline-flex items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-400">
                  <span>Overlap:</span>
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    step={50}
                    value={chunkOverlap}
                    onChange={(e) => setChunkOverlap(Number(e.target.value))}
                    className="w-16 px-2 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 font-mono tabular-nums"
                  />
                </label>

                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.docx,.txt,.md,.markdown,.csv"
                  onChange={(e) => handleUploadFiles(e.target.files)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-medium whitespace-nowrap"
                >
                  {uploading ? "Uploading..." : "Select Files"}
                </button>
              </div>
            </div>
          </div>

          {/* Search & Status Filters */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search uploaded documents by filename..."
                className="w-full pl-9 pr-3 py-2 rounded-lg text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 focus:outline-none focus:border-blue-500"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 rounded-lg text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800"
            >
              <option value="ALL">All Statuses</option>
              <option value="COMPLETED">Completed</option>
              <option value="PROCESSING">Processing</option>
              <option value="PENDING">Pending</option>
              <option value="FAILED">Failed</option>
            </select>

            <select
              value={collectionFilter}
              onChange={(e) => setCollectionFilter(e.target.value)}
              className="px-3 py-2 rounded-lg text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800"
            >
              <option value="">All Collections</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          {/* Documents Table */}
          <div className="rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500 dark:text-neutral-400">
                  <th className="py-3 px-4 font-medium">Document</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Size</th>
                  <th className="py-3 px-4 font-medium text-right">Pages</th>
                  <th className="py-3 px-4 font-medium text-right">Chunks</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-neutral-500">
                      Loading documents...
                    </td>
                  </tr>
                ) : documents.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-neutral-500">
                      No documents found. Upload a PDF, DOCX, TXT, Markdown, or CSV file above to begin indexing.
                    </td>
                  </tr>
                ) : (
                  documents.map((doc) => (
                    <tr
                      key={doc.id}
                      className="hover:bg-neutral-50 dark:hover:bg-neutral-800/40 transition-colors"
                    >
                      <td className="py-3 px-4 max-w-xs">
                        <p className="font-medium text-neutral-900 dark:text-neutral-100 truncate">
                          {doc.filename}
                        </p>
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">
                          {new Date(doc.createdAt).toLocaleDateString()}
                          {doc.ocrUsed ? " · OCR extracted" : ""}
                        </p>
                        {doc.status === "FAILED" && doc.errorMessage && (
                          <p className="text-xs text-red-600 dark:text-red-400 mt-1">
                            {doc.errorMessage}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                          {doc.status === "COMPLETED" && (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              <span className="text-emerald-700 dark:text-emerald-400">
                                Completed
                              </span>
                            </>
                          )}
                          {(doc.status === "PENDING" || doc.status === "PROCESSING") && (
                            <>
                              <Loader2 className="w-3.5 h-3.5 text-amber-600 animate-spin" />
                              <span className="text-amber-700 dark:text-amber-400">
                                {doc.latestJob?.stage || doc.status}
                              </span>
                            </>
                          )}
                          {doc.status === "FAILED" && (
                            <>
                              <AlertCircle className="w-3.5 h-3.5 text-red-600" />
                              <span className="text-red-700 dark:text-red-400">
                                Failed
                              </span>
                            </>
                          )}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-neutral-600 dark:text-neutral-400">
                        {formatBytes(doc.fileSizeBytes)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-neutral-600 dark:text-neutral-400">
                        {doc.pageCount}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-neutral-600 dark:text-neutral-400">
                        {doc.chunkCount}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handlePreview(doc.id)}
                            className="p-1.5 rounded-md text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                            title="Preview document & chunks"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReprocess(doc.id)}
                            className="p-1.5 rounded-md text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                            title="Reprocess chunks & embeddings"
                          >
                            <RefreshCw className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteDoc(doc.id)}
                            className="p-1.5 rounded-md text-neutral-600 dark:text-neutral-400 hover:text-red-600 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                            title="Delete document"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === "collections" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateCollection}
            className="lg:col-span-4 p-5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-4 self-start"
          >
            <div className="flex items-center gap-2 text-sm font-semibold">
              <FolderPlus className="w-4 h-4 text-blue-600" />
              <span>Create Collection</span>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                Collection Name
              </label>
              <input
                type="text"
                value={newColName}
                onChange={(e) => setNewColName(e.target.value)}
                placeholder="e.g., Product Specs, Legal Contracts"
                className="w-full px-3 py-2 rounded-lg text-sm border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                Description
              </label>
              <textarea
                rows={3}
                value={newColDesc}
                onChange={(e) => setNewColDesc(e.target.value)}
                placeholder="What documents belong in this knowledge group?"
                className="w-full px-3 py-2 rounded-lg text-sm border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
              />
            </div>
            <button
              type="submit"
              disabled={!newColName.trim()}
              className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium"
            >
              Create Collection
            </button>
          </form>

          <div className="lg:col-span-8 space-y-4">
            {collections.length === 0 ? (
              <div className="p-8 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-center text-sm text-neutral-500">
                No collections yet. Create a collection to scope RAG queries to specific document sets.
              </div>
            ) : (
              collections.map((col) => (
                <div
                  key={col.id}
                  className="p-5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-3"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">
                        {col.name}
                      </h3>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                        {col.description || "No description"} · {col.documentCount} document(s)
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteCollection(col.id)}
                      className="p-1.5 rounded-md text-neutral-500 hover:text-red-600 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                      title="Delete collection"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {documents.length > 0 && (
                    <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 space-y-1.5">
                      <p className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                        Assign Documents
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {documents.map((doc) => {
                          const isMember = col.documentIds?.includes(doc.id);
                          return (
                            <button
                              key={doc.id}
                              type="button"
                              onClick={() =>
                                handleToggleCollectionDoc(col.id, doc.id, isMember)
                              }
                              className={`px-2.5 py-1 rounded-md text-xs border transition-colors ${
                                isMember
                                  ? "border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-medium"
                                  : "border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-400 hover:border-neutral-400"
                              }`}
                            >
                              {isMember ? "✓ " : "+ "}
                              {doc.filename}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {activeTab === "debugger" && (
        <div className="space-y-6">
          <form
            onSubmit={handleRunRetrievalDebug}
            className="p-5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-4"
          >
            <div>
              <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                pgvector Semantic Retrieval Inspector
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                Test cosine similarity matching directly against your indexed 768-dimensional document chunks.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={debugQuery}
                onChange={(e) => setDebugQuery(e.target.value)}
                placeholder="Enter a test query to inspect retrieved chunks and similarity scores..."
                className="flex-1 px-3.5 py-2.5 rounded-lg text-sm border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
              />
              <button
                type="submit"
                disabled={debugging || !debugQuery.trim()}
                className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium whitespace-nowrap"
              >
                {debugging ? "Searching..." : "Run Retrieval"}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-neutral-600 dark:text-neutral-400">
              <label className="inline-flex items-center gap-2">
                <span>Top-K:</span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={debugTopK}
                  onChange={(e) => setDebugTopK(Number(e.target.value))}
                  className="w-16 px-2 py-1 rounded border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 font-mono tabular-nums"
                />
              </label>

              <label className="inline-flex items-center gap-2">
                <span>Min Similarity:</span>
                <input
                  type="number"
                  min={0}
                  max={1}
                  step={0.05}
                  value={debugMinSim}
                  onChange={(e) => setDebugMinSim(Number(e.target.value))}
                  className="w-20 px-2 py-1 rounded border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 font-mono tabular-nums"
                />
              </label>

              <select
                value={debugCollectionId}
                onChange={(e) => setDebugCollectionId(e.target.value)}
                className="px-2.5 py-1 rounded border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
              >
                <option value="">All Collections</option>
                {collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </form>

          {debugResult && (
            <div className="space-y-3">
              <p className="text-xs text-neutral-600 dark:text-neutral-400 font-mono tabular-nums">
                Matched {debugResult.totalMatches} chunk(s) in {debugResult.latencyMs}ms · threshold ≥ {debugResult.minSimilarity}
              </p>

              {debugResult.chunks.length === 0 ? (
                <div className="p-6 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-sm text-neutral-500">
                  No chunks exceeded the similarity threshold for this query.
                </div>
              ) : (
                debugResult.chunks.map((chunk, i) => (
                  <div
                    key={chunk.chunkId}
                    className="p-4 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                        #{i + 1} · {chunk.filename}
                      </span>
                      <span className="font-mono tabular-nums text-blue-600 dark:text-blue-400">
                        Similarity {(chunk.similarity * 100).toFixed(1)}% ·{" "}
                        {chunk.pageNumber ? `Page ${chunk.pageNumber}` : `Chunk ${chunk.chunkIndex + 1}`}
                      </span>
                    </div>
                    <p className="text-sm text-neutral-700 dark:text-neutral-300 leading-relaxed whitespace-pre-wrap">
                      {chunk.content}
                    </p>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {/* Document Preview Modal */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-3xl max-h-[85vh] rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h3 className="text-base font-semibold truncate">
                  {previewLoading ? "Loading..." : previewDoc.document?.filename}
                </h3>
                {previewDoc.document && (
                  <p className="text-xs text-neutral-500 font-mono tabular-nums mt-0.5">
                    {previewDoc.document.status} · {previewDoc.document.pageCount} pages ·{" "}
                    {previewDoc.document.chunkCount} chunks · {previewDoc.document.charCount} chars
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                className="p-1.5 rounded-md hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-sm">
              {previewLoading ? (
                <p className="text-neutral-500">Loading document details...</p>
              ) : (
                <>
                  {previewDoc.document?.errorMessage && (
                    <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                      Processing error: {previewDoc.document.errorMessage}
                    </div>
                  )}

                  {previewDoc.chunks?.length > 0 && (
                    <div className="space-y-2.5">
                      <h4 className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                        Indexed Chunks ({previewDoc.chunks.length})
                      </h4>
                      <div className="space-y-2">
                        {previewDoc.chunks.slice(0, 20).map((ch) => (
                          <div
                            key={ch.id}
                            className="p-3 rounded-lg bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-1"
                          >
                            <p className="text-[11px] font-mono text-neutral-500 tabular-nums">
                              Chunk #{ch.chunkIndex + 1} ·{" "}
                              {ch.pageNumber ? `Page ${ch.pageNumber}` : "No page"} · ~{ch.tokenEstimate} tokens
                            </p>
                            <p className="text-xs text-neutral-700 dark:text-neutral-300 whitespace-pre-wrap">
                              {ch.content}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {previewDoc.jobs?.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                        Processing Job History
                      </h4>
                      <div className="divide-y divide-neutral-100 dark:divide-neutral-800 border border-neutral-200 dark:border-neutral-800 rounded-lg text-xs">
                        {previewDoc.jobs.map((job) => (
                          <div key={job.id} className="px-3 py-2 flex items-center justify-between">
                            <span>
                              Job #{job.id} · {job.status} ({job.stage})
                            </span>
                            <span className="font-mono text-neutral-500">
                              {new Date(job.createdAt).toLocaleString()}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
