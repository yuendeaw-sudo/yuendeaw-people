// นิยามกลุ่มคนในองค์กร ใช้ร่วมกันทุกหน้า (หน้าหลัก, Owner Room, /people) เพื่อให้ตัวเลขตรงกัน
// ทดลองงาน = ประเภทการจ้าง "probation" หรือสถานะ "probation" (นับครั้งเดียว ไม่นับซ้ำในกลุ่มอื่น)
// ศิษย์เก่า / ออกแล้ว ไม่นับในกลุ่มคนทำงาน

export type PeopleGroupKey = "full_time" | "probation" | "intern" | "freelance" | "other";

export type PeopleGroupInput = {
  status?: string | null;
  // Supabase อาจคืนความสัมพันธ์เป็น object หรือ array (ตามชนิดที่ infer ได้)
  employment_types?: { key?: string | null } | { key?: string | null }[] | null;
};

function employmentKey(e: PeopleGroupInput): string | null {
  const t = Array.isArray(e.employment_types) ? e.employment_types[0] : e.employment_types;
  return t?.key ?? null;
}

export const PEOPLE_GROUPS: { key: Exclude<PeopleGroupKey, "other">; label: string; icon: string }[] = [
  { key: "full_time", label: "พนักงานประจำ", icon: "Users" },
  { key: "probation", label: "ทดลองงาน", icon: "Clock" },
  { key: "intern", label: "เด็กฝึกงาน", icon: "GraduationCap" },
  { key: "freelance", label: "ฟรีแลนซ์", icon: "Briefcase" },
];

export const OTHER_GROUP = { key: "other" as const, label: "อื่น ๆ", icon: "User" };

export function isAlumni(e: PeopleGroupInput) {
  return e.status === "alumni" || e.status === "inactive";
}

export function peopleGroupOf(e: PeopleGroupInput): PeopleGroupKey {
  const key = employmentKey(e);
  if (key === "probation" || e.status === "probation") return "probation";
  if (key === "full_time" || key === "intern" || key === "freelance") return key;
  return "other";
}

export type PeopleCounts = Record<PeopleGroupKey, number> & { total: number };

/** นับคนทำงานอยู่ (ไม่รวมศิษย์เก่า) แยกตามกลุ่ม ผลรวมทุกกลุ่ม = total */
export function countPeopleGroups(list: PeopleGroupInput[]): PeopleCounts {
  const counts: PeopleCounts = { full_time: 0, probation: 0, intern: 0, freelance: 0, other: 0, total: 0 };
  for (const e of list) {
    if (isAlumni(e)) continue;
    counts[peopleGroupOf(e)] += 1;
    counts.total += 1;
  }
  return counts;
}

/** อยู่ระหว่างทดลองงาน — นิยามเดียวกับการ์ดหน้าหลัก / Owner Room / people (ไม่รวมศิษย์เก่า) ใช้กับตัวเตือนประจำวันด้วย */
export function isOnProbation(e: PeopleGroupInput): boolean {
  return !isAlumni(e) && peopleGroupOf(e) === "probation";
}
