import { FormEvent, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CircleHelp,
  Eye,
  EyeOff,
  Github,
  KeyRound,
  LockKeyhole,
  Mail,
  ShieldCheck,
  Sparkles,
  UserRound,
  X,
} from "lucide-react";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import { Button } from "./components/ui/button";
import { Input } from "./components/ui/input";
import {
  firebaseAuth,
  firebaseConfigReady,
  googleProvider,
} from "./lib/firebase";
import { connectBackend, type BackendStatus } from "./lib/backend";

type Mode = "sign-in" | "sign-up";

const backendNotes = [
  {
    severity: "Needs attention",
    text: "The WebSocket endpoint is synchronous but uses await-style connection APIs.",
  },
  {
    severity: "Needs attention",
    text: "The socket handler does not accept the WebSocket before receiving data.",
  },
  {
    severity: "Review",
    text: "The auth verifier currently suppresses every exception and returns None.",
  },
];

function friendlyAuthError(error: unknown) {
  const code = error instanceof Error ? error.message : "";
  if (code.includes("auth/invalid-credential")) return "That email or password is not correct.";
  if (code.includes("auth/email-already-in-use")) return "An account already exists for this email.";
  if (code.includes("auth/weak-password")) return "Use a password with at least 6 characters.";
  if (code.includes("auth/popup-closed-by-user")) return "The Google sign-in window was closed.";
  return firebaseConfigReady
    ? "Firebase could not complete that request. Check your project settings."
    : "Add your Firebase values to .env.local before signing in.";
}

export default function App() {
  const [mode, setMode] = useState<Mode>("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showNotes, setShowNotes] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [backendStatus, setBackendStatus] = useState<BackendStatus>("idle");
  const [backendMessage, setBackendMessage] = useState("");
  const socketRef = useRef<WebSocket | null>(null);

  const isSignIn = mode === "sign-in";

  async function finishAuthentication(authenticatedUser: User) {
    setUser(authenticatedUser);
    socketRef.current?.close();
    socketRef.current = await connectBackend(authenticatedUser, {
      onStatus: (status, message) => {
        setBackendStatus(status);
        if (message) setBackendMessage(message);
      },
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      if (!firebaseAuth) throw new Error("Firebase is not configured");
      const credential = isSignIn
        ? await signInWithEmailAndPassword(firebaseAuth, email, password)
        : await createUserWithEmailAndPassword(firebaseAuth, email, password);
      await finishAuthentication(credential.user);
    } catch (authError) {
      setError(friendlyAuthError(authError));
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogle() {
    setError("");
    setLoading(true);
    try {
      if (!firebaseAuth) throw new Error("Firebase is not configured");
      const credential = await signInWithPopup(firebaseAuth, googleProvider);
      await finishAuthentication(credential.user);
    } catch (authError) {
      setError(friendlyAuthError(authError));
    } finally {
      setLoading(false);
    }
  }

  async function handleSignOut() {
    socketRef.current?.close();
    socketRef.current = null;
    if (firebaseAuth) await signOut(firebaseAuth);
    setUser(null);
    setBackendStatus("idle");
    setBackendMessage("");
  }

  const backendStatusLabel = {
    idle: "Backend disconnected",
    connecting: "Connecting to backend...",
    connected: "Backend connected",
    error: backendMessage || "Backend unavailable",
  }[backendStatus];

  return (
    <main className="app-shell">
      <div className="grain" aria-hidden="true" />
      <nav className="topbar">
        <div className="brand">
          <span className="brand-mark"><Sparkles size={15} /></span>
          <span>scheduler<span className="brand-dot">.</span></span>
        </div>
        <div className="topbar-meta"><span className="status-dot" /> Private workspace</div>
      </nav>

      <section className="auth-layout">
        <div className="intro">
          <div className="eyebrow"><span className="eyebrow-line" /> Workspace access</div>
          <h1>Make time for<br /><em>what matters.</em></h1>
          <p className="intro-copy">Your day, composed with intention. Sign in to continue to your calm command center.</p>
          <div className="feature-list">
            <div className="feature"><span className="feature-icon"><Check size={15} /></span><span><strong>Plan with clarity</strong><small>One view for every moving part.</small></span></div>
            <div className="feature"><span className="feature-icon"><Check size={15} /></span><span><strong>Protect your focus</strong><small>Smart blocks that respect your energy.</small></span></div>
          </div>
          <p className="quote">“The best productivity system is the one that gives your attention back.”</p>
        </div>

        <div className="auth-column">
          {user && <div className={`connection-banner connection-${backendStatus}`}><span className="connection-indicator" /><span>{backendStatusLabel}</span><span className="connection-user">{user.email}</span><button type="button" className="text-button" onClick={handleSignOut}>Sign out</button></div>}
          <div className="auth-card">
            <div className="card-heading">
              <div className="card-icon"><LockKeyhole size={18} /></div>
              <div><h2>{isSignIn ? "Welcome back" : "Create your space"}</h2><p>{isSignIn ? "Sign in to your workspace" : "Start shaping your day"}</p></div>
            </div>

            {!firebaseConfigReady && (
              <div className="config-alert"><AlertTriangle size={17} /><span>Firebase is not configured. Add <code>.env.local</code> to enable auth.</span></div>
            )}
            {error && <div className="error-alert"><X size={17} /><span>{error}</span></div>}

            <form onSubmit={handleSubmit}>
              <label htmlFor="email">Email address</label>
              <div className="input-wrap"><Mail size={16} /><Input id="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" required /></div>
              <div className="label-row"><label htmlFor="password">Password</label>{isSignIn && <button type="button" className="text-button">Forgot password?</button>}</div>
              <div className="input-wrap"><KeyRound size={16} /><Input id="password" type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="••••••••" minLength={6} required /><button type="button" className="visibility-button" aria-label="Toggle password visibility" onClick={() => setShowPassword((value) => !value)}>{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button></div>
              {isSignIn && <label className="check-row"><input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} /><span className="check-box">{remember && <Check size={12} />}</span><span>Keep me signed in</span></label>}
              <Button type="submit" disabled={loading || Boolean(user)} className="submit-button">{loading ? "Connecting..." : user ? "Workspace ready" : isSignIn ? "Enter workspace" : "Create account"}<ArrowRight size={17} /></Button>
            </form>

            <div className="divider"><span>or continue with</span></div>
            <div className="social-row"><Button type="button" variant="outline" className="social-button" onClick={handleGoogle} disabled={loading}><span className="google-g">G</span>Google</Button><Button type="button" variant="outline" className="social-button" disabled><Github size={17} />GitHub</Button></div>
            <p className="switch-mode">{isSignIn ? "New to Scheduler?" : "Already have a space?"} <button type="button" className="text-button" onClick={() => { setMode(isSignIn ? "sign-up" : "sign-in"); setError(""); }}>{isSignIn ? "Create an account" : "Sign in"}</button></p>
          </div>
          <div className="security-note"><ShieldCheck size={15} /><span>Your data is encrypted and never shared.</span><button type="button" onClick={() => setShowNotes((value) => !value)}><CircleHelp size={15} /></button></div>
          {showNotes && <aside className="backend-notes"><div className="notes-heading"><span><AlertTriangle size={15} /> Backend integration notes</span><button type="button" onClick={() => setShowNotes(false)} aria-label="Close backend notes"><X size={15} /></button></div><p>Frontend auth is ready to connect. These existing backend issues are surfaced for awareness only.</p>{backendNotes.map((note) => <div className="note" key={note.text}><span className="note-bullet" /><span><strong>{note.severity}</strong>{note.text}</span></div>)}</aside>}
        </div>
      </section>
      <footer><span>© 2026 Scheduler</span><span>Built for better days</span></footer>
      <div className="corner-orb orb-one" /><div className="corner-orb orb-two" />
    </main>
  );
}
