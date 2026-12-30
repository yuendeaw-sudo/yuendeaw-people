"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Card } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { formatTHB, formatThaiDate, toCE, todayBangkok } from "@/lib/utils";
import { WORK_MODES } from "@/lib/phase2-labels";
import { departedLabel, formStatusOptions, formStatusPayload, isDeparted, statusHints } from "@/lib/employee-form-status";

type Opt = { id: string; name: string };
type RoleOpt = { id: string; name: string; key: string };

// 10 ธนาคารหลักของไทย (เก็บชื่อไทยลงคอลัมน์ bank_name)
const THAI_BANKS = [
  "ธนาคารกสิกรไทย (KBANK)",
  "ธนาคารไทยพาณิชย์ (SCB)",
  "ธนาคารกรุงเทพ (BBL)",
  "ธนาคารกรุงไทย (KTB)",
  "ธนาคารกรุงศรีอยุธยา (BAY)",
  "ธนาคารทหารไทยธนชาต (ttb)",
  "ธนาคารออมสิน (GSB)",
  "ธนาคารเพื่อการเกษตรและสหกรณ์ (ธ.ก.ส.)",
  "ธนาคารยูโอบี (UOB)",
  "ธนาคารซีไอเอ็มบีไทย (CIMB)",
];

// เลขที่บัญชีไทยมาตรฐาน 10 หลัก จัดรูปแบบ XXX-X-XXXXX-X
function formatThaiAccount(v: string) {
  const d = v.replace(/\D/g, "").slice(0, 10);
  return [d.slice(0, 3), d.slice(3, 4), d.slice(4, 9), d.slice(9, 10)].filter(Boolean).join("-");
}

// เลขบัตรประชาชนไทย 13 หลัก จัดรูปแบบ X-XXXX-XXXXX-XX-X
function formatThaiID(v: string) {
  const d = v.replace(/\D/g, "").slice(0, 13);
  return [d.slice(0, 1), d.slice(1, 5), d.slice(5, 10), d.slice(10, 12), d.slice(12, 13)]
    .filter(Boolean)
    .join("-");
}

function Section({ title, icon, children }: { title: string; icon: string; children: React.ReactNode }) {
  return (
    <Card>
      <h3 className="font-semibold mb-4 flex items-center gap-2">
        <Icon name={icon} className="size-4 text-gold" /> {title}
      </h3>
      {children}
    </Card>
  );
}

export function EmployeeForm({
  mode,
  employee,
  options,
  currentRoleIds = [],
  compHistory = [],
  canSensitive,
  canAssignRoles,
  canManageStatus = false,
}: {
  mode: "create" | "edit";
  employee?: any;
  options: { employmentTypes: (Opt & { key?: string })[]; departments: Opt[]; teams: Opt[]; managers: Opt[]; roles: RoleOpt[] };
  currentRoleIds?: string[];
  compHistory?: any[];
  canSensitive: boolean;
  canAssignRoles: boolean;
  // DATA-29 R1: ปุ่ม “จัดการสถานะ” เห็นเฉพาะเจ้าของ · ไม่ใช่เจ้าของ → ข้อความไม่ชี้ไปปุ่มนั้น
  canManageStatus?: boolean;
}) {
  const router = useRouter();
  const e = employee ?? {};
  const ec = e.emergency_contact ?? {};

  const [f, setF] = useState({
    first_name: e.first_name ?? "",
    last_name: e.last_name ?? "",
    nickname: e.nickname ?? "",
    email: e.email ?? "",
    phone: e.phone ?? "",
    employee_code: e.employee_code ?? "",
    employment_type_id: e.employment_type_id ?? "",
    department_id: e.department_id ?? "",
    team_id: e.team_id ?? "",
    manager_id: e.manager_id ?? "",
    position_title: e.position_title ?? "",
    work_mode: e.work_mode ?? "",
    start_date: e.start_date ?? "",
    probation_end_date: e.probation_end_date ?? "",
    status: e.status ?? "active",
    first_name_en: e.first_name_en ?? "",
    last_name_en: e.last_name_en ?? "",
    nickname_en: e.nickname_en ?? "",
    national_id: e.national_id ?? "",
    passport_no: e.passport_no ?? "",
    birth_date: e.birth_date ?? "",
    line_id: e.line_id ?? "",
    address: e.address ?? "",
    bank_name: e.bank_name ?? "",
    bank_account: e.bank_account ?? "",
    bank_account_type: e.bank_account_type ?? "",
    bank_branch: e.bank_branch ?? "",
    social_security: e.social_security ?? "enrolled",
    withholding_tax: e.withholding_tax ? "yes" : "no", // flag: หัก / ไม่หัก
    stipend_daily_rate: String(e.stipend_daily_rate ?? 200), // เบี้ยฝึกงาน/วัน (เฉพาะเด็กฝึกงาน)
    emergency_name: ec.name ?? "",
    emergency_phone: ec.phone ?? "",
    emergency_relation: ec.relation ?? "",
    notes: e.notes ?? "",
  });
  const [roleIds, setRoleIds] = useState<string[]>(currentRoleIds);
  const [comp, setComp] = useState({ comp_type: "monthly_salary", amount: "", effective_date: "" });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hints = statusHints(canManageStatus);

  // is the currently-selected employment type an intern? → show stipend field
  const isIntern = (options.employmentTypes.find((t) => t.id === f.employment_type_id) as any)?.key === "intern";

  function set<K extends keyof typeof f>(k: K, v: string) {
    setF({ ...f, [k]: v });
  }
  function toggleRole(id: string) {
    setRoleIds((r) => (r.includes(id) ? r.filter((x) => x !== id) : [...r, id]));
  }

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (!f.first_name.trim()) {
      setError("กรุณากรอกชื่อ");
      return;
    }
    // DATA-29: ฟอร์มนี้ตั้ง "ออกจากงาน" ไม่ได้ · คนที่ออกแล้วไม่ส่ง status (คงค่าเดิม)
    const st = formStatusPayload(mode === "edit" ? e.status : undefined, f.status, canManageStatus);
    if (!st.ok) {
      setError(st.message);
      return;
    }
    setLoading(true);
    setError(null);
    const supabase = createClient();

    const payload: any = {
      first_name: f.first_name.trim(),
      last_name: f.last_name || null,
      nickname: f.nickname || null,
      email: f.email || null,
      phone: f.phone || null,
      employee_code: f.employee_code || null,
      employment_type_id: f.employment_type_id || null,
      department_id: f.department_id || null,
      team_id: f.team_id || null,
      manager_id: f.manager_id || null,
      position_title: f.position_title || null,
      work_mode: f.work_mode || null,
      stipend_daily_rate: f.stipend_daily_rate === "" ? 200 : Number(f.stipend_daily_rate),
      start_date: toCE(f.start_date) || null,
      probation_end_date: toCE(f.probation_end_date) || null,
      ...(st.status ? { status: st.status } : {}),
      first_name_en: f.first_name_en || null,
      last_name_en: f.last_name_en || null,
      nickname_en: f.nickname_en || null,
      passport_no: f.passport_no || null,
      line_id: f.line_id || null,
      address: f.address || null,
      // sensitive — only written when the editor may see/edit sensitive data
      ...(canSensitive
        ? {
            national_id: f.national_id || null,
            birth_date: toCE(f.birth_date) || null,
            bank_name: f.bank_name || null,
            bank_account: f.bank_account || null,
            bank_account_type: f.bank_account_type || null,
            bank_branch: f.bank_branch || null,
            social_security: f.social_security || "enrolled",
            // flag only: 1 = หัก ณ ที่จ่าย, 0 = ไม่หัก (ยอดจริงคำนวณตอนจ่ายตามวันทำงาน)
            withholding_tax: f.withholding_tax === "yes" ? 1 : 0,
          }
        : {}),
      emergency_contact: {
        name: f.emergency_name || undefined,
        phone: f.emergency_phone || undefined,
        relation: f.emergency_relation || undefined,
      },
      notes: f.notes || null,
    };

    let empId = e.id as string | undefined;
    if (mode === "create") {
      const { data, error } = await supabase.from("employees").insert(payload).select("id").single();
      if (error) return fail(error.message);
      empId = data.id;
    } else {
      const { error } = await supabase.from("employees").update(payload).eq("id", empId);
      if (error) return fail(error.message);
    }

    // sync roles
    if (canAssignRoles && empId) {
      const toAdd = roleIds.filter((r) => !currentRoleIds.includes(r));
      const toRemove = currentRoleIds.filter((r) => !roleIds.includes(r));
      if (toAdd.length) {
        const { error } = await supabase
          .from("employee_roles")
          .insert(toAdd.map((role_id) => ({ employee_id: empId, role_id })));
        if (error) return fail(error.message);
      }
      for (const role_id of toRemove) {
        await supabase.from("employee_roles").delete().eq("employee_id", empId).eq("role_id", role_id);
      }
    }

    // optional new compensation entry
    if (canSensitive && comp.amount && empId) {
      const { error } = await supabase.from("employee_compensation").insert({
        employee_id: empId,
        comp_type: comp.comp_type,
        amount: Number(comp.amount),
        effective_date: toCE(comp.effective_date) || todayBangkok(),
      });
      if (error) return fail(error.message);
    }

    router.push(`/people/${empId}`);
    router.refresh();

    function fail(msg: string) {
      setError(msg);
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <Section title="ข้อมูลทั่วไป" icon="IdCard">
        <div className="grid sm:grid-cols-2 gap-4">
          <Input label="ชื่อ *" value={f.first_name} onChange={(v) => set("first_name", v)} required />
          <Input label="นามสกุล" value={f.last_name} onChange={(v) => set("last_name", v)} />
          <Input label="ชื่อเล่น" value={f.nickname} onChange={(v) => set("nickname", v)} />
          <div>
            <label className="label">รหัสพนักงาน</label>
            {mode === "edit" && e.employee_code ? (
              <input className="input bg-sand/40 text-muted" value={f.employee_code} disabled />
            ) : mode === "edit" ? (
              <input
                className="input"
                value={f.employee_code}
                onChange={(ev) => set("employee_code", ev.target.value.toUpperCase())}
                placeholder="ยังไม่มีรหัส — กรอกเอง เช่น YD-013 / TR-007"
              />
            ) : (
              <div className="input bg-sand/40 text-muted flex items-center text-sm">
                ระบบออกให้อัตโนมัติ — พนักงาน = YD, เด็กฝึกงาน = TR
              </div>
            )}
          </div>
          <Input label="ชื่อ (EN)" value={f.first_name_en} onChange={(v) => set("first_name_en", v)} />
          <Input label="นามสกุล (EN)" value={f.last_name_en} onChange={(v) => set("last_name_en", v)} />
          <Input label="ชื่อเล่น (EN)" value={f.nickname_en} onChange={(v) => set("nickname_en", v)} />
          <Input
            label="เลขหนังสือเดินทาง"
            value={f.passport_no}
            onChange={(v) => set("passport_no", v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 9))}
            placeholder="เช่น AA1234567"
          />
          {canSensitive && (
            <>
              <Input
                label="เลขบัตรประชาชน"
                value={f.national_id}
                onChange={(v) => set("national_id", formatThaiID(v))}
                placeholder="X-XXXX-XXXXX-XX-X"
              />
              <Input label="วันเกิด" type="date" value={f.birth_date} onChange={(v) => set("birth_date", v)} />
            </>
          )}
        </div>
      </Section>

      <Section title="ข้อมูลการติดต่อ" icon="Phone">
        <div className="grid sm:grid-cols-2 gap-4">
          <Input label="อีเมล" type="email" value={f.email} onChange={(v) => set("email", v)} />
          <Input label="เบอร์โทร" value={f.phone} onChange={(v) => set("phone", v)} />
          <Input label="Line ID" value={f.line_id} onChange={(v) => set("line_id", v)} />
          <Input label="ที่อยู่" value={f.address} onChange={(v) => set("address", v)} />
        </div>
      </Section>

      <Section title="การจ้างงาน" icon="BriefcaseBusiness">
        <div className="grid sm:grid-cols-2 gap-4">
          <Select label="รูปแบบการจ้างงาน" value={f.employment_type_id} onChange={(v) => set("employment_type_id", v)} options={options.employmentTypes} placeholder="— เลือก —" />
          {mode === "edit" && isDeparted(e.status) ? (
            <div>
              <label className="label">สถานะ</label>
              <div className="input bg-paper text-muted" aria-readonly="true">{departedLabel(e.status)}</div>
              <p className="text-[11px] text-muted mt-1">{hints.departed}</p>
            </div>
          ) : (
            <div>
              <Select label="สถานะ" value={f.status} onChange={(v) => set("status", v)} options={formStatusOptions(mode === "edit" ? e.status : undefined).map((s) => ({ id: s.v, name: s.label }))} />
              <p className="text-[11px] text-muted mt-1">{hints.offboard}</p>
            </div>
          )}
          <Input label="ตำแหน่ง" value={f.position_title} onChange={(v) => set("position_title", v)} />
          <Select label="รูปแบบการทำงาน" value={f.work_mode} onChange={(v) => set("work_mode", v)} options={WORK_MODES.map((s) => ({ id: s.v, name: s.label }))} placeholder="— เลือก —" />
          <Select label="ทีม" value={f.team_id} onChange={(v) => set("team_id", v)} options={options.teams} placeholder="— เลือก —" />
          <Select label="หัวหน้างาน" value={f.manager_id} onChange={(v) => set("manager_id", v)} options={options.managers} placeholder="— ไม่มี —" />
          <Input label="วันเริ่มงาน" type="date" value={f.start_date} onChange={(v) => set("start_date", v)} />
          <Input label="สิ้นสุดทดลองงาน" type="date" value={f.probation_end_date} onChange={(v) => set("probation_end_date", v)} />
        </div>

        {isIntern && (
          <div className="mt-4 rounded-xl2 bg-brand-soft/50 border border-brand/30 p-4">
            <div className="flex items-center gap-2 mb-2">
              <Icon name="GraduationCap" className="size-4 text-gold" />
              <span className="font-semibold text-sm">เด็กฝึกงาน — เบี้ยฝึก</span>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <Input
                label="เบี้ยฝึกงาน / วัน (บาท)"
                type="number"
                value={String(f.stipend_daily_rate)}
                onChange={(v) => set("stipend_daily_rate", v)}
              />
            </div>
            <p className="text-xs text-muted mt-2 leading-relaxed">
              ระบบจะ<b>เริ่มจ่ายเบี้ยนี้หลังพี่เลี้ยงประเมิน “ผ่าน”</b> โดยนับเฉพาะวันที่น้องเขียนบันทึกประจำวัน
              (เดือนแรกยังไม่ได้เบี้ย) — สำหรับเด็กฝึกงาน <b>ไม่ต้องกรอกช่อง “ค่าตอบแทน” ด้านล่าง</b>
            </p>
          </div>
        )}
      </Section>

      {canAssignRoles && (
        <Section title="สิทธิ์การเข้าถึง (Roles)" icon="ShieldCheck">
          <div className="grid sm:grid-cols-3 gap-2">
            {options.roles.map((r) => (
              <label
                key={r.id}
                className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm cursor-pointer transition ${
                  roleIds.includes(r.id) ? "border-brand bg-brand-soft" : "border-sand bg-surface hover:bg-sand/40"
                }`}
              >
                <input type="checkbox" checked={roleIds.includes(r.id)} onChange={() => toggleRole(r.id)} />
                {r.name}
              </label>
            ))}
          </div>
          <p className="text-xs text-muted mt-3">เลือกได้หลาย role — สิทธิ์จะรวมกัน (owner เห็นทุกอย่างอยู่แล้ว)</p>
        </Section>
      )}

      {canSensitive && (
        <Section title="ค่าตอบแทน (sensitive)" icon="Wallet">
          {isIntern && (
            <p className="text-xs text-gold bg-brand-soft/60 rounded-lg px-3 py-2 mb-3">
              💡 สำหรับเด็กฝึกงาน ใช้ช่อง “เบี้ยฝึกงาน/วัน” ด้านบนแทน — ไม่ต้องกรอกค่าตอบแทนตรงนี้
              (ถ้ากรอก ยอดจะซ้ำกับเบี้ยฝึกใน Payroll)
            </p>
          )}
          {compHistory.length > 0 && (
            <div className="space-y-2 mb-4">
              {compHistory.map((c, i) => (
                <div key={i} className="flex items-center justify-between rounded-xl bg-sand/40 px-3 py-2 text-sm">
                  <span className="font-semibold">{formatTHB(Number(c.amount))}</span>
                  <span className="text-muted text-xs">{c.comp_type} · ตั้งแต่ {formatThaiDate(c.effective_date)}</span>
                </div>
              ))}
            </div>
          )}
          <p className="text-xs text-muted mb-3">กรอกเพื่อ{compHistory.length ? "อัปเดต" : "เพิ่ม"}ค่าตอบแทนใหม่ (ระบบเก็บเป็นประวัติ)</p>
          <div className="grid sm:grid-cols-3 gap-4">
            <Select
              label="ประเภท"
              value={comp.comp_type}
              onChange={(v) => setComp({ ...comp, comp_type: v })}
              options={[
                { id: "monthly_salary", name: "เงินเดือน" },
                { id: "hourly", name: "รายชั่วโมง" },
                { id: "per_day", name: "รายวัน" },
                { id: "per_show", name: "ต่อโชว์" },
                { id: "project", name: "ต่อโปรเจกต์" },
              ]}
            />
            <Input label="จำนวนเงิน (บาท)" type="number" value={comp.amount} onChange={(v) => setComp({ ...comp, amount: v })} />
            <Input label="มีผลตั้งแต่" type="date" value={comp.effective_date} onChange={(v) => setComp({ ...comp, effective_date: v })} />
          </div>
          <div className="grid sm:grid-cols-2 gap-4 mt-4">
            <Select
              label="สิทธิ์ประกันสังคม"
              value={f.social_security}
              onChange={(v) => set("social_security", v)}
              options={[
                { id: "enrolled", name: "ขึ้นสิทธิ์ประกันสังคม" },
                { id: "not_enrolled", name: "ไม่ขึ้นประกันสังคม" },
              ]}
            />
            <Select
              label="หัก ณ ที่จ่าย"
              value={f.withholding_tax}
              onChange={(v) => set("withholding_tax", v)}
              options={[
                { id: "no", name: "ไม่หัก" },
                { id: "yes", name: "หัก ณ ที่จ่าย (3%)" },
              ]}
            />
          </div>
          <p className="text-xs text-muted mt-2">
            ประกันสังคมคำนวณอัตโนมัติ 5% ของเงินเดือน (สูงสุด 750 บาท/เดือน) · หัก ณ ที่จ่าย เป็นแค่สถานะ (ยอดจริงคำนวณตอนจ่ายตามวันทำงาน)
          </p>
        </Section>
      )}

      {canSensitive && (
        <Section title="ข้อมูลธนาคาร (sensitive)" icon="Landmark">
          <div className="grid sm:grid-cols-2 gap-4">
            <Select
              label="ธนาคาร"
              value={f.bank_name}
              onChange={(v) => set("bank_name", v)}
              options={THAI_BANKS.map((b) => ({ id: b, name: b }))}
              placeholder="— เลือกธนาคาร —"
            />
            <Input
              label="เลขที่บัญชี"
              value={f.bank_account}
              onChange={(v) => set("bank_account", formatThaiAccount(v))}
              placeholder="XXX-X-XXXXX-X"
            />
            <Select
              label="ประเภทบัญชี"
              value={f.bank_account_type}
              onChange={(v) => set("bank_account_type", v)}
              options={[
                { id: "ออมทรัพย์", name: "ออมทรัพย์" },
                { id: "กระแสรายวัน", name: "กระแสรายวัน" },
              ]}
              placeholder="— เลือก —"
            />
            <Input label="สาขา" value={f.bank_branch} onChange={(v) => set("bank_branch", v)} />
          </div>
        </Section>
      )}

      <Section title="ผู้ติดต่อฉุกเฉิน" icon="Phone">
        <div className="grid sm:grid-cols-3 gap-4">
          <Input label="ชื่อ" value={f.emergency_name} onChange={(v) => set("emergency_name", v)} />
          <Input label="เบอร์โทร" value={f.emergency_phone} onChange={(v) => set("emergency_phone", v)} />
          <Input label="ความสัมพันธ์" value={f.emergency_relation} onChange={(v) => set("emergency_relation", v)} />
        </div>
      </Section>

      {canSensitive && (
        <Section title="บันทึก HR (เฉพาะผู้มีสิทธิ์)" icon="StickyNote">
          <textarea className="input" rows={3} value={f.notes} onChange={(ev) => set("notes", ev.target.value)} />
        </Section>
      )}

      {error && <p className="text-sm text-rose bg-rose-soft rounded-lg px-3 py-2">{error}</p>}

      <div className="flex gap-3 sticky bottom-0 bg-paper/80 backdrop-blur py-3">
        <button type="submit" disabled={loading} className="btn-brand">
          <Icon name="Check" className="size-4" /> {loading ? "กำลังบันทึก…" : mode === "create" ? "เพิ่มพนักงาน" : "บันทึกการแก้ไข"}
        </button>
        <button type="button" onClick={() => router.back()} className="btn-ghost">
          ยกเลิก
        </button>
      </div>
    </form>
  );
}

function Input({
  label,
  value,
  onChange,
  type = "text",
  required,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  required?: boolean;
  placeholder?: string;
}) {
  return (
    <div>
      <label className="label">{label}</label>
      <input
        className="input"
        type={type}
        value={value}
        required={required}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function Select({
  label,
  value,
  onChange,
  options,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Opt[];
  placeholder?: string;
}) {
  return (
    <div>
      <label className="label">{label}</label>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        {placeholder && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </div>
  );
}
