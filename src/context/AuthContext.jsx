import { createContext, useContext, useEffect, useState, useCallback } from "react";
import { onAuthStateChanged, signInWithPopup, signOut } from "firebase/auth";
import { auth, googleAuthProvider } from "../services/firebase";
import { apiFetch } from "../services/apiClient";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [firebaseUser, setFirebaseUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [preferences, setPreferences] = useState({
    preferredLanguage: "en-IN",
    preferredProvider: "gemini",
    preferredModel: "gemini-4-hydrogen",
    preferredVoice: "simran_en_customer",
    voiceAutoPlay: false,
    theme: "light",
    systemPrompt: "",
  });
  const [capabilities, setCapabilities] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState("");

  const applyTheme = useCallback((theme) => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }, []);

  const syncAccount = useCallback(async () => {
    try {
      const [syncRes, settingsRes] = await Promise.all([
        apiFetch("/auth/sync-user", { method: "POST" }),
        apiFetch("/settings"),
      ]);
      setProfile(syncRes.user || null);
      if (settingsRes.preferences) {
        setPreferences(settingsRes.preferences);
        applyTheme(settingsRes.preferences.theme || "light");
      }
      if (settingsRes.capabilities) {
        setCapabilities(settingsRes.capabilities);
      }
    } catch (err) {
      console.error("Failed to sync account:", err);
    }
  }, [applyTheme]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        await syncAccount();
      } else {
        setProfile(null);
      }
      setLoading(false);
    });
    return () => unsubscribe();
  }, [syncAccount]);

  const signInWithGoogle = async () => {
    setAuthError("");
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err) {
      setAuthError(err?.message || "Google sign-in failed. Please try again.");
      throw err;
    }
  };

  const logout = async () => {
    await signOut(auth);
    setProfile(null);
  };

  const savePreferences = async (updates) => {
    const res = await apiFetch("/settings", {
      method: "PATCH",
      body: updates,
    });
    if (res.preferences) {
      setPreferences(res.preferences);
      if (res.preferences.theme) {
        applyTheme(res.preferences.theme);
      }
    }
    return res.preferences;
  };

  const toggleTheme = async () => {
    const nextTheme = preferences.theme === "dark" ? "light" : "dark";
    applyTheme(nextTheme);
    setPreferences((prev) => ({ ...prev, theme: nextTheme }));
    if (firebaseUser) {
      await savePreferences({ theme: nextTheme }).catch(() => undefined);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        preferences,
        capabilities,
        loading,
        authError,
        signInWithGoogle,
        logout,
        savePreferences,
        toggleTheme,
        refreshAccount: syncAccount,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
