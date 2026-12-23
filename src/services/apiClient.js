import { auth } from "./firebase";

const rawApiBase = (import.meta.env.VITE_API_URL || "").trim();
const API_BASE = rawApiBase.startsWith("/")
  ? rawApiBase.replace(/\/+$/, "") || "/api"
  : "/api";

async function getAuthHeaders(extra = {}) {
  const user = auth.currentUser;
  if (!user) {
    throw new Error("Please sign in to continue.");
  }
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    ...extra,
  };
}

export async function apiFetch(endpoint, options = {}) {
  const isFormData = options.body instanceof FormData;
  const headers = await getAuthHeaders(
    isFormData
      ? options.headers || {}
      : { "Content-Type": "application/json", ...(options.headers || {}) }
  );

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
    body:
      options.body && !isFormData && typeof options.body !== "string"
        ? JSON.stringify(options.body)
        : options.body,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || data.detail || `Request failed (${response.status})`);
  }
  return data;
}

export async function apiStream(endpoint, body, handlers = {}, signal) {
  const headers = await getAuthHeaders({
    "Content-Type": "application/json",
    Accept: "text/event-stream",
  });

  const response = await fetch(`${API_BASE}${endpoint}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.error || errData.detail || `Stream failed (${response.status})`);
  }

  if (!response.body) {
    throw new Error("Streaming response body was empty.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split("\n\n");
    buffer = frames.pop() ?? "";

    for (const frame of frames) {
      const lines = frame.split("\n");
      let eventName = "message";
      let dataStr = "";

      for (const line of lines) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataStr += line.slice(5).trim();
        }
      }

      if (!dataStr) continue;
      try {
        const parsed = JSON.parse(dataStr);
        if (eventName === "token") handlers.onToken?.(parsed.delta || "");
        else if (eventName === "citations") handlers.onCitations?.(parsed);
        else if (eventName === "user_message") handlers.onUserMessage?.(parsed);
        else if (eventName === "warning") handlers.onWarning?.(parsed.message);
        else if (eventName === "done") handlers.onDone?.(parsed);
        else if (eventName === "error") handlers.onError?.(parsed.error || "Stream error");
      } catch {
        // Ignore malformed SSE comment/keepalive frames
      }
    }
  }
}
