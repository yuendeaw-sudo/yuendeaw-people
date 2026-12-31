"use client";
import { useRef, useState } from "react";
import { parseStandShow, STAND_POSTER_TYPES } from "@/lib/stand-show-draft";

type Result = { ok: true; duplicate: boolean; adminUrl: string } | { ok: false; message: string };
const input = "block min-h-11 w-full rounded-lg border border-sand bg-white px-3";

/** Owner form: send a show's page content to STANd as a draft. Prices and publishing happen on STANd. */
export function StandShowDraftForm() {
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const busy = useRef(false);
  return <form className="space-y-4" onSubmit={async (e) => {
    e.preventDefault();
    if (busy.current) return;
    const form = new FormData(e.currentTarget);
    const file = form.get("poster");
    const poster = file instanceof File && file.size > 0 ? file : null;
    const raw = Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string"));
    const check = parseStandShow(raw, poster);
    if (!check.ok) { setResult({ ok: false, message: check.message }); return; }
    busy.current = true; setPending(true); setResult(null);
    try {
      const res = await fetch("/api/work/stand-show", { method: "POST", body: form });
      const body = await res.json().catch(() => null) as Result | null;
      setResult(body && typeof body === "object" && "ok" in body ? body : { ok: false, message: "ส่งไม่สำเร็จ ลองใหม่อีกครั้ง" });
    } catch {
      setResult({ ok: false, message: "ส่งไม่สำเร็จ ลองใหม่อีกครั้ง" });
    } finally { busy.current = false; setPending(false); }
  }}>
    <fieldset disabled={pending} className="grid gap-3 sm:grid-cols-2">
      <label className="min-w-0 space-y-1 text-sm sm:col-span-2"><span>ชื่อโชว์ *</span><input name="showTitle" required maxLength={180} className={input}/></label>
      <label className="min-w-0 space-y-1 text-sm sm:col-span-2"><span>ศิลปินที่แสดง *</span><input name="comedianName" required maxLength={120} className={input}/></label>
      <label className="min-w-0 space-y-1 text-sm"><span>วันที่แสดง *</span><input name="date" type="date" required className={input}/></label>
      <label className="min-w-0 space-y-1 text-sm"><span>เวลาเริ่ม (เวลาไทย) *</span><input name="time" type="time" required className={input}/></label>
      <label className="min-w-0 space-y-1 text-sm"><span>ความยาว (นาที)</span><input name="runtimeMinutes" type="number" inputMode="numeric" min={10} max={240} placeholder="60" className={input}/></label>
      <label className="min-w-0 space-y-1 text-sm"><span>จำนวนที่นั่ง</span><input name="capacity" type="number" inputMode="numeric" min={1} max={5000} placeholder="30" className={input}/></label>
      <label className="min-w-0 space-y-1 text-sm sm:col-span-2"><span>สถานที่</span><input name="venueLabel" maxLength={180} className={input}/></label>
      <label className="min-w-0 space-y-1 text-sm sm:col-span-2"><span>คำโปรยสั้น (ไม่เกิน 360 ตัวอักษร)</span><textarea name="teaser" maxLength={360} rows={2} className="block w-full rounded-lg border border-sand bg-white p-3"/></label>
      <label className="min-w-0 space-y-1 text-sm sm:col-span-2"><span>แคปชัน / รายละเอียดโชว์</span><textarea name="description" maxLength={4000} rows={6} className="block w-full rounded-lg border border-sand bg-white p-3"/></label>
      <label className="min-w-0 space-y-1 text-sm sm:col-span-2"><span>โปสเตอร์ (JPG, PNG หรือ WebP ไม่เกิน 4 MB)</span><input name="poster" type="file" accept={STAND_POSTER_TYPES.join(",")} className="block w-full text-sm"/></label>
    </fieldset>
    <p className="text-sm text-muted">ส่งไปเป็น<strong>ร่าง</strong>เท่านั้น ยังไม่ขึ้นหน้าเว็บ · ราคาตั๋ว ช่วงเปิดขาย และการเผยแพร่ ตั้งต่อในหลังบ้าน STANd</p>
    <button type="submit" disabled={pending} className="min-h-11 rounded-full bg-ink px-5 font-semibold text-white disabled:opacity-50">{pending ? "กำลังส่ง…" : "ส่งร่างไป STANd"}</button>
    {result && (result.ok
      ? <div role="status" className="space-y-2 rounded-xl border border-sand p-4 text-sm">
          <p className="font-semibold">{result.duplicate ? "มีร่างโชว์นี้ใน STANd อยู่แล้ว ไม่ได้สร้างซ้ำ" : "ส่งร่างไป STANd แล้ว"}</p>
          <p>ขั้นต่อไป: เปิดหลังบ้าน STANd เลือกโชว์นี้ เชื่อมศิลปิน ตั้งราคาตั๋ว แล้วกดเผยแพร่ หน้าแลนดิ้งของโชว์จะขึ้นหลังเผยแพร่</p>
          <a href={result.adminUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-full border border-sand px-4 font-semibold">เปิดหลังบ้าน STANd ↗</a>
        </div>
      : <p role="alert" className="text-sm text-red-700">{result.message}</p>)}
  </form>;
}
