import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const dir = resolve('.tmp/content-test');
await mkdir(dir, { recursive: true });
const source = await readFile('lib/content.ts', 'utf8');
await writeFile(resolve(dir, 'content.mjs'), ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText);
const c = await import(pathToFileURL(resolve(dir, 'content.mjs')));

const staff = (o = {}) => ({ kind: 'staff', userId: 'u1', name: 'Gap', canCreate: false, canEdit: false, canApprove: false, canDelete: false, ...o });
const owner = staff({ canCreate: true, canEdit: true, canApprove: true, canDelete: true });
const viewer = staff();
const writer = staff({ canCreate: true, canEdit: true });
const agent = { kind: 'agent', name: 'THUNDER' };

// --- เส้นทางปกติ: ร่าง > รอตรวจ > อนุมัติ > ตั้งเวลา > โพสต์แล้ว
let s = 'draft';
for (const [action, actor, want] of [
  ['submit', agent, 'in_review'], ['approve', owner, 'approved'],
  ['mark_scheduled', agent, 'scheduled'], ['mark_published', agent, 'published'],
]) {
  const r = c.resolveAction(s, action, actor);
  assert.deepEqual(r, { ok: true, to: want }, `${action} from ${s}`);
  s = r.to;
}

// --- AI agent อนุมัติ / ขอแก้ ไม่ได้ ไม่ว่าสถานะใด
for (const status of c.CONTENT_STATUSES) {
  assert.equal(c.resolveAction(status, 'approve', agent).code, 403);
  assert.equal(c.resolveAction(status, 'request_changes', agent, 'x').code, 403);
}
// --- พนักงานที่ไม่มีสิทธิ์ approve ก็อนุมัติไม่ได้
assert.equal(c.resolveAction('in_review', 'approve', writer).code, 403);
assert.equal(c.resolveAction('in_review', 'approve', viewer).code, 403);
assert.equal(c.resolveAction('draft', 'submit', viewer).code, 403);
assert.equal(c.resolveAction('approved', 'mark_scheduled', viewer).code, 403);

// --- ข้ามขั้นไม่ได้: ต้องผ่านอนุมัติก่อนตั้งเวลา/โพสต์เสมอ
for (const status of ['draft', 'in_review', 'changes_requested']) {
  assert.equal(c.resolveAction(status, 'mark_scheduled', agent).code, 409, status);
  assert.equal(c.resolveAction(status, 'mark_published', agent).code, 409, status);
  assert.equal(c.resolveAction(status, 'mark_scheduled', owner).code, 409, status);
}
assert.equal(c.resolveAction('draft', 'approve', owner).code, 409);
assert.equal(c.resolveAction('approved', 'approve', owner).code, 409); // กดซ้ำ
assert.equal(c.resolveAction('published', 'request_changes', owner, 'x').code, 409);
assert.equal(c.resolveAction('in_review', 'submit', agent).code, 409);

// --- ขอแก้ต้องมีเหตุผล และดึงกลับได้จนกว่าจะโพสต์จริง
assert.equal(c.resolveAction('in_review', 'request_changes', owner, '  ').code, 400);
for (const status of ['in_review', 'approved', 'scheduled']) {
  assert.deepEqual(c.resolveAction(status, 'request_changes', owner, 'แก้ภาพปก'), { ok: true, to: 'changes_requested' });
}
assert.deepEqual(c.resolveAction('changes_requested', 'submit', writer), { ok: true, to: 'in_review' });
assert.equal(c.resolveAction('draft', 'nope', owner).code, 400);
assert.equal(c.resolveAction('draft', 'constructor', owner).code, 400);

// --- เนื้อหาถูกล็อกหลังอนุมัติ
assert.deepEqual(c.EDITABLE_STATUSES, ['draft', 'in_review', 'changes_requested']);
// ทุกปลายทางเป็นสถานะที่รู้จัก
for (const t of Object.values(c.TRANSITIONS)) {
  assert.ok(c.CONTENT_STATUSES.includes(t.to));
  for (const f of t.from) assert.ok(c.CONTENT_STATUSES.includes(f));
}
for (const st of c.CONTENT_STATUSES) assert.ok(c.STATUS_META[st].label);

// --- ตรวจข้อมูลชิ้นงาน
const good = { title: ' ทัวร์ห้อง ', caption: 'สวัสดี', platforms: ['facebook', 'instagram', 'facebook'], format: 'video', post_date: '2026-12-20', post_time: '18:00', media: ['https://x.example/a.mp4', { url: 'https://x.example/b.jpg' }] };
const v = c.validateContentInput(good);
assert.ok(v.ok);
assert.equal(v.value.title, 'ทัวร์ห้อง');
assert.deepEqual(v.value.platforms, ['facebook', 'instagram']);
assert.deepEqual(v.value.media, [{ url: 'https://x.example/a.mp4', kind: 'video' }, { url: 'https://x.example/b.jpg', kind: 'image' }]);
assert.equal(v.value.pillar, null);
assert.equal(v.value.status, undefined); // ผู้เรียกกำหนดสถานะเองไม่ได้
const bad = (patch) => assert.equal(c.validateContentInput({ ...good, ...patch }).ok, false, JSON.stringify(patch));
bad({ title: '' }); bad({ title: 'x'.repeat(201) }); bad({ caption: 'x'.repeat(5001) });
bad({ platforms: [] }); bad({ platforms: ['tiktok'] }); bad({ format: 'gif' });
bad({ post_date: '2026-02-30' }); bad({ post_date: '20-12-2026' }); bad({ post_time: '24:00' }); bad({ post_time: '9:00' });
bad({ media: ['http://x.example/a.jpg'] }); bad({ media: ['javascript:alert(1)'] });
bad({ media: Array(11).fill('https://x.example/a.jpg') });
assert.equal(c.validateContentInput(null).ok, false);

// --- เวลาไทยและปฏิทิน
assert.equal(c.publishAtIso('2026-12-20', '10:00'), '2026-12-20T10:00:00+07:00');
assert.equal(new Date(c.publishAtIso('2026-12-20', '10:00')).toISOString(), '2026-12-20T03:00:00.000Z');
assert.equal(c.addDays('2026-12-31', 1), '2027-01-01');
assert.equal(c.addDays('2028-02-28', 1), '2028-02-29');
const dec = c.monthInfo('2026-12');
assert.deepEqual([dec.days, dec.lead, dec.first, dec.last, dec.prev, dec.next], [31, 1, '2026-12-01', '2026-12-31', '2026-11', '2027-01']); // 1 ธ.ค. 2026 = วันอังคาร
assert.equal(c.monthInfo('2027-01').prev, '2026-12');
assert.equal(c.monthInfo('2027-02').days, 28);
assert.ok(c.isValidMonth('2026-12')); assert.ok(!c.isValidMonth('2026-13')); assert.ok(!c.isValidMonth(undefined));

// --- รอบ 10/13/18
assert.deepEqual([...c.CONTENT_SLOTS], ['10:00', '13:00', '18:00']);
const posts = [
  { post_date: '2026-12-20', post_time: '10:00', status: 'approved' },
  { post_date: '2026-12-20', post_time: '13:00', status: 'in_review' },
  { post_date: '2026-12-20', post_time: '15:30', status: 'published' },
  { post_date: '2026-12-21', post_time: '18:00', status: 'scheduled' },
];
assert.deepEqual(c.emptySlots(posts, '2026-12-20'), ['18:00']);
assert.deepEqual(c.emptySlots(posts, '2026-12-22'), ['10:00', '13:00', '18:00']);
const un = c.unreadySlots(posts, '2026-12-20', 2);
assert.equal(un.length, 4); // 6 รอบ - (20 ธ.ค. 10:00 อนุมัติ) - (21 ธ.ค. 18:00 ตั้งเวลา)
assert.ok(un.some((x) => x.date === '2026-12-20' && x.time === '13:00')); // รอตรวจ = ยังไม่พร้อม
assert.equal(c.unreadySlots([], '2026-12-20', 7).length, 21);

// --- ดูไฟล์ตรงในหน้าได้เฉพาะลิงก์ไฟล์โดยตรง
assert.ok(c.isDirectMedia({ url: 'https://x.example/a.JPG?v=1', kind: 'image' }));
assert.ok(!c.isDirectMedia({ url: 'https://drive.google.com/drive/folders/abc', kind: 'image' }));
assert.ok(c.isDirectMedia({ url: 'https://x.example/a.mp4', kind: 'video' }));

// --- โครงสร้างฝั่งเซิร์ฟเวอร์: เขียนผ่าน API เท่านั้น + กันกดซ้อน
const sql = await readFile('supabase/migrations/0030_content_calendar.sql', 'utf8');
assert.ok(!/create policy[^;]*for (insert|update|delete|all)/i.test(sql), 'ต้องไม่มี policy เขียนจาก client');
assert.equal((sql.match(/enable row level security/g) ?? []).length, 2);
assert.ok(!/drop table|truncate|alter table public\.(?!content_)/i.test(sql), 'migration ต้องไม่แตะตารางเดิม');
const actionRoute = await readFile('app/api/content/posts/[id]/action/route.ts', 'utf8');
assert.ok(actionRoute.includes('.eq("status", cur.status)'), 'การเปลี่ยนสถานะต้องมีเงื่อนไขสถานะเดิม');
assert.ok(actionRoute.includes('resolveAction('));
const server = await readFile('lib/content-server.ts', 'utf8');
assert.ok(server.includes('timingSafeEqual'));
for (const f of ['app/api/content/posts/route.ts', 'app/api/content/posts/[id]/route.ts', 'app/api/content/posts/[id]/action/route.ts', 'app/api/content/queue/route.ts']) {
  const src = await readFile(f, 'utf8');
  const handlers = (src.match(/export async function (GET|POST|PATCH|DELETE)/g) ?? []).length;
  assert.equal((src.match(/await resolveContentActor\(req\)/g) ?? []).length, handlers, `${f}: ทุก handler ต้องตรวจผู้เรียก`);
}
console.log('PASS content calendar: status flow, human-only approval, no skipping approval, locked after approval, input validation, Bangkok time, 10/13/18 slots, API-only writes');
