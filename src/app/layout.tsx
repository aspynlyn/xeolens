import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SCREEN_GROUPS } from "./nav";
import { currentSite } from "./site-context";
import { SiteSwitch } from "./site-switch";
import { Crumbs, NavLinks, SideMenu, SideToggle, TableLabels, THEME_INIT, ThemeSwitch } from "./ui";
import "./globals.css";

export const metadata: Metadata = {
  title: "xeolens",
  description: "AI 답변 엔진의 브랜드 언급과 인용 출처 추적",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // 사이트가 둘 이상일 때만 고르는 상자를 둔다. 꺼진 사이트는 그 사이트를 보고 있을 때만 목록에 남긴다.
  const { site, sites } = await currentSite();
  const choices = sites.filter((s) => s.active || s.id === site.id);
  return (
    <html lang="ko" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT }} />
      </head>
      <body>
        <div className="shell">
          <aside className="side">
            <Link href="/" className="brand">
              xeolens
            </Link>
            <SideMenu>
              {choices.length > 1 && (
                <Suspense>
                  <SiteSwitch sites={choices.map((s) => ({ id: s.id, name: s.active ? s.name : `${s.name} (꺼짐)` }))} fallback={site.id} />
                </Suspense>
              )}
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
      </body>
    </html>
  );
}
