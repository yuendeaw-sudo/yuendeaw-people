import Link from "next/link";
import type { PeopleCounts } from "@/lib/people-groups";

// บรรทัดเล็กใต้การ์ดคนในองค์กร: ยอดรวมเท่ากับหน้า /people และบอกคนที่ไม่อยู่ในการ์ดใด
export function PeopleTotalNote({ counts }: { counts: PeopleCounts }) {
  return (
    <p className="text-xs text-muted mt-2">
      <Link href="/people" className="hover:underline">
        รวม {counts.total} คนทำงานอยู่
      </Link>
      {counts.other > 0 && <> · อื่น ๆ {counts.other}</>}
    </p>
  );
}
