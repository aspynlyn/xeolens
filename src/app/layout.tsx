import type { Metadata } from "next";
import Link from "next/link";
import { SCREEN_GROUPS } from "./nav";
import { Crumbs, NavLinks, SideMenu, SideToggle, TableLabels, THEME_INIT, ThemeSwitch } from "./ui";
import "./globals.css";

export const metadata: Metadata = {
  title: "xeolens",
  description: "AI 답변 엔진의 브랜드 언급과 인용 출처 추적",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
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
