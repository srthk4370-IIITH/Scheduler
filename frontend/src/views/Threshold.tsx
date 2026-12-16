import { useMemo, useState, type FormEvent } from "react";
import { ThemeButton } from "../App";
import { BACKEND_URL } from "../lib/api";
import { firebaseConfigReady } from "../lib/firebase";
import {
  boot,
  enter,
  finishOnboarding,
  resetPassword,
  signIn,
  signInWithGoogle,
  signOut,
  signUp,
  skipOnboarding,
  useStore,
} from "../lib/store";
import type { Mode } from "../lib/types";
import { slats } from "../lib/week";
import { DrumCanvas } from "../scene/DrumCanvas";
import { Choice, Field, useBusy } from "../ui/fields";

/** Everything before the workspace: sign in, loading and first setup share one drum. */
export function Threshold() {
  const phase = useStore((s) => s.phase);
  const steps = useStore((s) => s.steps);
  const instances = useStore((s) => s.instances);
  const now = useMemo(() => new Date(), []);
  const kinds = useMemo(() => slats(now, 7, instances, now), [instances, now]);
  const lit =
    phase === "onboarding" ? 7 : steps.filter((step) => step.state === "done").length;

  return (
    <div className="threshold">
      <DrumCanvas view="hero" rings={7} kinds={kinds} lit={lit} className="drum-hero" />
      <header>
        <span className="wordmark">Scheduler</span>
        <ThemeButton />
      </header>
      <main>
        {phase === "signed-out" && <Access />}
        {phase === "booting" && <Loading />}
        {phase === "onboarding" && <Setup />}
      </main>
    </div>
  );
}

const AUTH_ERRORS: Record<string, string> = {
  "auth/invalid-credential": "That email and password do not match an account.",
  "auth/email-already-in-use": "There is already an account for this email. Sign in instead.",
  "auth/weak-password": "Use at least 6 characters for the password.",
  "auth/invalid-email": "That email address is not valid.",
  "auth/too-many-requests": "Too many attempts. Wait a minute, then try again.",
  "auth/network-request-failed": "Firebase could not be reached. Check your connection.",
  "auth/popup-blocked": "The browser blocked the Google window. Allow pop-ups for this page.",
  "auth/unauthorized-domain":
    "Firebase does not allow this address. Add it under Authentication, Settings, Authorized domains.",
  "auth/operation-not-allowed":
    "This sign-in method is off. Turn it on in Firebase under Authentication, Sign-in method.",
};

function authMessage(error: unknown) {
  const code = (error as { code?: string }).code ?? "";
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") return "";
  return AUTH_ERRORS[code] ?? (error instanceof Error ? error.message : "Sign in failed.");
}

function Access() {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, run] = useBusy();

  const attempt = (work: () => Promise<void>) =>
    run(async () => {
      setMessage("");
      try {
        await work();
      } catch (error) {
        setMessage(authMessage(error));
      }
    });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void attempt(() =>
      creating ? signUp(name.trim(), email, password) : signIn(email, password),
    );
  };

  const forgot = () => {
    if (!email) return setMessage("Type your email first, then press this again.");
    void attempt(async () => {
      await resetPassword(email);
      setMessage(`If ${email} has an account, a reset link is on its way.`);
    });
  };

  return (
    <section className="panel">
      <h1>A week is 672 quarter hours.</h1>
      <p className="lead">See where each one goes, and keep the important ones for yourself.</p>

      {!firebaseConfigReady && (
        <p className="callout">
          Firebase is not configured. Copy <code>.env.example</code> to <code>.env</code>, fill it
          in and restart the dev server.
        </p>
      )}

      <form onSubmit={submit}>
        {creating && (
          <Field label="Name">
            <input
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              pattern=".*\S.*"
            />
          </Field>
        )}
        <Field label="Email">
          <input
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </Field>
        <Field label="Password">
          <input
            type="password"
            autoComplete={creating ? "new-password" : "current-password"}
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </Field>
        <p className="form-message" role="alert">
          {message}
        </p>
        <button className="button primary wide" disabled={busy || !firebaseConfigReady}>
          {busy ? "One moment" : creating ? "Create account" : "Sign in"}
        </button>
        <button
          type="button"
          className="button wide"
          disabled={busy || !firebaseConfigReady}
          onClick={() => attempt(signInWithGoogle)}
        >
          Continue with Google
        </button>
      </form>

      <div className="panel-links">
        <button type="button" className="link" onClick={() => setCreating((on) => !on)}>
          {creating ? "I have an account" : "Create an account"}
        </button>
        {!creating && (
          <button type="button" className="link" onClick={forgot}>
            Forgot password
          </button>
        )}
      </div>
    </section>
  );
}

const STATE_TEXT = { waiting: "", running: "Reading", done: "Ready", failed: "Failed" };

function Loading() {
  const steps = useStore((s) => s.steps);
  const done = steps.filter((step) => step.state === "done").length;
  const settled = steps.every((step) => step.state === "done" || step.state === "failed");
  const sessionFailed = steps[0].state === "failed";
  const stuck = sessionFailed || (settled && done < steps.length);

  return (
    <section className="panel">
      <h1 className="count">
        {done}
        <span> of {steps.length}</span>
      </h1>
      <p className="lead">
        {stuck
          ? `${BACKEND_URL} did not answer everything. You can open the workspace anyway and use the wire log to see why.`
          : "Opening your week, one ring at a time."}
      </p>
      <ol className="steps">
        {steps.map((step) => (
          <li key={step.name} data-state={step.state}>
            <span>{step.label}</span>
            <span>{STATE_TEXT[step.state]}</span>
            {step.error && <p>{step.error}</p>}
          </li>
        ))}
      </ol>
      {stuck && (
        <div className="actions">
          <button type="button" className="button primary" onClick={() => boot()}>
            Try again
          </button>
          <button type="button" className="button" onClick={enter}>
            Open anyway
          </button>
          <button type="button" className="link" onClick={signOut}>
            Sign out
          </button>
        </div>
      )}
    </section>
  );
}

export const MODES = [
  ["leisure", "Leisure"],
  ["balance", "Balance"],
  ["attack", "Attack"],
] as const satisfies readonly (readonly [Mode, string])[];

function Setup() {
  const username = useStore((s) => s.profile?.username);
  const [mode, setMode] = useState<Mode>("balance");
  const [sleep, setSleep] = useState(8);
  const [fragment, setFragment] = useState(15);
  const [instructions, setInstructions] = useState("");
  const [busy, run] = useBusy();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(() =>
      finishOnboarding({
        current_mode: mode,
        sleep_window: sleep,
        min_fragment_minutes: fragment,
        preferences: instructions.trim() ? { instructions: instructions.trim() } : {},
      }),
    );
  };

  return (
    <section className="panel">
      <h1>{username ? `Set your pace, ${username.split(" ")[0]}.` : "Set your pace."}</h1>
      <form onSubmit={submit}>
        <Choice label="Mode" name="mode" value={mode} options={MODES} onChange={setMode} />
        <div className="pair">
          <Field label="Sleep, hours">
            <input
              type="number"
              min={0}
              max={14}
              value={sleep}
              onChange={(e) => setSleep(e.target.valueAsNumber)}
              required
            />
          </Field>
          <Field label="Shortest session, minutes">
            <input
              type="number"
              min={5}
              max={240}
              step={5}
              value={fragment}
              onChange={(e) => setFragment(e.target.valueAsNumber)}
              required
            />
          </Field>
        </div>
        <Field label="Anything to plan around" hint="Optional. Plain words are fine.">
          <textarea
            rows={3}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
          />
        </Field>
        <div className="actions">
          <button className="button primary" disabled={busy}>
            Save and open
          </button>
          <button type="button" className="link" onClick={skipOnboarding}>
            Skip for now
          </button>
        </div>
      </form>
    </section>
  );
}
