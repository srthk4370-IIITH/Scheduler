import { useState, type FormEvent } from "react";
import {
  boot,
  deleteAccount,
  saveLlmKey,
  saveProfile,
  signOut,
  useStore,
  type ProfilePatch,
} from "../lib/store";
import type { LlmProvider, Profile } from "../lib/types";
import { Choice, Field, useBusy } from "../ui/fields";
import { MODES } from "./Threshold";

const PROVIDERS = [
  ["gemini", "Gemini"],
  ["anthropic", "Claude"],
  ["openai", "OpenAI"],
] as const satisfies readonly (readonly [LlmProvider, string])[];

export function Settings() {
  const profile = useStore((s) => s.profile);
  return (
    <div className="settings">
      <h1>Settings</h1>
      {profile ? (
        <>
          <Planning profile={profile} />
          <Assistant profile={profile} />
        </>
      ) : (
        <div className="empty">
          <p>Your profile could not be read from the server.</p>
          <button type="button" className="button" onClick={() => boot()}>
            Connect again
          </button>
        </div>
      )}
      <Account />
    </div>
  );
}

function Planning({ profile }: { profile: Profile }) {
  const [mode, setMode] = useState(profile.current_mode);
  const [sleep, setSleep] = useState(profile.sleep_window);
  const [fragment, setFragment] = useState(profile.min_fragment_minutes);
  const [instructions, setInstructions] = useState(String(profile.preferences.instructions ?? ""));
  const [busy, run] = useBusy();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(() =>
      saveProfile({
        current_mode: mode,
        sleep_window: sleep,
        min_fragment_minutes: fragment,
        preferences: { ...profile.preferences, instructions: instructions.trim() },
      }),
    );
  };

  return (
    <form className="group" onSubmit={submit}>
      <h2>Planning</h2>
      <div>
        <Choice label="Mode" name="mode" value={mode} options={MODES} onChange={setMode} />
        <div className="pair">
          <Field label="Sleep, hours">
            <input
              type="number"
              min={0}
              max={14}
              value={Number.isNaN(sleep) ? "" : sleep}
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
              value={Number.isNaN(fragment) ? "" : fragment}
              onChange={(e) => setFragment(e.target.valueAsNumber)}
              required
            />
          </Field>
        </div>
        <Field label="Anything to plan around">
          <textarea
            rows={3}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
          />
        </Field>
        <button className="button primary" disabled={busy}>
          Save planning
        </button>
      </div>
    </form>
  );
}

function Assistant({ profile }: { profile: Profile }) {
  const [provider, setProvider] = useState<LlmProvider>(profile.llm_provider ?? "gemini");
  const [model, setModel] = useState(profile.llm_model ?? "");
  const [key, setKey] = useState("");
  const [busy, run] = useBusy();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const patch: ProfilePatch = { llm_provider: provider, llm_model: model.trim() || null };
      if (!(await saveProfile(patch)) || !key) return;
      if (await saveLlmKey(key.trim())) setKey("");
    });
  };

  return (
    <form className="group" onSubmit={submit}>
      <h2>AI provider</h2>
      <div>
        <p className="quiet">Nothing uses this yet. It tests the key storage endpoint.</p>
        <Choice
          label="Provider"
          name="provider"
          value={provider}
          options={PROVIDERS}
          onChange={setProvider}
        />
        <Field label="Model id">
          <input value={model} onChange={(e) => setModel(e.target.value)} />
        </Field>
        <Field
          label="API key"
          hint={
            profile.key_last4
              ? `A key ending in ${profile.key_last4} is stored. Type a new one to replace it.`
              : "No key stored."
          }
        >
          <input
            type="password"
            autoComplete="off"
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
        </Field>
        <button className="button primary" disabled={busy}>
          Save provider
        </button>
      </div>
    </form>
  );
}

function Account() {
  const user = useStore((s) => s.user);
  const [typed, setTyped] = useState("");
  const [busy, run] = useBusy();
  const email = user?.email ?? "";

  return (
    <div className="group">
      <h2>Account</h2>
      <div>
        <p>{email}</p>
        <button type="button" className="button" onClick={signOut}>
          Sign out
        </button>
        <details>
          <summary>Delete account</summary>
          <p className="quiet">
            This removes your tasks, schedule, goals, keys and login for good. Type your email to
            confirm.
          </p>
          <Field label="Email">
            <input
              value={typed}
              autoComplete="off"
              onChange={(e) => setTyped(e.target.value)}
            />
          </Field>
          <button
            type="button"
            className="button danger"
            disabled={busy || !email || typed.trim() !== email}
            onClick={() => run(deleteAccount)}
          >
            Delete everything
          </button>
        </details>
      </div>
    </div>
  );
}
