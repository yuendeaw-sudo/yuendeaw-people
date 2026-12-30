// DATA-14 — กันรายการยาวถูกตัดเงียบ
// PostgREST (Supabase) ส่งได้สูงสุด 1,000 แถวต่อคำขอ (max-rows) แถวที่เกินถูกตัดทิ้งโดยไม่มี error
// ไฟล์นี้รวมตัวช่วย 2 แบบ: ดึงครบทุกหน้า (สำหรับตัวเลขที่ใช้คำนวณ) และแบ่งหน้า (สำหรับรายการที่แสดงผล)

/** ขนาดหน้าที่ปลอดภัย = ค่า max-rows เริ่มต้นของ Supabase */
export const DB_PAGE_SIZE = 1000;
/** กันวนไม่รู้จบ: สูงสุด 50 หน้า (50,000 แถว) ต่อการดึงหนึ่งครั้ง */
export const DB_MAX_PAGES = 50;

type PageResult<T> = { data: T[] | null; error: { message: string } | null };

/**
 * ดึงทุกแถวด้วย .range() ทีละหน้า จนได้หน้าที่สั้นกว่าขนาดหน้า
 * `page(from, to)` ต้องสร้าง query ใหม่ทุกครั้ง และต้องมี .order() ที่คงที่ (เช่นเรียงตามวันที่/คีย์)
 */
export async function fetchAllRows<T>(
  page: (from: number, to: number) => PromiseLike<PageResult<T>>,
  opts: { pageSize?: number; maxPages?: number } = {}
): Promise<{ rows: T[]; truncated: boolean; error: string | null }> {
  const size = Math.max(1, opts.pageSize ?? DB_PAGE_SIZE);
  const maxPages = Math.max(1, opts.maxPages ?? DB_MAX_PAGES);
  const rows: T[] = [];
  for (let p = 0; p < maxPages; p++) {
    const from = p * size;
    const { data, error } = await page(from, from + size - 1);
    if (error) return { rows, truncated: false, error: error.message };
    const chunk = data ?? [];
    rows.push(...chunk);
    if (chunk.length < size) return { rows, truncated: false, error: null };
  }
  return { rows, truncated: true, error: null };
}

/** จำนวนแถวต่อหน้าของรายการที่แสดงผล */
export const LIST_PAGE_SIZE = 50;

/** อ่านเลขหน้าจาก searchParams (?page=2) — ค่าแปลก/ติดลบ/ไม่ใช่ตัวเลข → หน้า 1 */
export function parsePage(raw: unknown): number {
  const v = Array.isArray(raw) ? raw[0] : raw;
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

/** ช่วงแถวสำหรับ .range(from, to) ของหน้าที่ระบุ */
export function pageRange(page: number, pageSize = LIST_PAGE_SIZE): { from: number; to: number } {
  const p = Math.max(1, Math.floor(page) || 1);
  const from = (p - 1) * pageSize;
  return { from, to: from + pageSize - 1 };
}

/** จำนวนหน้าทั้งหมดจากยอดรวม (อย่างน้อย 1) */
export function pageCount(total: number | null | undefined, pageSize = LIST_PAGE_SIZE): number {
  const t = Math.max(0, Number(total) || 0);
  return Math.max(1, Math.ceil(t / pageSize));
}
