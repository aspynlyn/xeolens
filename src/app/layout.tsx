import type { Metadata } from "next";
import Link from "next/link";
import { SCREENS } from "./nav";
import "./globals.css";

export const metadata: Metadata = {
  title: "xeolens",
  description: "AI 답변 엔진의 브랜드 언급과 인용 출처 추적",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <header>
          <span className="brand">xeolens</span>
          <nav>
            {SCREENS.map((s) => (
              <Link key={s.href} href={s.href}>
                {s.label}
              </Link>
            ))}
          </nav>
        </header>
        <main>{children}</main>
        <footer className="muted">
          API 로 물어본 답변 기준의 근사치입니다. 사람이 앱에서 받는 답변과 다를 수 있습니다.
        </footer>
      </body>
    </html>
  );
}
