import Link from "next/link";
import { Icon } from "@/components/Icon";
import { pageCount } from "@/lib/long-lists";

// DATA-14 — ตัวเปลี่ยนหน้าของรายการยาว (?page=N) แสดงเมื่อมีมากกว่า 1 หน้า
export function ListPager({
  basePath,
  page,
  total,
  pageSize,
  unit = "รายการ",
}: {
  basePath: string;
  page: number;
  total: number;
  pageSize: number;
  unit?: string;
}) {
  const pages = pageCount(total, pageSize);
  if (pages <= 1) return null;
  const cur = Math.min(Math.max(1, page), pages);
  const first = (cur - 1) * pageSize + 1;
  const last = Math.min(total, cur * pageSize);
  const href = (p: number) => (p <= 1 ? basePath : `${basePath}?page=${p}`);
  return (
    <nav aria-label="เปลี่ยนหน้า" className="flex flex-wrap items-center justify-between gap-3 mt-5 text-sm">
      <span className="text-muted">
        แสดง {first}–{last} จาก {total} {unit} · หน้า {cur}/{pages}
      </span>
      <div className="flex gap-2">
        {cur > 1 ? (
          <Link href={href(cur - 1)} className="btn-ghost" rel="prev">
            <Icon name="ChevronLeft" className="size-4" /> ก่อนหน้า
          </Link>
        ) : null}
        {cur < pages ? (
          <Link href={href(cur + 1)} className="btn-ghost" rel="next">
            ถัดไป <Icon name="ChevronRight" className="size-4" />
          </Link>
        ) : null}
      </div>
    </nav>
  );
}
