import { useState } from "react";
import { ArrowRight, BookOpen, Globe, Mic, ShieldCheck } from "lucide-react";
import { useAuth } from "../context/AuthContext";

const HIGHLIGHTS = [
  {
    icon: BookOpen,
    title: "Grounded Document RAG",
    description:
      "Upload PDF, DOCX, Markdown, TXT, and CSV files. Nami extracts text, runs OCR on scans, indexes 768-dimensional vectors in PostgreSQL pgvector, and cites exact pages.",
  },
  {
    icon: Mic,
    title: "Sarvam Voice Workflows",
    description:
      "Speak naturally with Saaras v4 transcription, review transcripts before sending, and listen to spoken responses powered by Bulbul v4 Flash.",
  },
  {
    icon: Globe,
    title: "8 Indian Languages & English",
    description:
      "Switch seamlessly across English, Telugu, Hindi, Tamil, Kannada, Malayalam, Bengali, and Marathi with code-mixed understanding and translation.",
  },
  {
    icon: ShieldCheck,
    title: "Strict Account Isolation",
    description:
      "Every conversation, document chunk, memory, and vector query is verified server-side against your signed-in account.",
  },
];

export default function AuthLandingPage() {
  const { signInWithGoogle, authError } = useAuth();
  const [signingIn, setSigningIn] = useState(false);

  const handleSignIn = async () => {
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch {
      // handled in AuthContext
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-neutral-50 dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 flex flex-col">
      <header className="h-16 px-6 lg:px-12 border-b border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 flex items-center justify-between gap-8">
        <span className="text-lg font-bold tracking-tight text-neutral-900 dark:text-neutral-50 whitespace-nowrap shrink-0">
          Nami
        </span>
        <button
          type="button"
          onClick={handleSignIn}
          disabled={signingIn}
          className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
        >
          {signingIn ? "Signing in..." : "Sign in"}
        </button>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 lg:px-12 py-16 lg:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-7 space-y-6">
          <p className="text-sm font-medium text-blue-600 dark:text-blue-400">
            Multilingual AI Knowledge &amp; Voice Workspace
          </p>
          <h1 className="text-4xl lg:text-5xl font-bold tracking-tight text-neutral-950 dark:text-neutral-50 leading-[1.12]">
            Ask your documents, speak in your language, get cited answers.
          </h1>
          <p className="text-base text-neutral-600 dark:text-neutral-400 max-w-xl leading-relaxed">
            Nami unites Gemini and Sarvam AI models with real PostgreSQL pgvector retrieval,
            document intelligence tools, and multilingual voice conversation in one workspace.
          </p>

          {authError && (
            <div className="p-3.5 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 text-sm text-red-700 dark:text-red-300">
              {authError}
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={handleSignIn}
              disabled={signingIn}
              className="inline-flex items-center gap-3 px-6 py-3 rounded-lg bg-neutral-900 dark:bg-neutral-50 text-white dark:text-neutral-950 hover:bg-neutral-800 dark:hover:bg-neutral-200 disabled:opacity-60 text-sm font-medium transition-colors"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81z"
                />
              </svg>
              <span>{signingIn ? "Connecting..." : "Continue with Google"}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="lg:col-span-5 grid grid-cols-1 gap-4">
          {HIGHLIGHTS.map(({ icon: Icon, title, description }) => (
            <div
              key={title}
              className="p-5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-1.5"
            >
              <div className="flex items-center gap-2.5 text-neutral-900 dark:text-neutral-50">
                <Icon className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <h2 className="text-sm font-semibold">{title}</h2>
              </div>
              <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                {description}
              </p>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
