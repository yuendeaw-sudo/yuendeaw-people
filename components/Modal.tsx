"use client";

import { createContext, useContext, useEffect, useId, useRef, type ReactNode, type RefObject } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const FIELDS = 'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])';

// ป๊อปอัปที่เปิดซ้อนกัน: เฉพาะตัวบนสุดรับปุ่ม Esc/Tab
const openDialogs: HTMLElement[] = [];

function visible(el: HTMLElement) {
  return el.getClientRects().length > 0;
}

/**
 * พฤติกรรมกลางของป๊อปอัป: ย้าย focus เข้า, Tab วนอยู่ข้างใน, Esc ปิด,
 * ล็อกการเลื่อนหน้าหลัง และคืน focus ให้ปุ่มที่เปิดเมื่อปิด
 */
export function useDialogBehavior(ref: RefObject<HTMLElement | null>, onClose: () => void) {
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusables = () => Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(visible);

    const firstField = Array.from(root.querySelectorAll<HTMLElement>(FIELDS)).find(visible);
    (firstField ?? focusables()[0] ?? root).focus();

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    openDialogs.push(root);

    function onKeyDown(e: KeyboardEvent) {
      if (openDialogs[openDialogs.length - 1] !== root) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        closeRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) {
        e.preventDefault();
        root!.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !root!.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !root!.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      openDialogs.splice(openDialogs.indexOf(root), 1);
      document.body.style.overflow = prevOverflow;
      if (opener?.isConnected) opener.focus();
    };
  }, [ref]);
}

const TitleIdContext = createContext<string | undefined>(undefined);

const LAYOUT = {
  center: "relative min-h-full flex items-center justify-center p-4",
  // แผ่นเลื่อนขึ้นจากด้านล่างบนมือถือ และแผงข้างขวาบนจอคอม (≥1024px)
  sheet: "relative min-h-full flex items-end justify-center lg:items-stretch lg:justify-end",
} as const;

/** ป๊อปอัปกลาง: role=dialog + aria-modal + aria-labelledby ชี้ <ModalTitle>
 * variant="sheet" ใช้พฤติกรรมเดิมทั้งหมด เปลี่ยนแค่ตำแหน่งวาง */
export function Modal({ onClose, children, variant = "center" }: { onClose: () => void; children: ReactNode; variant?: keyof typeof LAYOUT }) {
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  useDialogBehavior(ref, onClose);

  return (
    <TitleIdContext.Provider value={titleId}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="fixed inset-0 z-50 overflow-y-auto overscroll-contain outline-none"
      >
        <div className="fixed inset-0 bg-ink/40" aria-hidden="true" onClick={onClose} />
        <div
          className={LAYOUT[variant]}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          {children}
        </div>
      </div>
    </TitleIdContext.Provider>
  );
}

export function ModalTitle({ className = "font-bold text-lg", children }: { className?: string; children: ReactNode }) {
  const id = useContext(TitleIdContext);
  return (
    <h3 id={id} className={className}>
      {children}
    </h3>
  );
}
