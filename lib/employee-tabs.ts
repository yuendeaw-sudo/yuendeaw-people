// PPL-101: ปุ่มลูกศรของแถบแท็บหน้าพนักงาน แยกเป็นฟังก์ชันบริสุทธิ์ เพื่อเทสต์พฤติกรรมจริงได้
// ArrowRight/ArrowLeft วนรอบ · Home = แท็บแรก · End = แท็บสุดท้าย · ปุ่มอื่นคืน -1 (ไม่ทำอะไร)
export function nextTabIndex(key: string, i: number, n: number): number {
  if (n <= 0) return -1;
  switch (key) {
    case "ArrowRight":
      return (i + 1) % n;
    case "ArrowLeft":
      return (i - 1 + n) % n;
    case "Home":
      return 0;
    case "End":
      return n - 1;
    default:
      return -1;
  }
}

export const employeeTabId = (key: string) => `employee-tab-${key}`;

type TabKeyEvent = { key: string; preventDefault: () => void };

// กดปุ่มที่รองรับ: กันเบราว์เซอร์เลื่อนหน้า (preventDefault) → เปลี่ยนแท็บ → ย้ายโฟกัสไปแท็บใหม่
// ปุ่มอื่น: ไม่แตะ event ไม่เปลี่ยนแท็บ คืน null
export function handleTabKey(
  ev: TabKeyEvent,
  keys: readonly string[],
  current: string,
  select: (key: string) => void,
  focus: (id: string) => void,
): string | null {
  const next = nextTabIndex(ev.key, keys.indexOf(current), keys.length);
  if (next < 0) return null;
  ev.preventDefault();
  select(keys[next]);
  focus(employeeTabId(keys[next]));
  return keys[next];
}
