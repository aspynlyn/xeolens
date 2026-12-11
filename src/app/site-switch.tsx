"use client";
// 사이드바 맨 위 사이트 선택. 고르면 쿠키에 남기고 같은 화면을 그 사이트로 다시 연다.
// 사이트에 딸린 대상(질문 상세, 진단 결과 id)은 다른 사이트에 없으니 목록 화면으로 돌아간다.
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { Select } from "./select";
import { SITE_COOKIE } from "./site-cookie";

const remember = (id: string) => {
  document.cookie = `${SITE_COOKIE}=${id}; path=/; max-age=31536000; samesite=lax`;
};

export function SiteSwitch({ sites, fallback }: { sites: { id: number; name: string }[]; fallback: number }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const asked = params.get("site");
  const current = asked && sites.some((s) => String(s.id) === asked) ? asked : String(fallback);

  // 주소로 다른 사이트를 열었으면(공유 링크 등) 그 사이트를 기억해 다음 화면도 같게 한다.
  useEffect(() => remember(current), [current]);

  const go = (id: string) => {
    remember(id);
    const q = new URLSearchParams(params.toString());
    q.set("site", id);
    q.delete("id");
    const base = path.startsWith("/by-prompt/") ? "/by-prompt" : path;
    router.push(`${base}?${q.toString()}`);
  };

  return (
    <div className="site-switch">
      <span className="nav-label">사이트</span>
      <Select key={current} name="site" label="사이트" defaultValue={current} options={sites.map((s) => ({ value: String(s.id), label: s.name }))} onChange={go} />
    </div>
  );
}
