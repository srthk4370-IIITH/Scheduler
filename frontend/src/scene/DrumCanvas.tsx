import { useEffect, useRef } from "react";
import { useTheme } from "../lib/theme";
import type { Drum, DrumColors, SlatKind } from "./drum";

interface Props {
  view: "hero" | "sheet";
  rings: number;
  kinds: SlatKind[];
  lit?: number;
  /** Gives the parent direct access, so scrolling does not go through React. */
  onReady?: (drum: Drum | null) => void;
  className?: string;
}

function readColors(): DrumColors {
  const style = getComputedStyle(document.documentElement);
  const get = (name: string) => style.getPropertyValue(name).trim();
  return {
    slat: get("--drum-slat"),
    lit: get("--drum-lit"),
    core: get("--drum-core"),
    block: get("--drum-block"),
    task: get("--task"),
    recurring: get("--recurring"),
    now: get("--now"),
  };
}

/** Decorative: everything the drum shows is also in the page as text. */
export function DrumCanvas({ view, rings, kinds, lit, onReady, className }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const drum = useRef<Drum | null>(null);
  const latest = useRef({ kinds, lit, onReady });
  latest.current = { kinds, lit, onReady };
  const theme = useTheme();

  useEffect(() => {
    let cancelled = false;
    // Made by hand: a canvas keeps its WebGL context for life, so every scene needs a new one.
    const canvas = document.createElement("canvas");
    host.current!.append(canvas);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

    import("./drum")
      .then(({ Drum }) => {
        if (cancelled) return;
        const scene = new Drum(canvas, view, rings, readColors(), still);
        drum.current = scene;
        scene.setKinds(latest.current.kinds);
        if (latest.current.lit !== undefined) scene.setLit(latest.current.lit);
        latest.current.onReady?.(scene);
        canvas.dataset.ready = "";
      })
      .catch((error) => {
        // Usually no WebGL. The page works without the drum.
        console.warn("The drum could not start:", error);
      });

    const move = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      const x = ((event.clientX - box.left) / box.width) * 2 - 1;
      const y = 1 - ((event.clientY - box.top) / box.height) * 2;
      drum.current?.setPointer(Math.abs(x) <= 1 && Math.abs(y) <= 1 ? { x, y } : null);
    };
    const leave = () => drum.current?.setPointer(null);
    window.addEventListener("pointermove", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);

    return () => {
      cancelled = true;
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", leave);
      latest.current.onReady?.(null);
      drum.current?.dispose();
      drum.current = null;
      canvas.remove();
    };
  }, [view, rings]);

  useEffect(() => drum.current?.setKinds(kinds), [kinds]);
  useEffect(() => {
    if (lit !== undefined) drum.current?.setLit(lit);
  }, [lit]);
  useEffect(() => drum.current?.setColors(readColors()), [theme]);

  return <div ref={host} className={`drum ${className ?? ""}`} aria-hidden="true" />;
}
