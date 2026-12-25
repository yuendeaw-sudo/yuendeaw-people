"use client";
import { useCallback, useEffect, useState } from "react";

// The only new stored value in this round (spec B8): a device-local switch.
const KEY = "people-work-effects-off";
const reducedQuery = "(prefers-reduced-motion: reduce)";

/** Effects are on unless the user turned them off here or the device asks for reduced motion. */
export function useWorkEffects() {
  const [off, setOff] = useState(false);
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    try { setOff(window.localStorage.getItem(KEY) === "1"); } catch { /* storage blocked: keep default */ }
    const media = window.matchMedia?.(reducedQuery);
    if (!media) return;
    setReduced(media.matches);
    const change = () => setReduced(media.matches);
    media.addEventListener?.("change", change);
    return () => media.removeEventListener?.("change", change);
  }, []);
  const setEffectsOff = useCallback((value: boolean) => {
    setOff(value);
    try { if (value) window.localStorage.setItem(KEY, "1"); else window.localStorage.removeItem(KEY); } catch { /* ignore */ }
  }, []);
  return { enabled: !off && !reduced, off, reduced, setEffectsOff };
}

const COLORS = ["#f59e0b", "#ef4444", "#10b981", "#3b82f6", "#a855f7", "#eab308"];
/** Short (<1s) CSS-only confetti. Decorative: hidden from assistive tech. */
export function Confetti({ burst }: { burst: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!burst) return;
    setShown(burst);
    const t = window.setTimeout(() => setShown(0), 950);
    return () => window.clearTimeout(t);
  }, [burst]);
  if (!shown) return null;
  return <div aria-hidden="true" data-work-confetti="on" className="pointer-events-none fixed inset-0 z-[60] overflow-hidden">
    {Array.from({ length: 28 }, (_, i) => {
      const left = (i * 37) % 100, delay = (i % 7) * 40, drift = ((i * 53) % 120) - 60;
      return <span key={shown + ":" + i} className="work-confetti absolute top-1/3 block h-2 w-1.5 rounded-sm"
        style={{ left: left + "%", background: COLORS[i % COLORS.length], animationDelay: delay + "ms", ["--drift" as string]: drift + "px" }} />;
    })}
  </div>;
}
