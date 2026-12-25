"use client";

import { createContext, useContext, useEffect, useId, useRef, type ReactNode, type RefObject } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]):not([data-focus-sentinel])';
const FIELDS = 'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])';

// ป๊อปอัปที่เปิดซ้อนกัน: เฉพาะตัวบนสุดรับปุ่ม Esc/Tab
const openDialogs: HTMLElement[] = [];

function visible(el: HTMLElement) {
  return el.getClientRects().length > 0;
}

// C6: Safari/WebKit ไม่ให้ focus ปุ่มที่ถูกคลิก/แตะ ตอนป๊อปอัปเปิด activeElement จึงเป็น <body>
// จำปุ่มล่าสุดที่ถูกกด (pointerdown แบบ capture ตั้งครั้งเดียวทั้งโมดูล) ไว้ใช้เป็นปุ่มคืน focus แทน
const OPENER_SELECTOR = "button, a, [role=button], [tabindex]";
let lastPointerTarget: HTMLElement | null = null;
let lastPointerAt = -Infinity;
if (typeof document !== "undefined") {
  document.addEventListener(
    "pointerdown",
    (e) => {
      const t = e.target;
      lastPointerTarget = t instanceof Element ? (t.closest(OPENER_SELECTOR) as HTMLElement | null) : null;
      lastPointerAt = Date.now();
    },
    true,
  );
  // ใช้คีย์บอร์ดหลังจากนั้น (Enter/Space บนปุ่ม, Esc ปิดป๊อปอัปก่อนหน้า) = ไม่ใช่การกดด้วยเมาส์/นิ้วแล้ว
  document.addEventListener(
    "keydown",
    () => {
      lastPointerAt = -Infinity;
    },
    true,
  );
}

/** ปุ่มที่เพิ่งกดภายในเวลานี้ (และยังไม่มีการกดคีย์บอร์ดตามมา) ถือว่าเป็นตัวเปิดป๊อปอัป */
export const RECENT_POINTER_MS = 1000;

/**
 * ปุ่มที่ควรได้ focus คืนเมื่อปิดป๊อปอัป
 * 1) ปุ่มที่เพิ่งกด (Safari ไม่ย้าย focus ไปที่ปุ่มที่คลิก activeElement อาจเป็น body หรือปุ่มเก่าที่ค้างอยู่)
 * 2) ตัวที่ focus อยู่ (เปิดด้วยคีย์บอร์ด)
 * 3) ปุ่มที่กดล่าสุด ถ้ายังอยู่ในหน้า
 */
export function pickOpener(
  active: Element | null,
  body: Element | null,
  pointer: HTMLElement | null,
  pointerAgeMs = Infinity,
): HTMLElement | null {
  const pointerOk = !!pointer?.isConnected;
  if (pointerOk && pointerAgeMs <= RECENT_POINTER_MS) return pointer;
  if (active instanceof HTMLElement && active !== body) return active;
  return pointerOk ? pointer : null;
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
    const opener = pickOpener(document.activeElement, document.body, lastPointerTarget, Date.now() - lastPointerAt);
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

    // C6: Safari ข้ามปุ่มตอนกด Tab ตัวดักด้านบนจึงไม่เห็น "ช่องสุดท้าย" และ focus หลุดออกไปหลังป๊อปอัป
    // กันอีกชั้น: ถ้า focus ไปอยู่นอกป๊อปอัป (ตัวบนสุด) ให้ดึงกลับ ช่องแรก หรือช่องสุดท้ายเมื่อมาจาก Shift+Tab
    let lastShift = false;
    function trackShift(e: KeyboardEvent) {
      if (e.key === "Tab") lastShift = e.shiftKey;
    }
    function moveTo(end: "first" | "last") {
      const fields = Array.from(root!.querySelectorAll<HTMLElement>(FIELDS)).filter(visible);
      const pool = fields.length ? fields : focusables();
      const target = pool.length ? (end === "last" ? pool[pool.length - 1] : pool[0]) : root!;
      target.focus();
    }
    function onFocusIn(e: FocusEvent) {
      if (openDialogs[openDialogs.length - 1] !== root) return;
      const target = e.target;
      // ตัวกันขอบ (Modal ใส่ไว้หัว/ท้าย): Safari กด Shift+Tab จากช่องแรกแล้วจะออกนอกหน้าเว็บ ไม่มี focusin ให้จับ
      if (target instanceof HTMLElement && target.dataset.focusSentinel) {
        moveTo(target.dataset.focusSentinel === "start" ? "last" : "first");
        return;
      }
      if (target instanceof Node && root!.contains(target)) return;
      moveTo(lastShift ? "last" : "first");
    }
    document.addEventListener("keydown", trackShift, true);
    document.addEventListener("focusin", onFocusIn);

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("keydown", trackShift, true);
      document.removeEventListener("focusin", onFocusIn);
      openDialogs.splice(openDialogs.indexOf(root), 1);
      document.body.style.overflow = prevOverflow;
      if (opener?.isConnected) opener.focus();
    };
  }, [ref]);
}

// C6: ตัวกันขอบ focus หัว/ท้ายป๊อปอัป (มองไม่เห็น) ถูก focus เมื่อไรจะส่งต่อไปช่องท้าย/ช่องแรก
const SENTINEL = "fixed top-0 left-0 size-px overflow-hidden opacity-0 pointer-events-none";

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
        <span tabIndex={0} data-focus-sentinel="start" className={SENTINEL} />
        <div className="fixed inset-0 bg-ink/40" aria-hidden="true" onClick={onClose} />
        <div
          className={LAYOUT[variant]}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          {children}
        </div>
        <span tabIndex={0} data-focus-sentinel="end" className={SENTINEL} />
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
