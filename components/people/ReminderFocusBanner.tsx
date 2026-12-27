"use client";

// PPL-84: แถบด้านบนหน้าโปรไฟล์ เมื่อเปิดจากอีเมลสรุปเช้า / กระดิ่ง — บอกเรื่องที่ต้องทำ + ปุ่มพาไปจุดนั้น
import { useState } from "react";
import type { FocusBanner } from "@/lib/reminder-focus";

export const FOCUS_EVENT = "people:reminder-focus";

/** กะพริบกรอบเหลืองรอบจุดที่ต้องทำใหม่ (CSS ปิดเองเมื่อผู้ใช้ตั้งลดการเคลื่อนไหว) */
export function replayGlow(el: HTMLElement) {
  el.classList.remove("reminder-glow");
  void el.offsetWidth;
  el.classList.add("reminder-glow");
}

export function ReminderFocusBanner({ banner }: { banner: FocusBanner }) {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  const done = banner.tone === "done";

  function go() {
    if (!banner.targetId) return;
    // ถ้าผู้ใช้สลับแท็บไปแล้ว ให้ EmployeeTabs เปิดแท็บเดิมก่อน แล้วค่อยเลื่อนไป
    window.dispatchEvent(new CustomEvent(FOCUS_EVENT, { detail: banner.tab }));
    window.setTimeout(() => {
      const el = document.getElementById(banner.targetId!);
      if (!el) return;
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
      replayGlow(el);
    }, 60);
  }

  return (
    <div
      role="status"
      data-reminder-banner={banner.tone}
      className={`rounded-2xl px-4 py-3.5 mb-5 ${done ? "bg-mint-soft text-ink" : "bg-ink text-white"}`}
    >
      <div className={`text-xs font-bold ${done ? "text-mint" : "text-brand"}`}>{banner.kicker}</div>
      <div className="text-base font-extrabold mt-0.5">{banner.title}</div>
      <div className={`text-sm mt-1 ${done ? "text-ink" : "text-white"}`}>{banner.detail}</div>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {banner.action && banner.targetId && (
          <button
            type="button"
            onClick={go}
            className={`min-h-[44px] rounded-xl px-3.5 text-sm font-bold ${done ? "bg-white text-ink border border-mint/40" : "bg-brand text-ink"}`}
          >
            {banner.action}
          </button>
        )}
        <button
          type="button"
          onClick={() => setOpen(false)}
          className={`min-h-[44px] px-2 text-sm underline ${done ? "text-ink" : "text-white"}`}
        >
          ปิด
        </button>
      </div>
    </div>
  );
}
