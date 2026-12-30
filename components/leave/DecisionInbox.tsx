import Link from "next/link";
import { Icon } from "@/components/Icon";
import type { DecisionItem } from "@/lib/pending-decisions";

const ICON: Record<DecisionItem["key"], string> = {
  leave: "CalendarClock",
  ot: "Clock",
  applications: "FileUser",
};

// B3: "รอคุณตัดสินใจ" at the top of /dashboard and /time-leave. Hidden when nothing waits.
export function DecisionInbox({ items }: { items: DecisionItem[] }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby="decision-inbox-title" className="card border-amber-soft p-4" data-decision-inbox>
      <h2 id="decision-inbox-title" className="mb-2 flex items-center gap-2 text-base font-semibold">
        <Icon name="Inbox" className="size-4 text-amber-ink" aria-hidden="true" /> รอคุณตัดสินใจ
      </h2>
      <ul className="divide-y divide-sand/70">
        {items.map((item) => (
          <li key={item.key}>
            <Link
              href={item.href}
              data-decision={item.key}
              aria-label={`${item.label} ${item.count} รายการ`}
              className="-mx-2 flex min-h-[44px] items-center gap-3 rounded-lg px-2 text-sm hover:bg-sand/50"
            >
              <Icon name={ICON[item.key]} className="size-4 shrink-0 text-muted" aria-hidden="true" />
              <span className="flex-1 font-medium">{item.label}</span>
              <span className="font-semibold">
                {item.count} <span className="font-normal text-muted">รายการ</span>
              </span>
              <Icon name="ChevronRight" className="size-4 shrink-0 text-muted" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
