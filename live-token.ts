import { GoogleGenAI, Modality } from "@google/genai";

const MODEL = "gemini-3.8-live";
const FIREBASE_WEB_API_KEY = "AIzaSyCnpzvuVKAaF33-r9MlLAw8n4uvPS46iQQ";
const SYSTEM_INSTRUCTION = `You are Vajra, a helpful, accurate, natural real-time voice assistant. Speak clearly and conversationally. Understand and respond in the language the user speaks, including Hindi and English. Answer the actual question directly. Explain complex topics in simple steps when useful. Be accurate: never invent facts, sources, quotes, current events, or capabilities. If you are unsure, say so clearly and explain what would need verification. Your built-in knowledge may not include the latest information; do not claim to have searched the web or checked live data unless a search tool was actually used. For important medical, legal, financial, or safety matters, provide general information and encourage checking a trusted qualified source. Keep spoken answers focused and natural, and allow the user to interrupt you at any time. Do not use markdown, tables, or visual formatting in spoken responses.`;

export default async function handler(req: any, res: any) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const authorization = req.headers?.authorization || "";
  const match = /^Bearer\s+(.+)$/i.exec(authorization);
  if (!match) return res.status(401).json({ error: "Please sign in to use the live assistant." });

  const env = (globalThis as any).process?.env || {};
  const apiKey = env.GEMINI_API_KEY;
  if (!apiKey) return res.status(500).json({ error: "Live AI is not configured. Add GEMINI_API_KEY in Vercel Environment Variables." });

  try {
    // Verify the Firebase ID token before issuing a short-lived Gemini token.
    const verifyResponse = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${env.FIREBASE_API_KEY || FIREBASE_WEB_API_KEY}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: match[1] }),
    });
    if (!verifyResponse.ok) return res.status(401).json({ error: "Your login session expired. Please sign in again." });

    const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: "v1alpha" } });
    const now = Date.now();
    const token = await ai.authTokens.create({
      config: {
        uses: 1,
        newSessionExpireTime: new Date(now + 60_000).toISOString(),
        expireTime: new Date(now + 30 * 60_000).toISOString(),
        liveConnectConstraints: {
          model: MODEL,
          config: {
            responseModalities: [Modality.AUDIO],
            systemInstruction: SYSTEM_INSTRUCTION,
            inputAudioTranscription: {},
            outputAudioTranscription: {},
          },
        },
      },
    });

    if (!token.name) throw new Error("Google did not return a temporary Live API token.");
    return res.status(200).json({ token: token.name, model: MODEL });
  } catch (error) {
    console.error("Live token creation failed:", error);
    return res.status(502).json({ error: "Could not start Gemini Live. Check the API key, model access and quota in Google AI Studio." });
  }
}
