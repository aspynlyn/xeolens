"use client";
// 사이드바 맨 위 사이트 선택. 고르면 쿠키에 남기고 같은 화면을 그 사이트로 다시 연다.
// 사이트에 딸린 대상(질문 상세, 진단 결과 id)은 다른 사이트에 없으니 목록 화면으로 돌아간다.
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { Select } from "./select";
import { SITE_COOKIE } from "./site-cookie";
import { useSite } from "./site-link";

const remember = (id: string) => {
  document.cookie = `${SITE_COOKIE}=${id}; path=/; max-age=31536000; samesite=lax`;
};

export function SiteSwitch({ sites }: { sites: { id: number; name: string }[] }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  // 주소의 ?site= 가 먼저, 없으면 마지막으로 본 사이트(SiteProvider). 레이아웃이 처음 넘긴 값은 화면을 옮기면 낡는다.
  const { site: chosen, setSite } = useSite();
  const asked = params.get("site");
  const valid = !!asked && sites.some((s) => String(s.id) === asked);
  const current = valid ? asked : chosen;

  // 주소로 다른 사이트를 열었으면(공유 링크 등) 그 사이트를 기억해 다음 화면도 같게 한다.
  // 주소에 사이트가 없거나 틀렸으면 지금 사이트로 고쳐 둔다. 그래야 뒤로 가기로 돌아온 화면도 사이트가 주소에 남는다.
  useEffect(() => {
    remember(current);
    setSite(current);
    if (!valid) {
      const q = new URLSearchParams(window.location.search);
      q.set("site", current);
      window.history.replaceState(null, "", `${window.location.pathname}?${q.toString()}`);
    }
  }, [current, valid, setSite]);

  const go = (id: string) => {
    remember(id);
    setSite(id);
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
