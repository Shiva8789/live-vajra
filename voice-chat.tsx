import { useEffect, useRef, useState } from "react";
import { connectLiveVoice, sendLiveAudio } from "../lib/liveVoice";
import type { LiveVoiceSession } from "../lib/liveVoice";

type VoiceStatus = "idle" | "connecting" | "listening" | "speaking" | "reconnecting" | "error";

const formatDuration = (totalSeconds: number) => {
  const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, "0");
  const seconds = (totalSeconds % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
};

const floatTo16BitPCM = (input: Float32Array) => {
  const output = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const sample = Math.max(-1, Math.min(1, input[i]));
    output[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return output;
};

const arrayBufferToBase64 = (buffer: ArrayBuffer) => {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
  }
  return btoa(binary);
};

const base64ToBytes = (value: string) => {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

export default function VoiceChat() {
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [lastTranscript, setLastTranscript] = useState("");
  const [assistantTranscript, setAssistantTranscript] = useState("");

  const sessionRef = useRef<LiveVoiceSession | null>(null);
  const inputContextRef = useRef<AudioContext | null>(null);
  const outputContextRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const nextPlayTimeRef = useRef(0);
  const keepRunningRef = useRef(false);
  const connectingRef = useRef(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const rotateTimerRef = useRef<number | null>(null);
  const elapsedTimerRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  const resumeHandleRef = useRef<string | undefined>(undefined);
  const ignoredCloseSessionsRef = useRef<Set<LiveVoiceSession>>(new Set());
  const retriesRef = useRef(0);

  const stopOutputAudio = () => {
    activeSourcesRef.current.forEach((source) => {
      try { source.stop(); } catch { /* already ended */ }
      try { source.disconnect(); } catch { /* already disconnected */ }
    });
    activeSourcesRef.current = [];
    nextPlayTimeRef.current = outputContextRef.current?.currentTime || 0;
  };

  const playAudio = async (base64Audio: string) => {
    if (!keepRunningRef.current) return;
    let context = outputContextRef.current;
    if (!context || context.state === "closed") {
      context = new AudioContext({ sampleRate: 24000 });
      outputContextRef.current = context;
    }
    if (context.state === "suspended") await context.resume();

    const bytes = base64ToBytes(base64Audio);
    const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
    const buffer = context.createBuffer(1, pcm.length, 24000);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) channel[i] = pcm[i] / 32768;

    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    const startAt = Math.max(context.currentTime, nextPlayTimeRef.current);
    source.start(startAt);
    nextPlayTimeRef.current = startAt + buffer.duration;
    activeSourcesRef.current.push(source);
    source.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter((item) => item !== source);
      try { source.disconnect(); } catch { /* ignore */ }
      if (activeSourcesRef.current.length === 0 && keepRunningRef.current) setStatus("listening");
    };
    setStatus("speaking");
  };

  const scheduleReconnect = (message?: string, closeActive = true) => {
    if (!keepRunningRef.current || reconnectTimerRef.current !== null) return;
    if (message) setError(message);
    if (closeActive && sessionRef.current) {
      const active = sessionRef.current;
      sessionRef.current = null;
      ignoredCloseSessionsRef.current.add(active);
      try { active.close(); } catch { /* reconnect below */ }
    }
    setStatus("reconnecting");
    reconnectTimerRef.current = window.setTimeout(() => {
      reconnectTimerRef.current = null;
      void connectSession(resumeHandleRef.current);
    }, 1400);
  };

  const connectSession = async (resumeHandle?: string) => {
    if (!keepRunningRef.current || connectingRef.current) return;
    connectingRef.current = true;
    setStatus(resumeHandle ? "reconnecting" : "connecting");
    setError("");

    let thisSession: LiveVoiceSession | null = null;
    try {
      const session = await connectLiveVoice({
        onAudio: (audio) => { void playAudio(audio).catch((cause) => console.error("Audio playback failed", cause)); },
        onInterrupted: () => {
          stopOutputAudio();
          if (keepRunningRef.current) setStatus("listening");
        },
        onResumptionHandle: (handle) => { resumeHandleRef.current = handle || undefined; },
        onTranscript: (speaker, text) => {
          if (speaker === "user") setLastTranscript((current) => `${current} ${text}`.trim().slice(-500));
          else setAssistantTranscript((current) => `${current} ${text}`.trim().slice(-500));
        },
        onStatus: (next) => {
          if (next === "open") {
            retriesRef.current = 0;
            setStatus("listening");
            setError("");
            if (rotateTimerRef.current !== null) window.clearTimeout(rotateTimerRef.current);
            // Rotate before the provider's connection lifetime limit. Session resumption keeps context when supported.
            rotateTimerRef.current = window.setTimeout(() => {
              if (!keepRunningRef.current || !sessionRef.current || !resumeHandleRef.current) return;
              const oldSession = sessionRef.current;
              ignoredCloseSessionsRef.current.add(oldSession);
              sessionRef.current = null;
              try { oldSession.close(); } catch { /* reconnect below */ }
              void connectSession(resumeHandleRef.current);
            }, 8 * 60 * 1000);
          }
          if (next === "go-away") scheduleReconnect();
          if (next === "closed" && thisSession && ignoredCloseSessionsRef.current.has(thisSession)) {
            ignoredCloseSessionsRef.current.delete(thisSession);
            return;
          }
          if (next === "closed" && thisSession && keepRunningRef.current) {
            if (sessionRef.current === thisSession) sessionRef.current = null;
            scheduleReconnect("Connection interrupted. Reconnecting…", false);
          }
        },
        onError: (message) => {
          console.error("Gemini Live error:", message);
          if (keepRunningRef.current) scheduleReconnect(message);
        },
      }, resumeHandle);
      thisSession = session;
      if (!keepRunningRef.current) {
        session.close();
        return;
      }
      sessionRef.current = session;
      setStatus("listening");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not connect to the live assistant.";
      console.error("Live session connection failed:", cause);
      retriesRef.current += 1;
      if (retriesRef.current <= 4 && keepRunningRef.current) scheduleReconnect(message);
      else {
        setStatus("error");
        setError(message);
      }
    } finally {
      connectingRef.current = false;
    }
  };

  const startMicrophone = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    streamRef.current = stream;
    const context = new AudioContext({ sampleRate: 16000 });
    inputContextRef.current = context;
    if (context.state === "suspended") await context.resume();
    const source = context.createMediaStreamSource(stream);
    sourceRef.current = source;
    const processor = context.createScriptProcessor(4096, 1, 1);
    processorRef.current = processor;
    processor.onaudioprocess = (event) => {
      if (!keepRunningRef.current) return;
      const session = sessionRef.current;
      if (!session) return;
      const input = event.inputBuffer.getChannelData(0);
      const pcm = floatTo16BitPCM(input);
      try { sendLiveAudio(session, arrayBufferToBase64(pcm.buffer as ArrayBuffer)); }
      catch (cause) { console.warn("Microphone packet was not sent:", cause); }
      // Keep the ScriptProcessor active without routing microphone audio to speakers.
      const output = event.outputBuffer.getChannelData(0);
      output.fill(0);
    };
    source.connect(processor);
    processor.connect(context.destination);
  };

  const startConversation = async () => {
    if (keepRunningRef.current) return;
    setError("");
    setLastTranscript("");
    setAssistantTranscript("");
    setElapsed(0);
    keepRunningRef.current = true;
    setStatus("connecting");
    retriesRef.current = 0;
    resumeHandleRef.current = undefined;
    startedAtRef.current = Date.now();
    try {
      await startMicrophone();
      await connectSession();
      elapsedTimerRef.current = window.setInterval(() => {
        setElapsed(Math.floor((Date.now() - startedAtRef.current) / 1000));
      }, 1000);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Microphone access is required.";
      setError(message.includes("Permission") || message.includes("permission") ? message : `Microphone setup failed: ${message}`);
      setStatus("error");
      await stopConversation();
      setStatus("error");
    }
  };

  const stopConversation = async () => {
    keepRunningRef.current = false;
    if (reconnectTimerRef.current !== null) window.clearTimeout(reconnectTimerRef.current);
    if (rotateTimerRef.current !== null) window.clearTimeout(rotateTimerRef.current);
    if (elapsedTimerRef.current !== null) window.clearInterval(elapsedTimerRef.current);
    reconnectTimerRef.current = rotateTimerRef.current = elapsedTimerRef.current = null;
    const session = sessionRef.current;
    sessionRef.current = null;
    try { session?.close(); } catch { /* ignore */ }
    stopOutputAudio();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    try { processorRef.current?.disconnect(); sourceRef.current?.disconnect(); } catch { /* ignore */ }
    processorRef.current = null;
    sourceRef.current = null;
    await Promise.all([
      inputContextRef.current?.close().catch(() => undefined),
      outputContextRef.current?.close().catch(() => undefined),
    ]);
    inputContextRef.current = null;
    outputContextRef.current = null;
    resumeHandleRef.current = undefined;
    connectingRef.current = false;
    setStatus("idle");
  };

  useEffect(() => () => { void stopConversation(); }, []);

  const statusText: Record<VoiceStatus, string> = {
    idle: "Ready when you are",
    connecting: "Connecting securely…",
    listening: "I'm listening",
    speaking: "Vajra is speaking",
    reconnecting: "Reconnecting your conversation…",
    error: "Something needs attention",
  };

  return (
    <section className={`assistant-stage ${status}`}>
      <div className="assistant-intro">
        <div className="live-pill"><span /> LIVE VOICE MODE</div>
        <h1>Your voice.<br /><em>Your questions.</em></h1>
        <p>Talk naturally with Vajra. Ask a question, explore an idea, or keep the conversation going.</p>
      </div>

      <div className={`voice-console ${status}`}>
        <div className={`voice-orb-wrap ${status}`}>
          <div className="orb-ring ring-one" />
          <div className="orb-ring ring-two" />
          <div className="orb-ring ring-three" />
          <div className="voice-orb"><span>V</span></div>
          {(status === "listening" || status === "speaking") && <div className="sound-bars"><i /><i /><i /><i /><i /></div>}
        </div>
        <div className="voice-status-line"><span className={`status-indicator ${status}`} />{statusText[status]}</div>
        {status !== "idle" && status !== "error" && <div className="session-clock">{formatDuration(elapsed)} <span>· session time</span></div>}

        {status === "idle" || status === "error" ? (
          <button className="start-call-button" onClick={() => void startConversation()}>
            <span className="mic-symbol">🎙</span>{status === "error" ? "Try again" : "Start talking"}<span className="button-arrow">→</span>
          </button>
        ) : (
          <button className="end-call-button" onClick={() => void stopConversation()}>
            <span className="end-call-icon">■</span> End conversation
          </button>
        )}
        {error && <div className="voice-error" role="alert">{error}</div>}
        <div className="voice-hint">{status === "idle" || status === "error" ? "Allow microphone access when your browser asks." : "You can interrupt Vajra or speak naturally at any time."}</div>
      </div>

      <div className="assistant-features">
        <div><span className="feature-icon">◉</span><strong>Natural conversation</strong><small>Speak without typing</small></div>
        <div><span className="feature-icon">↗</span><strong>Ask anything</strong><small>Learn, plan and explore</small></div>
        <div><span className="feature-icon">⌁</span><strong>Hands-free</strong><small>Interrupt and continue</small></div>
      </div>
      {(lastTranscript || assistantTranscript) && (
        <div className="live-captions" aria-live="polite">
          {lastTranscript && <p><small>YOU</small>{lastTranscript}</p>}
          {assistantTranscript && <p><small>VAJRA</small>{assistantTranscript}</p>}
        </div>
      )}
    </section>
  );
}
