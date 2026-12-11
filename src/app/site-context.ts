// 화면이 지금 보는 사이트. 주소의 ?site= 가 먼저, 없으면 마지막으로 고른 사이트(쿠키), 그것도 없으면 켜진 첫 사이트.
// 화면은 API 와 달리 400 을 내지 않고 늘 한 사이트를 고른다.
import { cookies } from "next/headers";
import { listSites, resolveSiteId } from "@/admin/sites";
import type { SiteOut } from "@/metrics/types";
import { SITE_COOKIE } from "./site-cookie";

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export async function currentSite(params?: Record<string, string | string[] | undefined>): Promise<{ site: SiteOut; sites: SiteOut[] }> {
  const sites = await listSites();
  const byId = (raw: string | undefined) => (raw ? sites.find((s) => String(s.id) === raw) : undefined);
  const site =
    byId(first(params?.site)) ??
    byId((await cookies()).get(SITE_COOKIE)?.value) ??
    sites.find((s) => s.active) ??
    sites[0];
  // 마이그레이션이 사이트 하나를 늘 만들어 두므로 비어 있으면 DB 가 이상한 것이다.
  if (!site) throw new Error("사이트가 하나도 없습니다. 마이그레이션을 확인하세요.");
  return { site, sites };
}

/** 쓰기 동작의 사이트: 폼의 site 칸, 없으면 화면이 보던 사이트. */
export async function siteFromForm(form: FormData): Promise<number> {
  const raw = String(form.get("site") ?? "").trim();
  return raw ? resolveSiteId(raw) : (await currentSite()).site.id;
}
