import { BrowserRouter as Router, Navigate, Route, Routes } from "react-router-dom";
import AppShell from "./components/AppShell";
import { AuthProvider, useAuth } from "./context/AuthContext";
import AIToolsPage from "./pages/AIToolsPage";
import AuthLandingPage from "./pages/AuthLandingPage";
import ChatPage from "./pages/ChatPage";
import DashboardPage from "./pages/DashboardPage";
import KnowledgeBasePage from "./pages/KnowledgeBasePage";
import SettingsPage from "./pages/SettingsPage";
import VoiceAssistantPage from "./pages/VoiceAssistantPage";

function WorkspaceRoutes() {
  const { firebaseUser, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-neutral-50 dark:bg-neutral-950 text-sm text-neutral-500">
        Loading Nami workspace...
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <Routes>
        <Route path="*" element={<AuthLandingPage />} />
      </Routes>
    );
  }

  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/chat" element={<ChatPage />} />
        <Route path="/history" element={<Navigate to="/chat" replace />} />
        <Route path="/knowledge" element={<KnowledgeBasePage />} />
        <Route path="/voice" element={<VoiceAssistantPage />} />
        <Route path="/tools" element={<AIToolsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppShell>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Router
        future={{
          v7_relativeSplatPath: true,
          v7_startTransition: true,
        }}
      >
        <WorkspaceRoutes />
      </Router>
    </AuthProvider>
  );
}
