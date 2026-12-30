"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";

// B2: one green success bar for every form. Forms call announceSuccess("…") after the save worked;
// the host (mounted once in AppShell) shows it at the top for 6 seconds or until closed.
// PPL-75 (PPL-67 L3): a message that carries a warning (e.g. OT of a past month) stays 10 seconds so it can be read.
// The live region is always in the page so screen readers read the new text.
// PPL-89 (PPL-77 L3): the countdown pauses while the pointer is over the toast or focus is inside it,
// and continues with the time that was left when both are gone.
// PPL-94 (SNOW PPL-90 L1): only a real mouse pauses on hover. A finger tap on a phone also sends hover
// events, which used to keep the toast paused until the user tapped somewhere else; keyboard focus still pauses.

const EVENT = "ydp:status";
const SHOW_MS = 6000;
export const SHOW_MS_WITH_NOTE = 10000;

type StatusDetail = { message: string; holdMs: number };

export function announceSuccess(message: string, opts: { note?: boolean } = {}) {
  if (typeof window === "undefined") return;
  const detail: StatusDetail = { message, holdMs: opts.note ? SHOW_MS_WITH_NOTE : SHOW_MS };
  window.dispatchEvent(new CustomEvent<StatusDetail>(EVENT, { detail }));
}

export function StatusToastHost() {
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const left = useRef(0); // ms still to show
  const endsAt = useRef(0); // when the running countdown ends (0 = paused)
  const hold = useRef({ hover: false, focus: false });

  function stop() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }
  function run() {
    stop();
    endsAt.current = Date.now() + left.current;
    timer.current = setTimeout(() => setMessage(null), left.current);
  }
  function pause(why: "hover" | "focus") {
    hold.current[why] = true;
    if (!timer.current) return;
    left.current = Math.max(0, endsAt.current - Date.now());
    endsAt.current = 0;
    stop();
  }
  function resume(why: "hover" | "focus") {
    hold.current[why] = false;
    if (!hold.current.hover && !hold.current.focus && !timer.current) run();
  }

  useEffect(() => {
    function onStatus(e: Event) {
      const detail = (e as CustomEvent<StatusDetail | undefined>).detail;
      if (!detail?.message) return;
      setMessage(detail.message);
      left.current = detail.holdMs || SHOW_MS;
      if (hold.current.hover || hold.current.focus) {
        stop();
        endsAt.current = 0;
      } else run();
    }
    window.addEventListener(EVENT, onStatus);
    return () => {
      window.removeEventListener(EVENT, onStatus);
      if (timer.current) clearTimeout(timer.current);
    };
    // run/stop only touch refs and setMessage, so the listener is set up once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function close() {
    stop();
    hold.current = { hover: false, focus: false };
    setMessage(null);
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[70] flex justify-center px-3">
      <div role="status" aria-live="polite" aria-atomic="true" className="w-full max-w-md">
        {message && (
          <div
            data-status-toast
            onPointerEnter={(e) => {
              if (e.pointerType === "mouse") pause("hover");
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === "mouse") resume("hover");
            }}
            onFocus={() => pause("focus")}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) resume("focus");
            }}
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
