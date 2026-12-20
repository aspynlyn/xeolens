"use client";
// 사이드바 맨 위 사이트 선택. 고르면 쿠키에 남기고 같은 화면을 그 사이트로 다시 연다.
// 사이트에 딸린 대상(질문 상세, 진단 결과 id)은 다른 사이트에 없으니 목록 화면으로 돌아간다.
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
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
  // 레이아웃은 화면을 옮겨도 다시 그려지지 않아 fallback 은 처음 연 때의 사이트에 머문다.
  // 그래서 마지막으로 본 사이트를 여기서 들고 있다가 ?site= 가 없는 화면(사이드바 링크)에서 쓴다.
  const [chosen, setChosen] = useState(String(fallback));
  const current = asked && sites.some((s) => String(s.id) === asked) ? asked : chosen;

  // 주소로 다른 사이트를 열었으면(공유 링크 등) 그 사이트를 기억해 다음 화면도 같게 한다.
  useEffect(() => {
    remember(current);
    setChosen(current);
  }, [current]);

  const go = (id: string) => {
    remember(id);
    setChosen(id);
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
