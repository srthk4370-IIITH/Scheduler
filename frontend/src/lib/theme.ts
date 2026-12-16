import { useSyncExternalStore } from "react";

export type Theme = "light" | "dark";
const KEY = "scheduler.theme";
const system = matchMedia("(prefers-color-scheme: dark)");
const listeners = new Set<() => void>();

const read = (): Theme =>
  (localStorage.getItem(KEY) as Theme | null) ?? (system.matches ? "dark" : "light");

let theme: Theme = read();
document.documentElement.dataset.theme = theme;

function apply() {
  theme = read();
  document.documentElement.dataset.theme = theme;
  listeners.forEach((listener) => listener());
}
system.addEventListener("change", apply);

export function toggleTheme() {
  localStorage.setItem(KEY, theme === "dark" ? "light" : "dark");
  apply();
}

export const useTheme = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => theme,
  );
