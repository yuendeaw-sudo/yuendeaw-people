"use client";

import { useEffect, useRef } from "react";

// C1: ปุ่มทางลัดบนมือถือเปิดป๊อปอัปเดิมของแต่ละฟอร์มผ่านเหตุการณ์กลางตัวนี้
// ฟอร์มยังเป็นเจ้าของ state ของตัวเอง ปุ่มทางลัดแค่ "ขอให้เปิด"
export type QuickForm = "leave" | "wfh" | "ot";
export const OPEN_FORM_EVENT = "ydp:open-form";

export function requestOpenForm(form: QuickForm) {
  window.dispatchEvent(new CustomEvent<QuickForm>(OPEN_FORM_EVENT, { detail: form }));
}

/** ฟอร์มเรียกใช้เพื่อเปิดตัวเองเมื่อปุ่มทางลัดของ `form` ถูกกด */
export function useOpenFormRequest(form: QuickForm, open: () => void) {
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  }, [open]);
  useEffect(() => {
    function onRequest(e: Event) {
      if ((e as CustomEvent<QuickForm>).detail === form) openRef.current();
    }
    window.addEventListener(OPEN_FORM_EVENT, onRequest);
    return () => window.removeEventListener(OPEN_FORM_EVENT, onRequest);
  }, [form]);
}
