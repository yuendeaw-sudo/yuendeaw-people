"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";
import { LogWarning } from "@/components/intern/LogWarning";
import { formatThaiDate, formatTHB } from "@/lib/utils";

type Log = { log_date: string; content: string };

/** PPL-75 (PPL-67 L1): how long "รีเฟรชแล้ว ข้อมูลเป็นล่าสุด" stays after a refresh has finished. */
export const REFRESH_DONE_MS = 4000;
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
  // RAINBOW U4 (PPL-55): server ตอบ 409 (มีบันทึกจากที่อื่นแล้ว) → แสดงปุ่ม "รีเฟรชหน้า" ใต้ข้อความ
  const [conflict, setConflict] = useState(false);
  // SNOW seq 859 (PPL-64): "รีเฟรชหน้า" after a 409 runs router.refresh in a transition. When it has finished the
  // page holds what the database says now, so the button comes back even if the data did not change (before, only a
  // changed todayLog cleared the conflict and the button stayed off). Overwrites are still blocked: seen_existing
  // comes from todayLog/wroteHere only, so the server answers 409 again instead of writing over another tab (MF1).
  const [refreshing, startRefresh] = useTransition();
  const [refreshAsked, setRefreshAsked] = useState(false);
  // PPL-75 (PPL-67 L1): both "รีเฟรชหน้า" buttons (after a 409, and in the today-log warning) say when the refresh is done
  const [refreshDone, setRefreshDone] = useState(false);
  if (refreshAsked && !refreshing) {
    setRefreshAsked(false);
    setConflict(false);
    setErr(null);
    setRefreshDone(true);
  }
  useEffect(() => {
    if (!refreshDone) return;
    const t = setTimeout(() => setRefreshDone(false), REFRESH_DONE_MS);
    return () => clearTimeout(t);
  }, [refreshDone]);
  function refreshPage() {
    setRefreshDone(false);
    setRefreshAsked(true);
    startRefresh(() => router.refresh());
  }
  // บันทึกสำเร็จในหน้านี้แล้ว (ก่อน router.refresh จะส่ง todayLog ใหม่มา) → ครั้งต่อไปคือ "แก้ของเดิม"
  const [wroteHere, setWroteHere] = useState(false);
  const passed = stipend.evalStatus === "passed";
  const todayUnknown = !!todayWarning; // ไม่รู้ว่าวันนี้เขียนไว้แล้วหรือยัง → ห้ามบันทึก (upsert จะทับ)

  // SNOW/RAINBOW MF1 (PPL-50): router.refresh() ส่ง todayLog/todayWarning ใหม่มา แต่ useState ด้านบนรับค่าแค่ครั้งแรก
  // → เมื่อสิ่งที่ฐานบอกเปลี่ยน (โหลดไม่ได้ → โหลดได้ หรือบันทึกวันนี้เปลี่ยน) ตั้งช่องเขียนใหม่ให้เท่ากับบันทึกในฐาน
  // ไม่อย่างนั้นหลังกด "รีเฟรชหน้า" ปุ่ม "อัปเดตบันทึก" จะกดได้ทั้งที่ช่องเขียนว่าง/เป็นข้อความค้าง แล้วทับของเดิม
  const loadedFrom = todayWarning ? "unknown" : `loaded:${todayLog}`;
  const [shownFrom, setShownFrom] = useState(loadedFrom);
  // RAINBOW U1 (PPL-55): ข้อความที่เพิ่งบันทึกสำเร็จ · ถ้า router.refresh ส่งบันทึกเดียวกันนี้กลับมา ช่องเขียนมาจากมันอยู่แล้ว
  // จึงไม่ต้องตั้งใหม่ คำที่พิมพ์ต่อระหว่างรีเฟรชไม่หาย · ถ้าฐานต่างจากที่บันทึก (อีกแท็บ) หรือโหลดไม่ได้ ยังตั้งใหม่ตาม MF1
  // PPL-59 (SNOW PPL-56 / RAINBOW L5): บันทึกถี่ ๆ (B แล้ว C ก่อนรีเฟรชของ B มาถึง) → เก็บทุกครั้งที่บันทึกสำเร็จเป็นคิว
  // รีเฟรชที่ส่งค่าใดค่าหนึ่งในคิวกลับมาคือของเราเอง ไม่ตั้งช่องใหม่ (ช่องไม่ย้อนเป็น B คำที่พิมพ์ไม่หาย) แล้วตัดคิวถึงค่านั้น
  const [savedAs, setSavedAs] = useState<string[]>([]);
  if (shownFrom !== loadedFrom) {
    setShownFrom(loadedFrom);
    const mine = savedAs.indexOf(loadedFrom);
    setSavedAs(mine >= 0 ? savedAs.slice(mine + 1) : []);
    if (mine < 0) {
      setContent(todayLog);
      setErr(null);
      setConflict(false);
    }
  }

  async function save() {
    if (todayUnknown) return;
    if (!content.trim()) return setErr("เขียนบันทึกก่อนนะ");
    setBusy(true);
    setErr(null);
    setConflict(false);
    const sent = content.trim(); // server เก็บข้อความแบบ trim (app/api/intern/log/route.ts)
    try {
      const r = await fetch("/api/intern/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // SNOW PPL-48: บอก server ว่าหน้านี้เห็นบันทึกของวันนี้หรือไม่ ถ้าไม่เห็นแต่ในฐานมีแล้ว server ตอบ 409 ไม่ทับ
        body: JSON.stringify({ content, log_date: todayDate, seen_existing: !!todayLog || wroteHere }),
      });
      if (!r.ok) {
        setConflict(r.status === 409);
        setErr((await r.text()) || "บันทึกไม่สำเร็จ");
      } else {
        setWroteHere(true);
        setSavedAs((q) => [...q, `loaded:${sent}`]); // RAINBOW U1 · PPL-59 คิว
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
            <button type="button" onClick={refreshPage} disabled={refreshing} className="mt-1 flex items-center font-semibold underline underline-offset-2 min-h-[44px] sm:min-h-0">
              {refreshing ? "กำลังรีเฟรช…" : "รีเฟรชหน้า"}
            </button>
          </LogWarning>
        )}
        {/* RAINBOW U2 (PPL-55): ช่องที่ล็อกต้องดูต่างจากช่องปกติ (พื้นสีทราย + คำว่ารอโหลด)
            PPL-59 RAINBOW L1: พื้นทรายเต็ม + ขอบประสีเทา (≥3:1 กับพื้นหน้าและพื้นการ์ด) · คำในช่องว่าง ≥4.5:1 ทั้งสองแบบ */}
        <textarea
          id={logId}
          className={todayUnknown ? "input min-h-28 bg-sand border-dashed border-muted placeholder:text-ink/70 cursor-not-allowed" : "input min-h-28 placeholder:text-muted"}
          placeholder={todayUnknown ? "รอโหลดบันทึกของวันนี้…" : "วันนี้ทำอะไรบ้าง เรียนรู้อะไร ติดปัญหาตรงไหน…"}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          readOnly={todayUnknown}
          aria-describedby={todayWarning ? `${logId}-today` : undefined}
        />
        {/* RAINBOW U4 (PPL-55): ตัวห่อ role="alert" อยู่ในหน้าตลอด ข้อความที่ขึ้นใหม่จึงถูกอ่านออกเสียง (แบบ #52 N4) */}
        <div role="alert" aria-atomic="true" data-testid="intern-log-error">
          {err && <p className="text-sm text-rose mt-1">{err}</p>}
        </div>
        {conflict && (
          <button type="button" onClick={refreshPage} disabled={refreshing} className="mt-1 flex items-center text-sm font-semibold text-rose underline underline-offset-2 min-h-[44px] sm:min-h-0 disabled:opacity-60">
            {refreshing ? "กำลังรีเฟรช…" : "รีเฟรชหน้า"}
          </button>
        )}
        {/* PPL-75 (PPL-67 L1): the status wrapper stays in the page so the new line is read out */}
        <div role="status" aria-atomic="true" data-testid="intern-refresh-done">
          {refreshDone && <p className="text-xs text-muted mt-1">รีเฟรชแล้ว ข้อมูลเป็นล่าสุด</p>}
        </div>
        <button
          onClick={save}
          disabled={busy || todayUnknown || conflict}
          aria-describedby={todayWarning ? `${logId}-today` : undefined}
          className="btn-brand mt-2 min-h-[44px] disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Icon name={saved ? "Check" : "Save"} className="size-4" />
          {/* RAINBOW U3 (PPL-55): ตอนยังไม่รู้บันทึกวันนี้ ไม่พูดว่า "บันทึกเข้างานวันนี้" */}
          {/* PPL-59 RAINBOW L2: หลัง 409 ปุ่มปิดและบอกว่าต้องรีเฟรชก่อน (กดซ้ำก็ได้ 409 เดิม) */}
          {busy ? "กำลังบันทึก…" : saved ? "บันทึกแล้ว" : todayUnknown ? "ยังบันทึกไม่ได้" : conflict ? "รีเฟรชก่อนบันทึก" : todayLog ? "อัปเดตบันทึก" : "บันทึกเข้างานวันนี้"}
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
