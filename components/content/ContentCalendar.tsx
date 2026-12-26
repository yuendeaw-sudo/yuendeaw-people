"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card, Badge, StatCard } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { cn } from "@/lib/utils";
import {
  CONTENT_FORMATS, CONTENT_PLATFORMS, CONTENT_SLOTS, EDITABLE_STATUSES, STATUS_META,
  isDirectMedia, monthInfo, unreadySlots,
  type ContentAction, type ContentMedia, type ContentStatus,
} from "@/lib/content";

export type CalendarPost = {
  id: string; title: string; caption: string; platforms: string[]; format: string; pillar: string | null;
  post_date: string; post_time: string; media: ContentMedia[]; notes: string | null; status: ContentStatus;
  created_by_name: string | null; review_note: string | null; approved_by_name: string | null; approved_at: string | null;
  scheduled_by: string | null; scheduled_at: string | null; metricool_ref: string | null;
  published_at: string | null; post_urls: string[];
};
type Perms = { create: boolean; edit: boolean; approve: boolean; remove: boolean };
type EventRow = { id: string; action: string; to_status: string | null; actor_kind: string; actor_name: string | null; note: string | null; created_at: string };

const MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const WEEKDAYS = ["จ", "อ", "พ", "พฤ", "ศ", "ส", "อา"];
const ACTION_LABEL: Record<string, string> = {
  create: "สร้างชิ้นงาน", edit: "แก้ไขเนื้อหา", submit: "ส่งตรวจ", approve: "อนุมัติ",
  request_changes: "ขอแก้", mark_scheduled: "ตั้งเวลาโพสต์แล้ว", mark_published: "โพสต์แล้ว",
};
const longDate = (date: string) => new Intl.DateTimeFormat("th-TH", {
  weekday: "long", day: "numeric", month: "long", timeZone: "UTC",
}).format(new Date(`${date}T00:00:00Z`));
const shortDate = (date: string) => new Intl.DateTimeFormat("th-TH", {
  day: "numeric", month: "short", timeZone: "UTC",
}).format(new Date(`${date}T00:00:00Z`));
const stamp = (iso: string) => new Intl.DateTimeFormat("th-TH", {
  day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok",
}).format(new Date(iso));
const platformLabel = (keys: string[]) =>
  CONTENT_PLATFORMS.filter((p) => keys.includes(p.key)).map((p) => p.label).join(" + ");

async function call(url: string, method: string, body?: unknown): Promise<{ ok: true; data: any } | { ok: false; error: string }> {
  try {
    const res = await fetch(url, {
      method, headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return res.ok ? { ok: true, data } : { ok: false, error: data?.error || `ทำรายการไม่สำเร็จ (${res.status})` };
  } catch {
    return { ok: false, error: "เชื่อมต่อไม่ได้ กรุณาลองใหม่" };
  }
}

export function ContentCalendar({ posts, reviewQueue, ym, today, perms }: {
  posts: CalendarPost[]; reviewQueue: CalendarPost[]; ym: string; today: string; perms: Perms;
}) {
  const router = useRouter();
  const info = monthInfo(ym);
  const [selected, setSelected] = useState(today.startsWith(ym) ? today : info.first);
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<{ post?: CalendarPost; date: string; time: string } | null>(null);

  // เปลี่ยนเดือนแล้วให้วันที่เลือกตามไปอยู่ในเดือนนั้น
  useEffect(() => { setSelected(today.startsWith(ym) ? today : `${ym}-01`); }, [ym, today]);

  const byDate = useMemo(() => {
    const map = new Map<string, CalendarPost[]>();
    for (const p of posts) map.set(p.post_date, [...(map.get(p.post_date) ?? []), p]);
    return map;
  }, [posts]);
  const all = useMemo(() => {
    const map = new Map<string, CalendarPost>();
    for (const p of [...posts, ...reviewQueue]) map.set(p.id, p);
    return map;
  }, [posts, reviewQueue]);

  const monthPosts = posts.filter((p) => p.post_date.startsWith(ym));
  const unready = unreadySlots(posts, today, 7);
  const approvedWaiting = posts.filter((p) => p.status === "approved").length;
  const dayPosts = byDate.get(selected) ?? [];
  const extra = dayPosts.filter((p) => !(CONTENT_SLOTS as readonly string[]).includes(p.post_time));
  const open = openId ? all.get(openId) : undefined;
  const refresh = () => router.refresh();

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="รอตรวจ" value={reviewQueue.length} icon="Eye" tone={reviewQueue.length ? "amber" : "mint"} hint="ทุกวันที่ รวมนอกเดือนนี้" />
        <StatCard label="อนุมัติแล้ว · รอตั้งเวลา" value={approvedWaiting} icon="Send" tone="mint" hint="คิวส่งต่อผู้โพสต์" />
        <StatCard label="ตั้งเวลา / โพสต์แล้ว เดือนนี้" value={monthPosts.filter((p) => ["scheduled", "published"].includes(p.status)).length} icon="CalendarCheck" tone="grape" />
        <StatCard label="รอบที่ยังไม่พร้อม 7 วันข้างหน้า" value={`${unready.length}/21`} icon="AlertTriangle" tone={unready.length ? "rose" : "mint"} hint="ยังไม่มีงาน หรือยังไม่ผ่านอนุมัติ" />
      </div>

      {reviewQueue.length > 0 && (
        <Card className="!p-4 border-amber/40">
          <h2 className="font-semibold flex items-center gap-2 mb-3">
            <Icon name="Eye" className="size-5 text-amber" /> คิวรอตรวจ
            <Badge tone="amber">{reviewQueue.length} ชิ้น</Badge>
          </h2>
          <ul className="divide-y divide-sand">
            {reviewQueue.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => setOpenId(p.id)} className="w-full flex items-center gap-3 py-2.5 text-left hover:bg-sand/40 rounded-lg px-2 -mx-2">
                  <span className="text-xs font-semibold text-muted w-24 shrink-0">{shortDate(p.post_date)} · {p.post_time}</span>
                  <span className="flex-1 min-w-0 truncate text-sm font-medium">{p.title}</span>
                  <span className="hidden sm:inline text-xs text-muted shrink-0">{platformLabel(p.platforms)}</span>
                  <span className="chip bg-brand text-ink shrink-0">ตรวจ</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="!p-3 sm:!p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-1">
            <Link href={`/content?m=${info.prev}`} aria-label="เดือนก่อนหน้า" className="btn-ghost !px-2.5"><Icon name="ChevronLeft" className="size-4" /></Link>
            <h2 className="font-semibold px-2 min-w-36 text-center">{MONTHS[info.month - 1]} {info.year + 543}</h2>
            <Link href={`/content?m=${info.next}`} aria-label="เดือนถัดไป" className="btn-ghost !px-2.5"><Icon name="ChevronRight" className="size-4" /></Link>
            {!today.startsWith(ym) && <Link href="/content" className="btn-outline ml-1">วันนี้</Link>}
          </div>
          {perms.create && (
            <button type="button" className="btn-brand" onClick={() => setForm({ date: selected, time: CONTENT_SLOTS[0] })}>
              <Icon name="Plus" className="size-4" /> เพิ่มชิ้นงาน
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted mb-3">
          {(Object.keys(STATUS_META) as ContentStatus[]).map((s) => (
            <span key={s} className="inline-flex items-center gap-1.5"><i className={cn("size-2.5 rounded-full", STATUS_META[s].dot)} />{STATUS_META[s].label}</span>
          ))}
          <span className="inline-flex items-center gap-1.5"><i className="size-2.5 rounded-full border border-dashed border-muted" />ยังไม่มีงาน</span>
        </div>

        <div className="grid grid-cols-7 gap-1" role="group" aria-label={`ปฏิทินคอนเทนต์ ${MONTHS[info.month - 1]} ${info.year + 543}`}>
          {WEEKDAYS.map((d) => <div key={d} className="text-center text-xs text-muted py-1">{d}</div>)}
          {Array.from({ length: info.lead }, (_, i) => <div key={`lead-${i}`} aria-hidden="true" />)}
          {Array.from({ length: info.days }, (_, i) => {
            const date = `${ym}-${String(i + 1).padStart(2, "0")}`;
            const list = byDate.get(date) ?? [];
            const slots = CONTENT_SLOTS.map((t) => list.filter((p) => p.post_time === t));
            const filled = slots.filter((s) => s.length).length;
            return (
              <button
                key={date} type="button" onClick={() => setSelected(date)} aria-pressed={selected === date}
                aria-label={`${longDate(date)} มีงาน ${filled} จาก 3 รอบ`}
                className={cn(
                  "min-h-16 sm:min-h-24 rounded-xl border p-1 sm:p-1.5 text-left align-top transition flex flex-col gap-1",
                  selected === date ? "border-brand ring-2 ring-brand/30 bg-brand-soft/30" : "border-sand hover:bg-sand/40",
                  date < today && "opacity-60"
                )}
              >
                <span className={cn("text-xs font-semibold leading-none", date === today && "inline-grid place-items-center size-5 rounded-full bg-ink text-paper")}>{i + 1}</span>
                <span className="flex sm:flex-col gap-1 mt-auto sm:mt-0">
                  {slots.map((s, idx) => {
                    const p = s[0];
                    return (
                      <span key={CONTENT_SLOTS[idx]} className={cn(
                        "flex items-center gap-1 rounded-md sm:px-1 sm:py-0.5 text-[11px] leading-tight min-w-0",
                        p ? "sm:bg-sand/60" : "sm:border sm:border-dashed sm:border-sand text-muted"
                      )}>
                        <i className={cn("size-2.5 shrink-0 rounded-full", p ? STATUS_META[p.status].dot : "border border-dashed border-muted")} />
                        <span className="hidden sm:inline shrink-0 tabular-nums">{CONTENT_SLOTS[idx].slice(0, 2)}</span>
                        <span className="hidden sm:inline truncate">{p ? p.title : "ว่าง"}</span>
                      </span>
                    );
                  })}
                </span>
              </button>
            );
          })}
        </div>
      </Card>

      <Card>
        <h2 className="font-semibold mb-3 flex flex-wrap items-center gap-2">
          <Icon name="CalendarDays" className="size-5 text-gold" /> {longDate(selected)}
          {selected === today && <Badge tone="brand">วันนี้</Badge>}
        </h2>
        <div className="grid md:grid-cols-3 gap-3">
          {CONTENT_SLOTS.map((time) => {
            const list = dayPosts.filter((p) => p.post_time === time);
            return (
              <section key={time} aria-label={`รอบ ${time} น.`} className="rounded-xl2 border border-sand p-3 space-y-2">
                <h3 className="text-sm font-semibold text-muted">รอบ {time} น.</h3>
                {list.map((p) => <PostTile key={p.id} post={p} onOpen={() => setOpenId(p.id)} />)}
                {!list.length && (
                  <div className="rounded-xl border border-dashed border-sand p-4 text-center text-sm text-muted">
                    ยังไม่มีชิ้นงาน
                    {perms.create && (
                      <button type="button" className="btn-outline mt-2 w-full" onClick={() => setForm({ date: selected, time })}>
                        <Icon name="Plus" className="size-4" /> เพิ่มรอบนี้
                      </button>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
        {extra.length > 0 && (
          <div className="mt-4 space-y-2">
            <h3 className="text-sm font-semibold text-muted">นอกรอบประจำ</h3>
            <div className="grid md:grid-cols-3 gap-3">{extra.map((p) => <PostTile key={p.id} post={p} showTime onOpen={() => setOpenId(p.id)} />)}</div>
          </div>
        )}
      </Card>

      {open && (
        <PostDetail
          post={open} perms={perms}
          onClose={() => setOpenId(null)} onChanged={refresh}
          onEdit={() => { setOpenId(null); setForm({ post: open, date: open.post_date, time: open.post_time }); }}
        />
      )}
      {form && <PostForm key={form.post?.id ?? `${form.date}-${form.time}`} init={form} onClose={() => setForm(null)} onSaved={() => { setForm(null); refresh(); }} />}
    </div>
  );
}

function PostTile({ post, onOpen, showTime }: { post: CalendarPost; onOpen: () => void; showTime?: boolean }) {
  const meta = STATUS_META[post.status];
  const thumb = post.media.find((m) => m.kind === "image" && isDirectMedia(m));
  return (
    <button type="button" onClick={onOpen} className="w-full text-left rounded-xl border border-sand overflow-hidden hover:shadow-card transition bg-surface">
      {thumb && <img src={thumb.url} alt="" className="w-full aspect-[4/3] object-cover bg-sand" loading="lazy" />}
      <div className="p-3 space-y-1.5">
        <Badge tone={meta.tone}>{meta.label}</Badge>
        <p className="text-sm font-semibold leading-snug">{showTime && <span className="text-muted">{post.post_time} · </span>}{post.title}</p>
        <p className="text-xs text-muted">{platformLabel(post.platforms)} · {CONTENT_FORMATS.find((f) => f.key === post.format)?.label ?? post.format}</p>
      </div>
    </button>
  );
}

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto" role="dialog" aria-modal="true" aria-label={title}>
      <div className="fixed inset-0 bg-ink/40" onClick={onClose} />
      <div className="relative min-h-full grid place-items-center p-3 sm:p-4">
        <div className={cn("relative card p-4 sm:p-6 w-full", wide ? "max-w-3xl" : "max-w-xl")}>
          <div className="flex items-start justify-between gap-3 mb-4">
            <h3 className="font-bold text-lg leading-snug">{title}</h3>
            <button type="button" onClick={onClose} aria-label="ปิด" className="text-muted hover:text-ink shrink-0"><Icon name="X" className="size-5" /></button>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

function PostDetail({ post, perms, onClose, onChanged, onEdit }: {
  post: CalendarPost; perms: Perms; onClose: () => void; onChanged: () => void; onEdit: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [ref, setRef] = useState("");
  const [events, setEvents] = useState<EventRow[] | null>(null);
  const meta = STATUS_META[post.status];
  const editable = EDITABLE_STATUSES.includes(post.status);

  useEffect(() => {
    let live = true;
    call(`/api/content/posts/${post.id}`, "GET").then((r) => { if (live) setEvents(r.ok ? r.data.events ?? [] : []); });
    return () => { live = false; };
  }, [post.id, post.status]);

  async function act(action: ContentAction, extra: Record<string, unknown> = {}) {
    setBusy(true); setError(null);
    const r = await call(`/api/content/posts/${post.id}/action`, "POST", { action, ...extra });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setAsking(false); setNote("");
    onChanged();
  }
  async function remove() {
    if (!confirm("ลบชิ้นงานนี้?")) return;
    setBusy(true); setError(null);
    const r = await call(`/api/content/posts/${post.id}`, "DELETE");
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onClose(); onChanged();
  }

  return (
    <Modal title={post.title} onClose={onClose} wide>
      <div className="flex flex-wrap items-center gap-2 text-sm mb-4">
        <Badge tone={meta.tone}>{meta.label}</Badge>
        <span className="font-semibold">{longDate(post.post_date)} · {post.post_time} น.</span>
        <span className="text-muted">{platformLabel(post.platforms)} · {CONTENT_FORMATS.find((f) => f.key === post.format)?.label ?? post.format}</span>
        {post.pillar && <Badge tone="grape">{post.pillar}</Badge>}
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <div className="space-y-2">
          {post.media.length === 0 && <div className="rounded-xl border border-dashed border-sand p-6 text-center text-sm text-muted">ยังไม่ได้แนบภาพ / วิดีโอ</div>}
          {post.media.map((m, i) => isDirectMedia(m) ? (
            m.kind === "video"
              ? <video key={i} src={m.url} controls preload="metadata" className="w-full rounded-xl bg-ink" />
              : <a key={i} href={m.url} target="_blank" rel="noreferrer"><img src={m.url} alt={`ภาพประกอบ ${i + 1}`} className="w-full rounded-xl bg-sand" loading="lazy" /></a>
          ) : (
            <a key={i} href={m.url} target="_blank" rel="noreferrer" className="btn-outline w-full !justify-start">
              <Icon name={m.kind === "video" ? "Film" : "Image"} className="size-4 shrink-0" />
              <span className="truncate">เปิดไฟล์ {m.kind === "video" ? "วิดีโอ" : "ภาพ"} {i + 1}</span>
              <Icon name="ExternalLink" className="size-3.5 shrink-0 ml-auto" />
            </a>
          ))}
        </div>
        <div className="space-y-3 min-w-0">
          <div>
            <p className="label">แคปชัน <span className="text-muted font-normal">({post.caption.length.toLocaleString()} ตัวอักษร)</span></p>
            <p className="text-sm whitespace-pre-wrap break-words rounded-xl bg-sand/50 p-3 max-h-72 overflow-auto">{post.caption || <span className="text-muted">ยังไม่มีแคปชัน</span>}</p>
          </div>
          {post.notes && <div><p className="label">โน้ตถึงผู้ตรวจ</p><p className="text-sm whitespace-pre-wrap break-words text-muted">{post.notes}</p></div>}
          {post.review_note && (
            <div className={cn("rounded-xl p-3 text-sm", post.status === "changes_requested" ? "bg-rose-soft text-rose" : "bg-sand/60")}>
              <p className="font-semibold mb-0.5">ความเห็นผู้ตรวจ</p><p className="whitespace-pre-wrap break-words">{post.review_note}</p>
            </div>
          )}
          <dl className="text-xs text-muted space-y-1">
            {post.created_by_name && <div>ผู้ส่งงาน: <span className="text-ink">{post.created_by_name}</span></div>}
            {post.approved_by_name && post.approved_at && <div>อนุมัติโดย: <span className="text-ink">{post.approved_by_name}</span> · {stamp(post.approved_at)}</div>}
            {post.scheduled_at && <div>ตั้งเวลาโดย: <span className="text-ink">{post.scheduled_by ?? "—"}</span> · {stamp(post.scheduled_at)}{post.metricool_ref ? ` · อ้างอิง ${post.metricool_ref}` : ""}</div>}
            {post.published_at && <div>บันทึกว่าโพสต์แล้ว: {stamp(post.published_at)}</div>}
            {post.post_urls?.map((u) => <div key={u}><a className="text-gold hover:underline break-all" href={u} target="_blank" rel="noreferrer">{u}</a></div>)}
          </dl>
        </div>
      </div>

      {post.status === "approved" && (
        <p className="mt-4 rounded-xl bg-mint-soft text-mint text-sm px-3 py-2">
          <Icon name="Send" className="size-4 inline mr-1" />อยู่ในคิวส่งต่อแล้ว ผู้โพสต์จะนำไปตั้งเวลาใน Metricool ตามวันและเวลาด้านบน
        </p>
      )}
      {error && <p role="alert" className="text-sm text-rose bg-rose-soft rounded-lg px-3 py-2 mt-4">{error}</p>}

      {asking ? (
        <div className="mt-4 space-y-2">
          <label className="label" htmlFor="review-note">ต้องแก้อะไร</label>
          <textarea id="review-note" className="input" rows={3} autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="เช่น ภาพมืดไป ขอเปลี่ยนภาพปก / แก้ราคาในแคปชัน" />
          <div className="flex gap-2">
            <button type="button" className="btn bg-rose text-white flex-1" disabled={busy || !note.trim()} onClick={() => act("request_changes", { note })}>ส่งกลับไปแก้</button>
            <button type="button" className="btn-ghost" disabled={busy} onClick={() => setAsking(false)}>ยกเลิก</button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          {post.status === "in_review" && perms.approve && (
            <button type="button" className="btn bg-mint text-white flex-1 min-w-40 !py-3 text-base" disabled={busy} onClick={() => act("approve")}>
              <Icon name="Check" className="size-5" /> อนุมัติ
            </button>
          )}
          {["in_review", "approved", "scheduled"].includes(post.status) && perms.approve && (
            <button type="button" className="btn bg-rose-soft text-rose" disabled={busy} onClick={() => setAsking(true)}>
              <Icon name="Undo2" className="size-4" /> {post.status === "in_review" ? "ขอแก้" : "ดึงกลับมาแก้"}
            </button>
          )}
          {["draft", "changes_requested"].includes(post.status) && (perms.create || perms.edit) && (
            <button type="button" className="btn-brand flex-1 min-w-40" disabled={busy} onClick={() => act("submit")}>
              <Icon name="Send" className="size-4" /> ส่งตรวจ
            </button>
          )}
          {post.status === "approved" && (perms.edit || perms.approve) && (
            <span className="flex flex-1 min-w-64 gap-2">
              <input className="input" aria-label="อ้างอิง Metricool" placeholder="อ้างอิง Metricool (ถ้ามี)" value={ref} onChange={(e) => setRef(e.target.value)} />
              <button type="button" className="btn bg-grape text-white shrink-0" disabled={busy} onClick={() => act("mark_scheduled", { metricool_ref: ref })}>ตั้งเวลาแล้ว</button>
            </span>
          )}
          {post.status === "scheduled" && (perms.edit || perms.approve) && (
            <button type="button" className="btn-brand" disabled={busy} onClick={() => act("mark_published")}>บันทึกว่าโพสต์แล้ว</button>
          )}
          {editable && perms.edit && <button type="button" className="btn-outline" disabled={busy} onClick={onEdit}><Icon name="Pencil" className="size-4" /> แก้ไข</button>}
          {editable && perms.remove && <button type="button" className="btn-ghost text-rose" disabled={busy} onClick={remove}>ลบ</button>}
        </div>
      )}

      <details className="mt-5 text-sm">
        <summary className="cursor-pointer font-semibold text-muted">ประวัติ</summary>
        {events === null ? <p className="text-muted mt-2">กำลังโหลด…</p> : events.length === 0 ? <p className="text-muted mt-2">ยังไม่มีประวัติ</p> : (
          <ul className="mt-2 space-y-1.5">
            {events.map((e) => (
              <li key={e.id} className="flex flex-wrap gap-x-2 text-xs">
                <span className="text-muted tabular-nums">{stamp(e.created_at)}</span>
                <span className="font-semibold">{ACTION_LABEL[e.action] ?? e.action}</span>
                <span className="text-muted">โดย {e.actor_name ?? "—"}{e.actor_kind === "agent" ? " (AI)" : ""}</span>
                {e.note && <span className="w-full text-muted whitespace-pre-wrap">“{e.note}”</span>}
              </li>
            ))}
          </ul>
        )}
      </details>
    </Modal>
  );
}

function PostForm({ init, onClose, onSaved }: {
  init: { post?: CalendarPost; date: string; time: string }; onClose: () => void; onSaved: () => void;
}) {
  const p = init.post;
  const [f, setF] = useState({
    title: p?.title ?? "", caption: p?.caption ?? "", format: p?.format ?? "image", pillar: p?.pillar ?? "",
    post_date: init.date, post_time: init.time, notes: p?.notes ?? "",
    media: (p?.media ?? []).map((m) => m.url).join("\n"),
  });
  const [platforms, setPlatforms] = useState<string[]>(p?.platforms ?? ["facebook", "instagram"]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));
  const captionOver = platforms.includes("instagram") && f.caption.length > 2200;

  async function save(submit: boolean) {
    setBusy(true); setError(null);
    const body = {
      ...f, platforms, submit,
      media: f.media.split("\n").map((u) => u.trim()).filter(Boolean),
    };
    const r = p
      ? await call(`/api/content/posts/${p.id}`, "PATCH", body)
      : await call("/api/content/posts", "POST", body);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onSaved();
  }

  return (
    <Modal title={p ? "แก้ไขชิ้นงาน" : "เพิ่มชิ้นงาน"} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save(false); }} className="space-y-4">
        <div>
          <label className="label" htmlFor="cf-title">ชื่อชิ้นงาน *</label>
          <input id="cf-title" className="input" required maxLength={200} value={f.title} onChange={(e) => set("title", e.target.value)} placeholder="เช่น พาทัวร์ห้อง Podster" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="cf-date">วันที่โพสต์ *</label>
            <input id="cf-date" type="date" className="input" required value={f.post_date} onChange={(e) => set("post_date", e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="cf-time">เวลา (ไทย) *</label>
            <input id="cf-time" type="time" className="input" required list="cf-slots" value={f.post_time} onChange={(e) => set("post_time", e.target.value)} />
            <datalist id="cf-slots">{CONTENT_SLOTS.map((t) => <option key={t} value={t} />)}</datalist>
          </div>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <fieldset>
            <legend className="label">ช่องทาง *</legend>
            <div className="flex gap-2">
              {CONTENT_PLATFORMS.map((pl) => {
                const on = platforms.includes(pl.key);
                return (
                  <button key={pl.key} type="button" aria-pressed={on}
                    onClick={() => setPlatforms((a) => on ? a.filter((x) => x !== pl.key) : [...a, pl.key])}
                    className={cn("chip !py-2 !px-3", on ? "bg-brand-soft text-gold border border-brand" : "bg-sand text-muted")}>
                    {on ? "✓ " : ""}{pl.label}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <div>
            <label className="label" htmlFor="cf-format">รูปแบบ</label>
            <select id="cf-format" className="input" value={f.format} onChange={(e) => set("format", e.target.value)}>
              {CONTENT_FORMATS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="cf-caption">แคปชัน <span className={cn("font-normal", captionOver ? "text-rose" : "text-muted")}>({f.caption.length.toLocaleString()} ตัวอักษร{captionOver ? " · เกิน 2,200 ของ Instagram" : ""})</span></label>
          <textarea id="cf-caption" className="input" rows={6} maxLength={5000} value={f.caption} onChange={(e) => set("caption", e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="cf-media">ลิงก์ภาพ / วิดีโอ <span className="text-muted font-normal">(บรรทัดละ 1 ลิงก์ ขึ้นต้นด้วย https://)</span></label>
          <textarea id="cf-media" className="input" rows={3} value={f.media} onChange={(e) => set("media", e.target.value)} placeholder="https://..." />
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="cf-pillar">เสาเนื้อหา</label>
            <input id="cf-pillar" className="input" maxLength={80} value={f.pillar} onChange={(e) => set("pillar", e.target.value)} placeholder="เช่น ทัวร์ห้อง / เบื้องหลัง" />
          </div>
          <div>
            <label className="label" htmlFor="cf-notes">โน้ตถึงผู้ตรวจ</label>
            <input id="cf-notes" className="input" value={f.notes} onChange={(e) => set("notes", e.target.value)} />
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-rose bg-rose-soft rounded-lg px-3 py-2">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="btn-outline flex-1" disabled={busy}>{busy ? "…" : p ? "บันทึก" : "บันทึกเป็นร่าง"}</button>
          {!p && <button type="button" className="btn-brand flex-1" disabled={busy} onClick={() => save(true)}><Icon name="Send" className="size-4" /> บันทึกและส่งตรวจ</button>}
        </div>
      </form>
    </Modal>
  );
}
