"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useDialogBehavior } from "@/components/Modal";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Icon } from "@/components/Icon";
import { Avatar } from "@/components/ui";
import { Logo } from "@/components/Logo";
import { NotificationBell } from "@/components/NotificationBell";
import { StatusToastHost } from "@/components/StatusToast";
import { cn } from "@/lib/utils";

type NavGroup = { section: string; items: { key: string; label: string; href: string; icon: string }[] };
/** Header identity. Work host: own title, home "/", and "/" counts as the /work page for the menu. */
export type ShellBrand = { title: string; subtitle: string; homeHref: string; rootPath?: string };
const PEOPLE_BRAND: ShellBrand = { title: "People OS", subtitle: "ยืนเดี่ยว · YuenDeaw", homeHref: "/dashboard" };

export function AppShell({
  nav,
  user,
  brand = PEOPLE_BRAND,
  children,
}: {
  nav: NavGroup[];
  user: { name: string; email: string; roleLabel: string };
  brand?: ShellBrand;
  children: React.ReactNode;
}) {
  const rawPath = usePathname();
  const pathname = rawPath === "/" && brand.rootPath ? brand.rootPath : rawPath;
  const router = useRouter();
  const [open, setOpen] = useState(false);

  async function signOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  const SidebarInner = (
    <div className="flex h-full flex-col">
      <Link href={brand.homeHref} className="flex items-center gap-2.5 px-5 h-16 shrink-0">
        <Logo size={38} />
        <div className="leading-tight">
          <div className="font-extrabold tracking-tight">{brand.title}</div>
          <div className="text-[11px] text-muted">{brand.subtitle}</div>
        </div>
      </Link>

      <SidebarNav nav={nav} pathname={pathname} onNavigate={() => setOpen(false)} />

      <div className="border-t border-sand/70 p-3">
        <div className="flex items-center gap-3 rounded-xl px-2 py-2">
          <Avatar name={user.name} size={36} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">{user.name}</div>
            <div className="truncate text-[11px] text-muted">{user.roleLabel}</div>
          </div>
          <button onClick={signOut} title="ออกจากระบบ" aria-label="ออกจากระบบ" className="text-muted hover:text-rose p-1.5">
            <Icon name="LogOut" className="size-[18px]" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:flex">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col bg-surface border-r border-sand/70 sticky top-0 h-screen">
        {SidebarInner}
      </aside>

      {/* Mobile drawer */}
      {open && <MobileDrawer onClose={() => setOpen(false)}>{SidebarInner}</MobileDrawer>}

      <div className="flex-1 min-w-0">
        {/* Mobile topbar */}
        <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between h-14 px-4 bg-surface/90 backdrop-blur border-b border-sand/70">
          <button onClick={() => setOpen(true)} aria-label="เปิดเมนู" aria-expanded={open} className="p-2 -ml-2">
            <Icon name="Menu" className="size-5" />
          </button>
          <span className="font-extrabold">{brand.title}</span>
          <div className="flex items-center gap-1">
            <NotificationBell />
            <Avatar name={user.name} size={30} />
          </div>
        </header>

        {/* Desktop topbar */}
        <header className="hidden lg:flex sticky top-0 z-30 items-center justify-end h-14 px-8 bg-paper/80 backdrop-blur">
          <NotificationBell />
        </header>

        <main className="p-4 sm:p-6 lg:px-8 lg:pb-8 lg:pt-2 max-w-6xl mx-auto w-full">{children}</main>
      </div>
      <StatusToastHost />
    </div>
  );
}

// เมนูมือถือ: Esc ปิด, focus อยู่ในเมนูขณะเปิด และกลับไปปุ่มเมนูเมื่อปิด
function MobileDrawer({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useDialogBehavior(ref, onClose);
  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-label="เมนู" tabIndex={-1} className="fixed inset-0 z-40 lg:hidden outline-none">
      <div className="absolute inset-0 bg-ink/30" aria-hidden="true" onClick={onClose} />
      <aside className="absolute left-0 top-0 h-full w-72 bg-surface shadow-pop">{children}</aside>
    </div>
  );
}

/**
 * D4: the menu scrolls inside the sidebar, but at 900px nothing showed that more items
 * sit below ("ผู้บริหาร" was cut off). A soft shade marks the bottom edge while more
 * menu is below, and the active item is scrolled into view on every page.
 * Review fix: the active item is centred (not "nearest") and the nav keeps a 48px
 * scroll padding, so an active item at the bottom never stops under the 40px shade.
 */
function SidebarNav({ nav, pathname, onNavigate }: { nav: NavGroup[]; pathname: string; onNavigate: () => void }) {
  const ref = useRef<HTMLElement>(null);
  // Only the most specific match is active (e.g. /work/settings lights "ตั้งค่างาน", not also /work).
  const activeHref = nav.flatMap(g => g.items.map(i => i.href))
    .filter(h => pathname === h || pathname.startsWith(h + "/"))
    .sort((a, b) => b.length - a.length)[0];
  const [more, setMore] = useState(false);
  const measure = useCallback(() => {
    const el = ref.current;
    if (el) setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 4);
  }, []);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ block: "center" });
    measure();
  }, [pathname, measure]);
  useEffect(() => {
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  return (
    <div className="relative flex-1 min-h-0">
      <nav ref={ref} onScroll={measure} className="h-full overflow-y-auto scroll-pb-12 px-3 pb-4 space-y-5" data-sidebar-nav>
        {nav.map((group) => (
          <div key={group.section}>
            <div className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
              {group.section}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = item.href === activeHref;
                return (
                  <Link
                    key={item.key}
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition",
                      active
                        ? "bg-brand text-ink shadow-card"
                        : "text-ink/80 hover:bg-sand/70"
                    )}
                  >
                    <Icon name={item.icon} className="size-[18px] shrink-0" />
                    {item.label}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
      {more && (
        <div
          aria-hidden="true"
          data-nav-more-shade
          className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-surface to-transparent"
        />
      )}
    </div>
  );
}
