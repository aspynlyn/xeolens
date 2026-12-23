import { resolveSiteId } from "@/admin/sites";
import { getHygieneRuns } from "@/geo/hygiene/queries";
import { BadRequest } from "@/metrics/filter";
import { api, searchParams } from "@/metrics/http";

export const dynamic = "force-dynamic";

// 위생 감사 이력(DESIGN.md 4-4절). 최신순. ?site= 를 주면 그 사이트만. 감사 요청은 POST /site-audits 가 같이 한다.
export const GET = api(async (req) => {
  const raw = searchParams(req).get("limit");
  const limit = raw === null ? 50 : Number(raw);
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new BadRequest("limit 은 1~500 입니다.");
  const site = searchParams(req).get("site");
  return { runs: await getHygieneRuns(site ? await resolveSiteId(site) : undefined, limit) };
});
