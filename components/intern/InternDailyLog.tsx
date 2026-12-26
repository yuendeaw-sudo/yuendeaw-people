"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";
import { LogWarning } from "@/components/intern/LogWarning";
import { formatThaiDate, formatTHB } from "@/lib/utils";

type Log = { log_date: string; content: string };
type Stipend = {
  evalStatus: string | null; // null | pending | passed | failed
  stipendStart: string | null;
  rate: number;
  monthDays: number;
  monthEarned: number;
  totalDays: number;
  totalEarned: number;
  daysSinceStart?: number; // ฝึกงานมาแล้วกี่วัน (นับจากวันเริ่ม)
  evalDue?: string | null; // กำหนดประเมิน
  warning?: string | null; // DATA-14: ดึงวันที่สำหรับคำนวณไม่สำเร็จ/ไม่ครบ
};

export function InternDailyLog({
  todayDate,
  todayLog,
  recentLogs,
  stipend,
  logsWarning = null,
  todayWarning = null,
}: {
  todayDate: string;
  todayLog: string;
  recentLogs: Log[];
  stipend: Stipend;
  /** DATA-14: รายการ/ยอดรวม/บันทึกวันนี้โหลดไม่สำเร็จ */
  logsWarning?: string | null;
  /** RAINBOW I1: บันทึกของวันนี้โหลดไม่สำเร็จ → เตือนเหนือช่องเขียน และปิดปุ่มบันทึก กันทับของเดิม */
  todayWarning?: string | null;
}) {
  const router = useRouter();
  const [content, setContent] = useState(todayLog);
  const logId = useId(); // C5: ผูกหัว "บันทึกวันนี้" กับช่องเขียน
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // บันทึกสำเร็จในหน้านี้แล้ว (ก่อน router.refresh จะส่ง todayLog ใหม่มา) → ครั้งต่อไปคือ "แก้ของเดิม"
  const [wroteHere, setWroteHere] = useState(false);
  const passed = stipend.evalStatus === "passed";
  const todayUnknown = !!todayWarning; // ไม่รู้ว่าวันนี้เขียนไว้แล้วหรือยัง → ห้ามบันทึก (upsert จะทับ)

  // SNOW/RAINBOW MF1 (PPL-50): router.refresh() ส่ง todayLog/todayWarning ใหม่มา แต่ useState ด้านบนรับค่าแค่ครั้งแรก
  // → เมื่อสิ่งที่ฐานบอกเปลี่ยน (โหลดไม่ได้ → โหลดได้ หรือบันทึกวันนี้เปลี่ยน) ตั้งช่องเขียนใหม่ให้เท่ากับบันทึกในฐาน
  // ไม่อย่างนั้นหลังกด "รีเฟรชหน้า" ปุ่ม "อัปเดตบันทึก" จะกดได้ทั้งที่ช่องเขียนว่าง/เป็นข้อความค้าง แล้วทับของเดิม
  const loadedFrom = todayWarning ? "unknown" : `loaded:${todayLog}`;
  const [shownFrom, setShownFrom] = useState(loadedFrom);
  if (shownFrom !== loadedFrom) {
    setShownFrom(loadedFrom);
    setContent(todayLog);
    setErr(null);
  }

  async function save() {
    if (todayUnknown) return;
    if (!content.trim()) return setErr("เขียนบันทึกก่อนนะ");
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/intern/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // SNOW PPL-48: บอก server ว่าหน้านี้เห็นบันทึกของวันนี้หรือไม่ ถ้าไม่เห็นแต่ในฐานมีแล้ว server ตอบ 409 ไม่ทับ
        body: JSON.stringify({ content, log_date: todayDate, seen_existing: !!todayLog || wroteHere }),
      });
      if (!r.ok) setErr((await r.text()) || "บันทึกไม่สำเร็จ");
      else {
        setWroteHere(true);
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* ความคืบหน้า + สถานะเบี้ยฝึก */}
      <div className={`rounded-xl2 p-4 ${passed ? "bg-mint-soft" : "bg-sand/50"}`}>
        {stipend.daysSinceStart != null && (
          <div className="text-sm mb-2 flex items-center gap-1.5">
            <Icon name="CalendarDays" className="size-4 text-gold" />
            ฝึกงานมาแล้ว <b>{stipend.daysSinceStart} วัน</b>
          </div>
        )}
        {passed ? (
          <>
            <div className="text-sm font-semibold text-mint flex items-center gap-1.5 flex-wrap">
              <Icon name="CircleCheck" className="size-4" /> ผ่านประเมินแล้ว
              {stipend.stipendStart && (
                <span className="font-normal text-muted">· ตั้งแต่ {formatThaiDate(stipend.stipendStart)}</span>
              )}
              <span className="font-normal">— รับเบี้ยฝึก {formatTHB(stipend.rate)}/วัน</span>
            </div>
            <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-sm">
              <span>เดือนนี้: <b>{stipend.monthDays} วัน</b> · {formatTHB(stipend.monthEarned)}</span>
              <span className="text-muted">รวมทั้งหมด: {stipend.totalDays} วัน · {formatTHB(stipend.totalEarned)}</span>
            </div>
            {stipend.warning && (
              <LogWarning className="mt-2">{stipend.warning}</LogWarning>
            )}
          </>
        ) : (
          <div className="text-sm">
            <span className="font-semibold flex items-center gap-1.5 flex-wrap">
              <Icon name="Hourglass" className="size-4 text-gold" /> รอประเมิน (ช่วงทดลองฝึกงาน)
              {stipend.evalDue && (
                <span className="font-normal text-muted">· กำหนดประเมิน {formatThaiDate(stipend.evalDue)}</span>
              )}
            </span>
            <p className="text-muted mt-1">
              เดือนแรกยังไม่มีเบี้ยฝึก — ขยันเขียนบันทึกทุกวัน รอพี่เลี้ยงประเมิน ผ่านแล้วเริ่มได้เบี้ย {formatTHB(stipend.rate)}/วัน 💪
            </p>
          </div>
        )}
      </div>

      {/* เขียนบันทึกวันนี้ */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <label htmlFor={logId} className="font-semibold text-sm">บันทึกวันนี้ · {formatThaiDate(todayDate)}</label>
          {todayLog && <span className="chip bg-mint-soft text-mint text-[11px]">✓ เขียนแล้ว</span>}
        </div>
        {todayWarning && (
          <LogWarning id={`${logId}-today`} testId="intern-today-warning" className="mb-2">
            {todayWarning}
            {/* RAINBOW I7: ปุ่มขึ้นบรรทัดของตัวเอง ระยะบรรทัดของข้อความเตือนจึงเท่ากัน (ยังสูง 44px บนมือถือ) */}
            <button type="button" onClick={() => router.refresh()} className="mt-1 flex items-center font-semibold underline underline-offset-2 min-h-[44px] sm:min-h-0">
              รีเฟรชหน้า
            </button>
          </LogWarning>
        )}
        <textarea
          id={logId}
          className="input min-h-28"
          placeholder="วันนี้ทำอะไรบ้าง เรียนรู้อะไร ติดปัญหาตรงไหน…"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          readOnly={todayUnknown}
          aria-describedby={todayWarning ? `${logId}-today` : undefined}
        />
        {err && <p className="text-sm text-rose mt-1">{err}</p>}
        <button
          onClick={save}
          disabled={busy || todayUnknown}
          aria-describedby={todayWarning ? `${logId}-today` : undefined}
          className="btn-brand mt-2 min-h-[44px] disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Icon name={saved ? "Check" : "Save"} className="size-4" />
          {busy ? "กำลังบันทึก…" : saved ? "บันทึกแล้ว" : todayLog ? "อัปเดตบันทึก" : "บันทึกเข้างานวันนี้"}
        </button>
        <p className="text-[11px] text-muted mt-2">
          ⚠️ วันไหนไม่เขียนบันทึก หรือลา = ถือว่าขาดงาน (ไม่นับเบี้ยฝึกวันนั้น)
        </p>
      </div>

      {/* ประวัติบันทึก */}
      {logsWarning && (
        <LogWarning testId="intern-logs-warning">{logsWarning}</LogWarning>
      )}
      {recentLogs.length > 0 && (
        <div>
          <h4 className="text-sm font-semibold text-muted mb-2">บันทึกย้อนหลัง ({recentLogs.length.toLocaleString("th-TH")} รายการล่าสุด)</h4>
          <div className="space-y-2">
            {recentLogs.map((l) => (
              <div key={l.log_date} className="rounded-xl bg-sand/40 px-3 py-2">
                <div className="text-xs font-medium text-gold">{formatThaiDate(l.log_date)}</div>
                <div className="text-sm whitespace-pre-wrap">{l.content}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
