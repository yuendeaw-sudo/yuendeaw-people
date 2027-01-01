// WORK-TYPES-1: server-safe type chip for the /work header (no client state).
/** Type chip for the /work header: colour stripe + icon + type/template label. */
export function WorkProjectTypeBadge({ color, icon, label, detail }: { color: string; icon: string; label: string; detail?: string | null }) {
  return <p data-work-type-badge="" className="inline-flex min-h-9 items-center gap-2 rounded-full bg-[#17150F] py-1 pl-1 pr-4 text-sm font-semibold text-[#FBF7EE]">
    <span aria-hidden className="grid h-7 w-7 place-items-center rounded-full text-base" style={{ background: color }}>{icon}</span>
    <span>{label}</span>{detail && <span className="font-normal text-[#C9C0B0]">· {detail}</span>}
  </p>;
}
