import type { Metadata } from "next";
import { Suspense } from "react";
import { SCREEN_GROUPS } from "./nav";
import { currentSite } from "./site-context";
import { SiteLink, SiteProvider } from "./site-link";
import { SiteSwitch } from "./site-switch";
import { Crumbs, NavLinks, SideMenu, SideToggle, TableLabels, THEME_INIT, ThemeSwitch } from "./ui";
import "./globals.css";

// 사이드바의 사이트 선택이 DB 를 읽으므로 빌드 때 미리 그리지 않는다(404 화면 포함). 화면은 원래 모두 요청 때 그린다.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "xeolens",
  description: "AI 답변 엔진의 브랜드 언급과 인용 출처 추적",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // 사이트 고르는 상자는 늘 맨 위에 둔다. 꺼진 사이트는 그 사이트를 보고 있을 때만 목록에 남긴다.
  const { site, sites } = await currentSite();
  const choices = sites.filter((s) => s.active || s.id === site.id);
  return (
    <html lang="ko" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT }} />
      </head>
      <body>
        <SiteProvider initial={site.id}>
          <div className="shell">
            <aside className="side">
              <SiteLink href="/" className="brand">
                <svg viewBox="0 0 128 128" width="22" height="22" aria-hidden="true">
                  <rect width="128" height="128" rx="28" fill="#0f766e" />
                  <path d="M14 14A140 140 0 0 1 114 114A140 140 0 0 1 14 14ZM14 114A140 140 0 0 1 114 14A140 140 0 0 1 14 114Z" fill="#fff" fillRule="evenodd" />
                </svg>
                xeolens
              </SiteLink>
              <SideMenu>
                <Suspense>
                  <SiteSwitch sites={choices.map((s) => ({ id: s.id, name: s.active ? s.name : `${s.name} (꺼짐)` }))} />
                </Suspense>
                <NavLinks groups={SCREEN_GROUPS} />
                <ThemeSwitch />
                <p className="side-note">API 로 물어본 답변 기준의 근사치입니다. 사람이 앱에서 받는 답변과 다를 수 있습니다.</p>
              </SideMenu>
            </aside>
            <main>
              <SideToggle />
              <Crumbs groups={SCREEN_GROUPS} />
              {children}
              <TableLabels />
            </main>
          </div>
        </SiteProvider>
      </body>
    </html>
  );
}
