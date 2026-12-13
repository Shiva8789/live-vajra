import { useEffect, useState } from "react";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import { auth } from "./firebase";
import Login from "./components/Login";
import VoiceChat from "./components/voice-chat";

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    return onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthLoading(false);
    });
  }, []);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut(auth);
    } catch (error) {
      console.error("Firebase sign-out failed:", error);
    } finally {
      setSigningOut(false);
    }
  };

  if (authLoading) {
    return (
      <main className="app-loading">
        <div className="brand-mark">V</div>
        <div className="loading-orbit" />
        <p>Preparing your assistant…</p>
      </main>
    );
  }

  if (!user) return <Login />;

  return (
    <main className="app-shell">
      <header className="app-header">
        <a className="brand-lockup" href="/" aria-label="Vajra AI home">
          <span className="brand-mark">V</span>
          <span><strong>Vajra</strong><small>LIVE ASSISTANT</small></span>
        </a>
        <div className="header-right">
          <span className="signed-in-user" title={user.email || "Signed in"}>
            <span className="user-dot" />
            {user.displayName || user.email || "Signed in"}
          </span>
          <button className="signout-button" onClick={handleSignOut} disabled={signingOut}>
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </header>
      <VoiceChat />
      <footer className="app-footer">Vajra AI can make mistakes. Verify important information.</footer>
    </main>
  );
}
