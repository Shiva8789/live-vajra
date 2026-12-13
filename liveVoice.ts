import { GoogleGenAI, Modality } from "@google/genai";
import { auth } from "../firebase";

export const LIVE_MODEL = "gemini-3.8-live";

export type LiveVoiceSession = Awaited<ReturnType<GoogleGenAI["live"]["connect"]>>;

export type LiveAudioHandlers = {
  onAudio?: (base64Audio: string) => void;
  onInterrupted?: () => void;
  onStatus?: (status: "open" | "closed" | "go-away") => void;
  onResumptionHandle?: (handle: string) => void;
  onError?: (message: string) => void;
  onTranscript?: (speaker: "user" | "assistant", text: string) => void;
};

const SYSTEM_INSTRUCTION = `You are Vajra, a helpful, accurate, natural real-time voice assistant.
Speak clearly and conversationally. Understand and respond in the language the user speaks, including Hindi and English.
Answer the actual question directly. Explain complex topics in simple steps when useful. Be accurate: never invent facts, sources, quotes, current events, or capabilities. If you are unsure, say so clearly and explain what would need verification. Your built-in knowledge may not include the latest information; do not claim to have searched the web or checked live data unless a search tool was actually used. For important medical, legal, financial, or safety matters, provide general information and encourage checking a trusted qualified source.
Keep spoken answers focused and natural, and allow the user to interrupt you at any time. Do not use markdown, tables, or visual formatting in spoken responses.`;

async function requestEphemeralToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error("Please sign in again to start the assistant.");
  const idToken = await user.getIdToken();
  const response = await fetch("/api/live-token", {
    method: "POST",
    headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.token) {
    throw new Error(payload.error || `Could not authorize the live session (${response.status}).`);
  }
  return payload.token as string;
}

export async function connectLiveVoice(
  handlers: LiveAudioHandlers = {},
  resumeHandle?: string,
): Promise<LiveVoiceSession> {
  const ephemeralToken = await requestEphemeralToken();
  const ai = new GoogleGenAI({ apiKey: ephemeralToken, httpOptions: { apiVersion: "v1alpha" } });

  return ai.live.connect({
    model: LIVE_MODEL,
    config: {
      responseModalities: [Modality.AUDIO],
      systemInstruction: SYSTEM_INSTRUCTION,
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      sessionResumption: { transparent: true, ...(resumeHandle ? { handle: resumeHandle } : {}) },
    },
    callbacks: {
      onopen: () => handlers.onStatus?.("open"),
      onmessage: (message: any) => {
        const resumption = message?.sessionResumptionUpdate;
        if (resumption?.resumable === false) handlers.onResumptionHandle?.("");
        else if (typeof resumption?.newHandle === "string" && resumption.newHandle) handlers.onResumptionHandle?.(resumption.newHandle);
        if (message?.goAway) handlers.onStatus?.("go-away");

        const parts = message?.serverContent?.modelTurn?.parts;
        if (Array.isArray(parts)) {
          for (const part of parts) {
            const audio = part?.inlineData?.data;
            if (typeof audio === "string") handlers.onAudio?.(audio);
          }
        }
        const inputText = message?.serverContent?.inputTranscription?.text;
        const outputText = message?.serverContent?.outputTranscription?.text;
        if (typeof inputText === "string" && inputText.trim()) handlers.onTranscript?.("user", inputText);
        if (typeof outputText === "string" && outputText.trim()) handlers.onTranscript?.("assistant", outputText);
        if (message?.serverContent?.interrupted) handlers.onInterrupted?.();
      },
      onerror: (event) => {
        const message = (event as ErrorEvent)?.message || "The live connection encountered an error.";
        handlers.onError?.(message);
      },
      onclose: () => handlers.onStatus?.("closed"),
    },
  });
}

export function sendLiveAudio(session: LiveVoiceSession, base64Audio: string) {
  session.sendRealtimeInput({ audio: { data: base64Audio, mimeType: "audio/pcm;rate=16000" } });
}
