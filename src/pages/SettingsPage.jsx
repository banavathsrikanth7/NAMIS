import { useEffect, useState } from "react";
import { Check, Plus, Trash2 } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { apiFetch } from "../services/apiClient";

export default function SettingsPage() {
  const { preferences, capabilities, profile, savePreferences } = useAuth();

  const [form, setForm] = useState(preferences);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState("");

  // Memories
  const [memories, setMemories] = useState([]);
  const [newMemory, setNewMemory] = useState("");
  const [memoryCategory, setMemoryCategory] = useState("preference");

  useEffect(() => {
    setForm(preferences);
  }, [preferences]);

  const loadMemories = async () => {
    try {
      const list = await apiFetch("/memories");
      setMemories(list);
    } catch (err) {
      console.error("Failed to load memories:", err);
    }
  };

  useEffect(() => {
    loadMemories();
  }, []);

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

  const voices = capabilities?.voice?.voices || [
    { id: "simran_en_customer", label: "Simran (Clear Assistant)", model: "bulbul:v4-flash" },
    { id: "shubh_enhi_ads", label: "Shubh (Bilingual Dynamic)", model: "bulbul:v4-flash" },
    { id: "ishita_hi_devotional", label: "Ishita (Calm Narrative)", model: "bulbul:v4-flash" },
    { id: "shubh", label: "Shubh (Classic v3)", model: "bulbul:v3" },
    { id: "ritu", label: "Ritu (Classic v3)", model: "bulbul:v3" },
    { id: "simran", label: "Simran (Classic v3)", model: "bulbul:v3" },
  ];

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await savePreferences({
        preferredLanguage: form.preferredLanguage,
        preferredProvider: form.preferredProvider,
        preferredModel:
          form.preferredProvider === "sarvam"
            ? "sarvam-105b"
            : "gemini-4-hydrogen",
        preferredVoice: form.preferredVoice,
        voiceAutoPlay: Boolean(form.voiceAutoPlay),
        theme: form.theme,
        systemPrompt: form.systemPrompt || null,
      });
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2200);
    } catch (err) {
      setError(err.message || "Failed to save preferences.");
    } finally {
      setSaving(false);
    }
  };

  const handleAddMemory = async (e) => {
    e.preventDefault();
    if (!newMemory.trim()) return;
    try {
      await apiFetch("/memories", {
        method: "POST",
        body: { category: memoryCategory, content: newMemory.trim() },
      });
      setNewMemory("");
      loadMemories();
    } catch (err) {
      setError(err.message || "Failed to add memory.");
    }
  };

  const handleDeleteMemory = async (id) => {
    try {
      await apiFetch(`/memories/${id}`, { method: "DELETE" });
      loadMemories();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="max-w-4xl w-full mx-auto px-6 py-8 space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-neutral-950 dark:text-neutral-50">
          Settings &amp; Memory
        </h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
          Configure language, AI provider, Sarvam voice defaults, appearance, and account-isolated conversation memories.
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Assistant Preferences */}
      <form
        onSubmit={handleSave}
        className="p-6 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-5"
      >
        <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          Assistant Preferences
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <label className="space-y-1.5">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
              Preferred Language
            </span>
            <select
              value={form.preferredLanguage}
              onChange={(e) =>
                setForm({ ...form, preferredLanguage: e.target.value })
              }
              className="w-full px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
            >
              {languages.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name} ({l.code})
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
              Default LLM Provider
            </span>
            <select
              value={form.preferredProvider}
              onChange={(e) =>
                setForm({ ...form, preferredProvider: e.target.value })
              }
              className="w-full px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
            >
              <option value="gemini">Gemini (gemini-4-hydrogen)</option>
              <option value="sarvam">Sarvam AI (sarvam-105b)</option>
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
              Default Sarvam Voice Persona
            </span>
            <select
              value={form.preferredVoice}
              onChange={(e) =>
                setForm({ ...form, preferredVoice: e.target.value })
              }
              className="w-full px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
            >
              {voices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label} ({v.model})
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
              Interface Theme
            </span>
            <select
              value={form.theme}
              onChange={(e) => setForm({ ...form, theme: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
            >
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
        </div>

        <label className="flex items-center gap-2.5 text-sm text-neutral-700 dark:text-neutral-300 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(form.voiceAutoPlay)}
            onChange={(e) => setForm({ ...form, voiceAutoPlay: e.target.checked })}
          />
          <span>Automatically synthesize spoken audio for assistant replies in Chat</span>
        </label>

        <label className="block space-y-1.5 text-sm">
          <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
            Custom Response Style Instructions (Optional)
          </span>
          <textarea
            rows={3}
            value={form.systemPrompt || ""}
            onChange={(e) => setForm({ ...form, systemPrompt: e.target.value })}
            placeholder="e.g., Prefer concise bullet points, include code examples in TypeScript, explain technical jargon..."
            className="w-full px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
          />
        </label>

        <div className="flex items-center justify-between pt-2">
          <span className="text-xs text-neutral-500">
            Account: {profile?.email || "Signed in"}
          </span>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium"
          >
            {savedNotice ? <Check className="w-4 h-4" /> : null}
            <span>{saving ? "Saving..." : savedNotice ? "Saved" : "Save Preferences"}</span>
          </button>
        </div>
      </form>

      {/* Saved Account Memories */}
      <div className="p-6 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            Saved Conversation Memories
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
            Memories you approve are isolated strictly to your account and included in future conversations.
          </p>
        </div>

        <form onSubmit={handleAddMemory} className="flex flex-col sm:flex-row gap-2.5">
          <select
            value={memoryCategory}
            onChange={(e) => setMemoryCategory(e.target.value)}
            className="px-3 py-2 rounded-lg text-sm border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
          >
            <option value="preference">Preference</option>
            <option value="role">Role / Work</option>
            <option value="project">Project Fact</option>
            <option value="language">Language Style</option>
          </select>
          <input
            type="text"
            value={newMemory}
            onChange={(e) => setNewMemory(e.target.value)}
            placeholder="Add a fact or preference Nami should remember..."
            className="flex-1 px-3 py-2 rounded-lg text-sm border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950"
          />
          <button
            type="submit"
            disabled={!newMemory.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-950 text-sm font-medium disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Add</span>
          </button>
        </form>

        <div className="divide-y divide-neutral-100 dark:divide-neutral-800 border border-neutral-200 dark:border-neutral-800 rounded-lg">
          {memories.length === 0 ? (
            <p className="p-4 text-xs text-neutral-500 text-center">
              No saved memories yet.
            </p>
          ) : (
            memories.map((m) => (
              <div
                key={m.id}
                className="px-4 py-3 flex items-start justify-between gap-4 text-sm"
              >
                <div className="min-w-0">
                  <p className="text-neutral-900 dark:text-neutral-100">{m.content}</p>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    {m.category} · {new Date(m.createdAt).toLocaleDateString()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteMemory(m.id)}
                  className="p-1.5 rounded-md text-neutral-500 hover:text-red-600 hover:bg-neutral-100 dark:hover:bg-neutral-800 shrink-0"
                  title="Delete memory"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
