# Vajra AI — Live Voice Assistant

This version contains one experience only: a Firebase-authenticated, real-time voice assistant using Gemini Live. The old text chat, image studio, image worker, and related research utilities have been removed.

## Firebase setup (required)

The app currently uses the Firebase project configuration already present in the supplied source: `new-vedant`.

1. Open Firebase Console → Authentication → Sign-in method.
2. Enable **Google** and **Email/Password**.
3. Open Authentication → Settings → Authorized domains.
4. Add your Vercel hostname (for example, `your-project.vercel.app`) and your custom domain. Add hostnames only; do not include `https://` or a path.
5. Keep the Firebase project in `src/firebase.ts` unless you intentionally move the app to another Firebase project.

## Gemini API key

Create a Gemini API key in Google AI Studio. Do not put it in a `VITE_` variable and do not add it to frontend source code.

In Vercel → Project → Settings → Environment Variables, add:

- `GEMINI_API_KEY` — your Gemini API key (Production, Preview and Development as needed)

The `/api/live-token` Vercel Function verifies the Firebase ID token and then issues a short-lived Gemini Live token. The long-lived Gemini API key stays on the server.

## Local development

Install dependencies:

```bash
npm install
```

For the full app including the `/api/live-token` serverless function, use Vercel's local development server:

```bash
npx vercel login
npx vercel dev
```

Set `GEMINI_API_KEY` in the Vercel project environment or in a local `.env` file before starting `vercel dev`. `npm run dev` starts Vite only and does not execute Vercel API functions.

## Build and deploy

```bash
npm run build
npx vercel
npx vercel --prod
```

Add the Firebase authorized domains after the first deployment, then redeploy if you changed environment variables.

## Long voice conversations

The client requests a new session-resumption handle and proactively reconnects around every eight minutes, using the latest handle when the provider supplies one. This is intended to keep a longer conversation going across connection lifetimes. Actual continuity and total duration still depend on Gemini Live model availability, quota, network stability, and the provider's session-resumption support; a fresh session may not retain the earlier conversation if no valid handle is available.

## Notes

- Microphone permission and a secure HTTPS origin (or localhost) are required.
- The current Firebase web configuration belongs to `new-vedant`. Enable the providers and authorize each deployed domain in that same project.
- The project does not include a Gemini API key. Add your own key as a Vercel environment variable; do not share it in chat or commit it to source control.
