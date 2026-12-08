"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/Icon";

const APPLICATION_LINKS = [
  { label: "สมัครฝึกงาน", href: "/internship", icon: "GraduationCap" },
  { label: "สมัครพนักงาน", href: "/apply/team", icon: "Briefcase" },
];

export function PublicApplicationLinks() {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;

    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) {
        setOpen(false);
      }
    }

    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function closeAndFocusButton() {
    setOpen(false);
    buttonRef.current?.focus();
  }

  return (
    <div
      ref={containerRef}
      className="relative"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          event.preventDefault();
          closeAndFocusButton();
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="btn-outline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2"
      >
        <Icon name="ExternalLink" className="size-4" aria-hidden="true" />
        หน้าสมัคร (public)
        <Icon
          name="ChevronDown"
          className={`size-4 transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>

      <div
        id={panelId}
        hidden={!open}
        className="card absolute left-0 z-50 mt-2 w-56 max-w-[calc(100vw-2rem)] p-1.5 shadow-pop sm:left-auto sm:right-0"
      >
        {APPLICATION_LINKS.map(({ label, href, icon }) => (
          <a
            key={href}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={closeAndFocusButton}
            className="flex min-h-12 items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium transition hover:bg-sand/60 focus-visible:bg-sand/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold"
          >
            <Icon name={icon} className="size-5 text-gold" aria-hidden="true" />
            <span className="flex-1">{label}</span>
            <Icon name="ExternalLink" className="size-4 text-muted" aria-hidden="true" />
            <span className="sr-only"> (เปิดในแท็บใหม่)</span>
          </a>
        ))}
      </div>
    </div>
  );
}
