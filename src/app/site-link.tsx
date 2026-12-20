"use client";
// 지금 보는 사이트를 화면 사이에 넘긴다. 레이아웃은 화면을 옮겨도 다시 그려지지 않아 서버가 처음 정한 사이트에 머물므로,
// 사이트 선택(SiteSwitch)이 고른 값을 여기 두고 사이드바·머리줄 링크가 ?site= 로 달고 간다.
// 그래야 화면(주소 → 쿠키 순으로 사이트를 읽음)과 사이드바가 같은 주소를 보고 어긋나지 않는다.
import Link from "next/link";
import { createContext, useContext, useMemo, useState } from "react";

const SiteContext = createContext<{ site: string; setSite: (id: string) => void } | null>(null);

export function SiteProvider({ initial, children }: { initial: number; children: React.ReactNode }) {
  const [site, setSite] = useState(String(initial));
  const value = useMemo(() => ({ site, setSite }), [site]);
  return <SiteContext value={value}>{children}</SiteContext>;
}

export function useSite() {
  const ctx = useContext(SiteContext);
  if (!ctx) throw new Error("SiteProvider 밖에서 useSite 를 불렀습니다.");
  return ctx;
}

/** href 에 ?site= 를 단다. 이미 있는 쿼리는 그대로 둔다. */
export function withSite(href: string, site: string): string {
  const [path, query = ""] = href.split("?");
  const q = new URLSearchParams(query);
  q.set("site", site);
  return `${path}?${q.toString()}`;
}

/** 지금 사이트를 달고 가는 링크. 서버 컴포넌트(레이아웃)에서도 쓴다. */
export function SiteLink({ href, ...rest }: Omit<React.ComponentProps<typeof Link>, "href"> & { href: string }) {
  const { site } = useSite();
  return <Link href={withSite(href, site)} {...rest} />;
}
