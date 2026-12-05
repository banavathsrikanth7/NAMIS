import { apiFetch } from "./apiClient";

export function createAudioRecorder({ onLevel }) {
  let mediaRecorder = null;
  let stream = null;
  let audioContext = null;
  let rafId = null;
  let chunks = [];

  async function start() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("Microphone recording is not supported in this browser.");
    }

    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      if (err?.name === "NotAllowedError" || err?.name === "PermissionDeniedError") {
        throw new Error(
          "Microphone permission was denied. Please allow microphone access in your browser settings.",
          { cause: err }
        );
      }
      throw new Error(
        "Unable to access microphone. Check that an audio input device is connected.",
        { cause: err }
      );
    }

    chunks = [];

    // Audio level meter for visual waveform indicator
    if (onLevel && typeof AudioContext !== "undefined") {
      try {
        audioContext = new AudioContext();
        const source = audioContext.createMediaStreamSource(stream);
        const analyser = audioContext.createAnalyser();
        analyser.fftSize = 128;
        source.connect(analyser);
        const dataArray = new Uint8Array(analyser.frequencyBinCount);

        const tick = () => {
          analyser.getByteFrequencyData(dataArray);
          let sum = 0;
          for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
          const avg = sum / dataArray.length / 255;
          onLevel(Math.min(1, avg * 1.8));
          rafId = requestAnimationFrame(tick);
        };
        tick();
      } catch {
        // Visualizer is optional; recording continues cleanly
      }
    }

    const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
      ? "audio/webm;codecs=opus"
      : MediaRecorder.isTypeSupported("audio/webm")
      ? "audio/webm"
      : "";

    mediaRecorder = mimeType
      ? new MediaRecorder(stream, { mimeType })
      : new MediaRecorder(stream);

    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        chunks.push(e.data);
      }
    };

    mediaRecorder.start(200);
  }

  function cleanup() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (audioContext) {
      audioContext.close().catch(() => undefined);
      audioContext = null;
    }
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
    onLevel?.(0);
  }

  function stop() {
    return new Promise((resolve, reject) => {
      if (!mediaRecorder || mediaRecorder.state === "inactive") {
        cleanup();
        reject(new Error("Recorder is not active."));
        return;
      }

      mediaRecorder.onstop = () => {
        const mimeType = mediaRecorder.mimeType || "audio/webm";
        const blob = new Blob(chunks, { type: mimeType });
        cleanup();
        if (blob.size < 200) {
          reject(new Error("Recording was empty or too short. Please hold and speak clearly."));
          return;
        }
        resolve(blob);
      };

      mediaRecorder.onerror = () => {
        cleanup();
        reject(new Error("Audio recording encountered an error."));
      };

      mediaRecorder.stop();
    });
  }

  function cancel() {
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      mediaRecorder.onstop = null;
      mediaRecorder.stop();
    }
    cleanup();
  }

  return { start, stop, cancel };
}

export async function transcribeAudioBlob(blob, options = {}) {
  const formData = new FormData();
  const ext = blob.type.includes("wav") ? "wav" : blob.type.includes("mp4") ? "mp4" : "webm";
  formData.append("audio", blob, `recording.${ext}`);
  formData.append("languageCode", options.languageCode || "unknown");
  formData.append("mode", options.mode || "transcribe");

  return apiFetch("/voice/stt", {
    method: "POST",
    body: formData,
  });
}

export async function synthesizeSpeech(options) {
  return apiFetch("/voice/tts", {
    method: "POST",
    body: options,
  });
}

export async function translateText(options) {
  return apiFetch("/voice/translate", {
    method: "POST",
    body: options,
  });
}

export function createChunkedAudioPlayer(audioChunks, mimeType = "audio/mpeg", onStateChange) {
  const urls = audioChunks.map((b64) => {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: mimeType }));
  });

  let index = 0;
  let audio = null;
  let state = "idle"; // idle | playing | paused | ended

  function setState(next) {
    state = next;
    onStateChange?.(next, index, urls.length);
  }

  function playCurrent() {
    if (index >= urls.length) {
      setState("ended");
      return;
    }
    if (audio) {
      audio.pause();
    }
    audio = new Audio(urls[index]);
    audio.onended = () => {
      index += 1;
      if (index < urls.length) {
        playCurrent();
      } else {
        setState("ended");
      }
    };
    audio.onerror = () => {
      setState("idle");
    };
    audio.play().then(() => setState("playing")).catch(() => setState("paused"));
  }

  return {
    play() {
      if (state === "paused" && audio) {
        audio.play().then(() => setState("playing")).catch(() => undefined);
      } else {
        if (index >= urls.length) index = 0;
        playCurrent();
      }
    },
    pause() {
      if (audio) {
        audio.pause();
        setState("paused");
      }
    },
    replay() {
      index = 0;
      playCurrent();
    },
    stop() {
      if (audio) {
        audio.pause();
        audio.currentTime = 0;
      }
      index = 0;
      setState("idle");
    },
    dispose() {
      if (audio) {
        audio.pause();
        audio = null;
      }
      urls.forEach((u) => URL.revokeObjectURL(u));
    },
  };
}
