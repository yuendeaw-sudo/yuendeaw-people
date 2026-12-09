"use client";
import { useEffect, useState, type ReactNode } from "react";
import "./globals.css";
// Test-only signal: SSR markup can be visible before event handlers are hydrated.
export default function Layout({children}:{children:ReactNode}){
  const [hydrated,setHydrated]=useState(false);
  useEffect(()=>{setHydrated(true);},[]);
  return <html lang="th"><body data-work-hydrated={hydrated?"true":"false"}>{children}</body></html>;
}
