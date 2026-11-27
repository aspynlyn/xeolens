"use client";
// 결과 메시지를 보여주는 폼. 서버 동작이 실패하면 그 이유를 그대로 띄운다.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import type { ActionResult } from "./actions";

export function ActionForm({
  action,
  children,
  className,
}: {
  action: (prev: ActionResult, form: FormData) => Promise<ActionResult>;
  children: React.ReactNode;
  className?: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <form action={formAction} className={className}>
      <fieldset disabled={pending}>{children}</fieldset>
      {state && <p className={state.ok ? "note ok" : "note err"} role="status">{state.message}</p>}
    </form>
  );
}

// 사이드바 메뉴. 지금 보는 화면을 표시한다(하위 경로 포함, 개요는 정확히 / 일 때만).
type NavScreen = { href: string; label: string; also?: readonly string[] };

export function NavLinks({ groups }: { groups: readonly { label: string; screens: readonly NavScreen[] }[] }) {
  const path = usePathname();
  return (
    <nav aria-label="화면">
      {groups.map((g) => (
        <div className="nav-group" key={g.label}>
          <div className="nav-label">{g.label}</div>
          {g.screens.map((s) => {
            const under = (h: string) => path === h || path.startsWith(`${h}/`);
            const active = s.href === "/" ? path === "/" : under(s.href) || !!s.also?.some(under);
            return (
              <Link key={s.href} href={s.href} aria-current={active ? "page" : undefined}>
                {s.label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

const THEME_KEY = "xeolens-theme";
const THEMES = [
  { value: "auto", label: "자동" },
  { value: "light", label: "라이트" },
  { value: "dark", label: "다크" },
] as const;
type Theme = (typeof THEMES)[number]["value"];

// 페이지가 그려지기 전에 저장된 테마를 붙인다(깜빡임 방지). layout 의 <head> 에 넣는다.
export const THEME_INIT = `try{var t=localStorage.getItem("${THEME_KEY}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

/** 자동(기기 설정)·라이트·다크. 고른 값은 이 브라우저에만 남는다. */
export function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme>("auto");
  useEffect(() => {
    const t = document.documentElement.dataset.theme;
    if (t === "light" || t === "dark") setTheme(t);
  }, []);
  const choose = (t: Theme) => {
    setTheme(t);
    if (t === "auto") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = t;
    try {
      if (t === "auto") localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, t);
    } catch {
      // 저장이 막힌 브라우저면 이번 화면에만 적용된다
    }
  };
  return (
    <div className="theme" role="radiogroup" aria-label="화면 테마">
      {THEMES.map((t) => (
        <button key={t.value} type="button" role="radio" aria-checked={theme === t.value} onClick={() => choose(t.value)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** 사이드바 본문. 좁은 화면에서는 햄버거 버튼으로 여닫고, 화면을 옮기거나 Esc 를 누르면 닫힌다. */
export function SideMenu({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <>
      <button
        type="button"
        className="menu-btn"
        aria-expanded={open}
        aria-controls="side-body"
        aria-label={open ? "메뉴 닫기" : "메뉴 열기"}
        onClick={() => setOpen((o) => !o)}
      >
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
          {open ? <path d="M4 4l10 10M14 4L4 14" /> : <path d="M3 5h12M3 9h12M3 13h12" />}
        </svg>
      </button>
      <div id="side-body" className="side-body" data-open={open}>
        {children}
      </div>
    </>
  );
}
