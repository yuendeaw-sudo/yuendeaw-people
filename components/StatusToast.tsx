"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";

// B2: one green success bar for every form. Forms call announceSuccess("…") after the save worked;
// the host (mounted once in AppShell) shows it at the top for 6 seconds or until closed.
// The live region is always in the page so screen readers read the new text.

const EVENT = "ydp:status";
const SHOW_MS = 6000;

export function announceSuccess(message: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<string>(EVENT, { detail: message }));
}

export function StatusToastHost() {
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    function onStatus(e: Event) {
      const text = (e as CustomEvent<string>).detail;
      if (!text) return;
      setMessage(text);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setMessage(null), SHOW_MS);
    }
    window.addEventListener(EVENT, onStatus);
    return () => {
      window.removeEventListener(EVENT, onStatus);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  function close() {
    if (timer.current) clearTimeout(timer.current);
    setMessage(null);
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[70] flex justify-center px-3">
      <div role="status" aria-live="polite" aria-atomic="true" className="w-full max-w-md">
        {message && (
          <div
            data-status-toast
            className="pointer-events-auto flex items-start gap-2 rounded-xl border border-mint/40 bg-mint-soft px-4 py-3 text-sm font-semibold text-[#0E5C3E] shadow-pop"
          >
            <Icon name="CircleCheck" className="mt-0.5 size-4 shrink-0 text-mint" aria-hidden="true" />
            <span className="min-w-0 flex-1">{message}</span>
            <button
              type="button"
              onClick={close}
              aria-label="ปิดข้อความ"
              className="-my-2 -mr-2 grid size-11 shrink-0 place-items-center rounded-lg hover:bg-mint/15"
            >
              <Icon name="X" className="size-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
