import { useEffect, useState } from "react";
import { Moon, Plus, RefreshCw, Sun, X } from "lucide-react";
import { dismissNotice, reload, useStore, watchAuth } from "./lib/store";
import { toggleTheme, useTheme } from "./lib/theme";
import { Threshold } from "./views/Threshold";
import { Plan } from "./views/Plan";
import { Tasks } from "./views/Tasks";
import { Goals } from "./views/Goals";
import { Settings } from "./views/Settings";
import { Wire } from "./views/Wire";

const VIEWS = ["plan", "tasks", "goals", "settings"] as const;
type View = (typeof VIEWS)[number];

const viewFromHash = (): View => {
  const name = location.hash.slice(1) as View;
  return VIEWS.includes(name) ? name : "plan";
};

const CONNECTION = {
  open: "Live",
  connecting: "Connecting",
  retrying: "Reconnecting",
  off: "Offline",
};

export default function App() {
  const phase = useStore((s) => s.phase);
  useEffect(watchAuth, []);
  return (
    <>
      {phase === "ready" ? <Workspace /> : <Threshold />}
      <NoticeBar />
    </>
  );
}

function Workspace() {
  const [view, setView] = useState<View>(viewFromHash);
  const [wireOpen, setWireOpen] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const conn = useStore((s) => s.conn);

  useEffect(() => {
    const follow = () => setView(viewFromHash());
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);

  const newTask = () => {
    setDrafting(true);
    location.hash = "tasks";
  };

  return (
    <div className="workspace" data-wire={wireOpen || undefined}>
      <header className="bar">
        <a className="wordmark" href="#plan">
          Scheduler
        </a>
        <nav aria-label="Main">
          {VIEWS.map((name) => (
            <a key={name} href={`#${name}`} aria-current={view === name ? "page" : undefined}>
              {name}
            </a>
          ))}
        </nav>
        <div className="bar-tools">
          <button
            type="button"
            className="conn"
            data-state={conn}
            aria-expanded={wireOpen}
            onClick={() => setWireOpen((open) => !open)}
          >
            {CONNECTION[conn]}
            <span>Wire log</span>
          </button>
          <button type="button" className="icon" aria-label="Read everything again" onClick={reload}>
            <RefreshCw />
          </button>
          <ThemeButton />
          <button type="button" className="button primary" onClick={newTask}>
            <Plus /> New task
          </button>
        </div>
      </header>

      <main>
        {view === "plan" && <Plan />}
        {view === "tasks" && <Tasks drafting={drafting} setDrafting={setDrafting} />}
        {view === "goals" && <Goals />}
        {view === "settings" && <Settings />}
      </main>

      {wireOpen && <Wire onClose={() => setWireOpen(false)} />}
    </div>
  );
}

export function ThemeButton() {
  const theme = useTheme();
  return (
    <button
      type="button"
      className="icon"
      aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"}
      onClick={toggleTheme}
    >
      {theme === "dark" ? <Sun /> : <Moon />}
    </button>
  );
}

function NoticeBar() {
  const notice = useStore((s) => s.notice);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(dismissNotice, notice.tone === "ok" ? 2600 : 9000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  return (
    <div className="notice-area" role="status" aria-live="polite">
      {notice && (
        <div key={notice.key} className="notice" data-tone={notice.tone}>
          <p>{notice.text}</p>
          <button type="button" className="icon" aria-label="Dismiss" onClick={dismissNotice}>
            <X />
          </button>
        </div>
      )}
    </div>
  );
}
