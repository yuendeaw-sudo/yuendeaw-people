"use client";

import { Fragment } from "react";
import { Icon } from "@/components/Icon";
import { requestOpenForm, type QuickForm } from "@/lib/open-form";

const ACTIONS: { form: QuickForm; label: string; icon: string; className: string }[] = [
  { form: "leave", label: "ขอลา", icon: "CalendarPlus", className: "btn-brand" },
  { form: "wfh", label: "WFH / นอกออฟฟิศ", icon: "Laptop", className: "btn-outline" },
  { form: "ot", label: "เบิก OT", icon: "Clock", className: "btn-outline" },
];

/** C1: แถวทางลัด 3 ปุ่มใต้หัวหน้า /time-leave เฉพาะจอ <640px (จอใหญ่ใช้ปุ่มเดิม) */
export function MobileQuickActions() {
  return (
    <div className="sm:hidden grid grid-cols-3 gap-2" data-testid="mobile-quick-actions">
      {ACTIONS.map((a) => (
        <button
          key={a.form}
          type="button"
          onClick={() => requestOpenForm(a.form)}
          className={`${a.className} min-h-[44px] w-full rounded-xl flex-col gap-1 px-2 py-2 text-xs leading-tight text-center`}
        >
          <Icon name={a.icon} className="size-4 shrink-0" />
          {/* ตัดบรรทัดได้เฉพาะหลัง "/" ไม่ตัดกลางคำ เช่น "WFH /" | "นอกออฟฟิศ" (RAINBOW PPL-19) */}
          <span>
            {a.label.split(/(?<=\/) /).map((part, i) => (
              <Fragment key={i}>{i > 0 && " "}<span className="whitespace-nowrap">{part}</span></Fragment>
            ))}
          </span>
        </button>
      ))}
    </div>
  );
}
