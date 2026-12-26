import Link from "next/link";
import { Icon } from "@/components/Icon";
import { pageCount } from "@/lib/long-lists";

const n = (v: number) => v.toLocaleString("th-TH");
// ปุ่มบนมือถือ (<640px) สูงอย่างน้อย 44px ตามเกณฑ์แตะง่าย · จอใหญ่คงขนาด .btn เดิม
const PAGER_BTN = "btn-ghost min-h-[44px] sm:min-h-0";

// DATA-14 — ตัวเปลี่ยนหน้าของรายการยาว (?page=N) แสดงเมื่อมีมากกว่า 1 หน้า
// เปิดเลขหน้าเกินหน้าสุดท้าย → ไม่แสดงตัวนี้ ให้หน้านั้นแสดง <PageOutOfRange /> แทน
export function ListPager({
  basePath,
  page,
  total,
  pageSize,
  unit = "รายการ",
  position = "bottom",
}: {
  basePath: string;
  page: number;
  total: number;
  pageSize: number;
  unit?: string;
  position?: "top" | "bottom";
}) {
  const pages = pageCount(total, pageSize);
  if (pages <= 1 || page > pages) return null;
  const cur = Math.max(1, page);
  const first = (cur - 1) * pageSize + 1;
  const last = Math.min(total, cur * pageSize);
  const href = (p: number) => (p <= 1 ? basePath : `${basePath}?page=${p}`);
  return (
    <nav
      aria-label={position === "top" ? "เปลี่ยนหน้า (ด้านบน)" : "เปลี่ยนหน้า"}
      className={`flex flex-wrap items-center justify-between gap-3 text-sm ${position === "top" ? "" : "mt-5"}`}
    >
      <span className="text-muted">
        แสดง {n(first)}–{n(last)} จาก {n(total)} {unit} · หน้า {n(cur)}/{n(pages)}
      </span>
      <div className="flex gap-2">
        {cur > 1 ? (
          <Link href={href(cur - 1)} className={PAGER_BTN} rel="prev">
            <Icon name="ChevronLeft" className="size-4" /> ก่อนหน้า
          </Link>
        ) : null}
        {cur < pages ? (
          <Link href={href(cur + 1)} className={PAGER_BTN} rel="next">
            ถัดไป <Icon name="ChevronRight" className="size-4" />
          </Link>
        ) : null}
      </div>
    </nav>
  );
}

// DATA-14 N3 — เปิดหน้าที่ไม่มีอยู่ (ลิงก์เก่า/รายการถูกลบ) แทนหน้าว่างที่ไม่มีทางกลับ
export function PageOutOfRange({
  basePath,
  page,
  total,
  pageSize,
}: {
  basePath: string;
  page: number;
  total: number;
  pageSize: number;
}) {
  const pages = pageCount(total, pageSize);
  return (
    <div role="status" className="card p-8 text-center space-y-3">
      <div className="font-semibold">ไม่มีรายการในหน้านี้</div>
      <p className="text-sm text-muted">
        หน้า {n(page)} ไม่มีแล้ว{total > 0 ? ` (ตอนนี้มีทั้งหมด ${n(pages)} หน้า)` : ""}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Link href={basePath} className="btn-brand min-h-[44px] sm:min-h-0">
          กลับหน้าแรก
        </Link>
        {pages > 1 ? (
          <Link href={`${basePath}?page=${pages}`} className="btn-ghost min-h-[44px] sm:min-h-0">
            ไปหน้าสุดท้าย
          </Link>
        ) : null}
      </div>
    </div>
  );
}
