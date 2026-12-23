"use client";
// 결과 메시지를 보여주는 폼. 서버 동작이 실패하면 그 이유를 그대로 띄운다.
import { usePathname } from "next/navigation";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import type { ActionResult } from "./actions";
import { SiteLink } from "./site-link";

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
  const form = useRef<HTMLFormElement>(null);
  // <form action> 에 맡기면 React 가 실패했을 때도 입력을 지운다. 직접 부르고 성공했을 때만 비운다.
  const submit = (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget, e.nativeEvent.submitter);
    startTransition(() => formAction(data));
  };
  useEffect(() => {
    if (state?.ok) form.current?.reset();
  }, [state]);
  return (
    <form ref={form} action={formAction} onSubmit={submit} className={className}>
      <fieldset disabled={pending}>{children}</fieldset>
      {state && <p className={state.ok ? "note ok" : "note err"} role="status">{state.message}</p>}
    </form>
  );
}

// 사이드바 메뉴. 지금 보는 화면을 표시한다(하위 경로 포함, 개요는 정확히 / 일 때만). 링크는 지금 사이트를 달고 간다.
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
              <SiteLink key={s.href} href={s.href} aria-current={active ? "page" : undefined}>
                {s.label}
              </SiteLink>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

/** 머리줄 오른쪽 경로: 묶음 › 화면. 개요(/)는 묶음 없이 화면 이름만 */
export function Crumbs({ groups }: { groups: readonly { label: string; screens: readonly NavScreen[] }[] }) {
  const path = usePathname();
  const under = (h: string) => path === h || path.startsWith(`${h}/`);
  for (const g of groups) {
    for (const s of g.screens) {
      const extra = s.also?.find(under);
      if (s.href === "/" ? path !== "/" : !under(s.href) && !extra) continue;
      return (
        <nav className="crumbs" aria-label="현재 위치">
          {g.label} <span aria-hidden>›</span> {extra ? <SiteLink href={s.href}>{s.label}</SiteLink> : <span aria-current="page">{s.label}</span>}
        </nav>
      );
    }
  }
  return null;
}

const THEME_KEY = "xeolens-theme";
const THEMES = [
  { value: "auto", label: "자동" },
  { value: "light", label: "라이트" },
  { value: "dark", label: "다크" },
] as const;
type Theme = (typeof THEMES)[number]["value"];

const SIDE_KEY = "xeolens-side";

// 페이지가 그려지기 전에 저장된 테마와 사이드바 접힘을 붙인다(깜빡임 방지). layout 의 <head> 에 넣는다.
export const THEME_INIT = `try{var d=document.documentElement,t=localStorage.getItem("${THEME_KEY}");if(t==="light"||t==="dark")d.dataset.theme=t;if(localStorage.getItem("${SIDE_KEY}")==="closed")d.dataset.side="closed"}catch(e){}`;

/** 넓은 화면에서 사이드바를 접고 편다. 고른 상태는 이 브라우저에만 남는다 */
export function SideToggle() {
  const [closed, setClosed] = useState(false);
  useEffect(() => setClosed(document.documentElement.dataset.side === "closed"), []);
  const toggle = () => {
    const next = !closed;
    setClosed(next);
    if (next) document.documentElement.dataset.side = "closed";
    else delete document.documentElement.dataset.side;
    try {
      if (next) localStorage.setItem(SIDE_KEY, "closed");
      else localStorage.removeItem(SIDE_KEY);
    } catch {
      // 저장이 막힌 브라우저면 이번 화면에만 적용된다
    }
  };
  return (
    <button type="button" className="side-toggle" aria-expanded={!closed} aria-controls="side-body" aria-label={closed ? "메뉴 펴기" : "메뉴 접기"} onClick={toggle}>
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <rect x="2.5" y="3" width="13" height="12" rx="2" />
        <path d="M7 3v12" />
      </svg>
    </button>
  );
}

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

/** 표 칸마다 머리줄 이름을 data-label 로 붙인다. 좁은 화면에서 표를 줄 카드로 바꿀 때 CSS 가 이 이름을 칸 앞에 쓴다.
 *  머리줄 칸에 다른 요소(답변 수 등)가 붙어 있으면 맨 앞 글자만 이름으로 쓴다. 화면이 바뀌면 다시 붙인다. */
export function TableLabels() {
  useEffect(() => {
    const main = document.querySelector("main");
    if (!main) return;
    const label = () => {
      for (const table of main.querySelectorAll("table")) {
        const heads = [...(table.tHead?.rows[0]?.cells ?? [])].flatMap((th) => {
          const text = (th.dataset.label ?? th.firstChild?.textContent ?? "").trim();
          return Array<string>(th.colSpan).fill(text);
        });
        for (const body of table.tBodies) {
          for (const row of body.rows) {
            let col = 0;
            for (const cell of row.cells) {
              if (cell.colSpan === 1) cell.dataset.label = heads[col] ?? "";
              col += cell.colSpan;
            }
          }
        }
      }
    };
    label();
    let frame = 0;
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(label);
    });
    observer.observe(main, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);
  return null;
}
