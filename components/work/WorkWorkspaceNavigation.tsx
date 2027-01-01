"use client";
import { useEffect, useRef, useState } from "react";
import { WorkProjectWorkspace } from "./WorkProjectWorkspace";
import { acceptWorkNavigationWorkspace, acceptWorkNavigationRefresh, workNavigationHref, type WorkNavigation, type WorkNavigationState } from "@/lib/work-navigation";
import { WORK_TEXT, weekName, weekRange } from "@/lib/work-labels";
import type { WorkView } from "@/lib/work-board";
import type { WorkDirectory } from "@/lib/work-directory";
import type { WorkWorkspace } from "@/lib/work-workspace";
import type { WorkOperation, WorkCommandResult } from "@/lib/work-commands";
type Props = {
  directory: WorkDirectory; navigation: WorkNavigation; initial: WorkWorkspace;
  submit: (op: WorkOperation, input: Record<string, unknown>) => Promise<WorkCommandResult>;
  reload: () => Promise<WorkNavigationState>;
  view?: WorkView; isOwner?: boolean;
};
const pill = "inline-grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface text-lg";
/** Project + week picker around the workspace. Callbacks must independently reauthorize.
 * Changing project or week is a full GET navigation, which clears the previous workspace. */
export function WorkWorkspaceNavigation({ directory: initialDirectory, navigation: nav, initial, submit, reload, view: initialView, isOwner = false }: Props) {
  const [directory, setDirectory] = useState(initialDirectory);
  const [locked, setLocked] = useState(false);
  const [held, setHeld] = useState(false);
  const [invalidated, setInvalidated] = useState(false);
  const [view, setView] = useState<WorkView | undefined>(initialView);
  const lock = useRef(false);
  const heldRef = useRef(false);
  const updateLock = (value: boolean) => { lock.current = value; setLocked(value); };
  const blocked = locked || held;
  useEffect(() => {
    if (!blocked) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [blocked]);
  if (invalidated) return <section className="space-y-2"><p role="alert">ไม่สามารถยืนยันสิทธิ์ล่าสุดได้</p><button type="button" className="min-h-11 rounded-full border border-sand px-4" onClick={() => window.location.reload()}>โหลดหน้าใหม่</button></section>;
  if (directory.state !== "ready" || nav.state === "unavailable") return <section className="space-y-2"><p role="status">{WORK_TEXT.directoryFailed}</p><a href="/work" className="inline-flex min-h-11 items-center rounded-full border border-sand px-4 font-semibold">{WORK_TEXT.retry}</a></section>;
  if (nav.state === "empty") return <p role="status">{WORK_TEXT.noProject}</p>;
  if (nav.state !== "ready") return <section className="space-y-2"><p role="alert">{WORK_TEXT.invalidProject}</p><a href="/work" className="inline-flex min-h-11 items-center underline">{WORK_TEXT.backToWork}</a></section>;
  const selected = directory.projects.find(p => p.id === nav.project.id && p.mode === nav.project.mode);
  if (!selected || directory.actorId !== nav.actorId) return <section className="space-y-2"><p role="alert">{WORK_TEXT.invalidProject}</p><a href="/work" className="inline-flex min-h-11 items-center underline">{WORK_TEXT.backToWork}</a></section>;
  const stop = (e: { preventDefault: () => void }) => { if (lock.current || heldRef.current) e.preventDefault(); };
  const link = (week: string | null, label: string, text: string) => week && !blocked
    ? <a onClick={stop} aria-label={label} className={pill} href={workNavigationHref(selected.id, week, view)}>{text}</a>
    : <span aria-disabled="true" aria-label={label} role="link" className={pill + " opacity-40"}>{text}</span>;
  function changeView(next: WorkView) {
    setView(next);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("view", next);
      window.history.replaceState(window.history.state, "", url);
    } catch { /* keep in-memory view */ }
  }
  const toolbar = <nav aria-label="เลือกโปรเจกต์และสัปดาห์" className="flex flex-col gap-2">
    <form method="get" onSubmit={stop} className="min-w-0">
      <label className="block text-xs font-semibold text-muted" id="work-navigation-project-label" htmlFor="work-navigation-project">โปรเจกต์</label>
      <span className="relative inline-block min-w-0 max-w-full">
        <select id="work-navigation-project" aria-labelledby="work-navigation-project-label" disabled={blocked} name="project" defaultValue={selected.id}
          onChange={e => { if (lock.current || heldRef.current) return; e.currentTarget.form?.requestSubmit(); }}
          className="block min-h-11 w-auto min-w-0 max-w-full appearance-none truncate rounded-xl bg-transparent py-0 pl-0 pr-8 text-2xl font-bold text-ink disabled:opacity-60">
          {directory.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <span aria-hidden className="pointer-events-none absolute inset-y-0 right-1 flex items-center text-base text-muted">▼</span>
      </span>
      <input type="hidden" name="week" value={nav.week} />
      {view && <input type="hidden" name="view" value={view} />}
      <noscript><button type="submit" className="mt-2 min-h-11 rounded-full border border-sand px-4 text-sm">เปิด</button></noscript>
    </form>
    <div className="inline-flex max-w-full items-center gap-1 self-start rounded-full bg-sand/60 p-1" data-work-week="">
      {link(nav.previous, "สัปดาห์ก่อนหน้า", "‹")}
      <span className="min-w-0 truncate px-1 text-sm">
        <b className="font-semibold">{nav.today && nav.week !== nav.today ? <a onClick={stop} href={workNavigationHref(selected.id, nav.today, view)} aria-label={"กลับไป" + weekName(nav.today, nav.today)} className="inline-flex min-h-11 items-center underline">{weekName(nav.week, nav.today)}</a> : weekName(nav.week, nav.today)}</b>
        <span className="text-muted"> · {weekRange(nav.week, nav.today ?? undefined)}</span></span>
      {link(nav.next, "สัปดาห์ถัดไป", "›")}
    </div>
    {blocked && <p role="status" className="text-xs text-muted sm:hidden">รอบันทึกให้เสร็จก่อนเปลี่ยนโปรเจกต์หรือสัปดาห์</p>}
  </nav>;
  return <WorkProjectWorkspace key={nav.actorId + ":" + selected.id + ":" + nav.week + ":" + selected.mode} initial={acceptWorkNavigationWorkspace(nav, initial)}
    view={view} onView={changeView} isOwner={isOwner} toolbar={toolbar}
    hold={value => { heldRef.current = value; setHeld(value); }}
    submit={async (op, input) => {
      if (lock.current) return { ok: false, message: "กรุณาโหลดข้อมูลล่าสุดก่อนทำรายการถัดไป" };
      updateLock(true);
      return submit(op, input);
    }} reload={async () => {
      try {
        const next = acceptWorkNavigationRefresh(nav, await reload());
        if (!next) { setDirectory({ state: "unavailable" }); setInvalidated(true); return { state: "unavailable" }; }
        setDirectory(next.directory);
        return next.initial;
      } catch { setDirectory({ state: "unavailable" }); setInvalidated(true); return { state: "unavailable" }; }
      finally { updateLock(false); }
    }} />;
}
