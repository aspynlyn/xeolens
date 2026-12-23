import { resolveSiteId } from "@/admin/sites";
import { idParam } from "@/admin/validate";
import { getHygieneReport, latestHygieneId } from "@/geo/hygiene/queries";
import { api, searchParams } from "@/metrics/http";

export const dynamic = "force-dynamic";

// 감사 결과. id 는 진단 id. latest 를 주면 그 사이트(?site=)에서 가장 최근에 끝난 감사(실패 포함). 없으면 404.
export const GET = api(async (req, ctx) => {
  const raw = (await ctx.params).id;
  const id = raw === "latest" ? await latestHygieneId(await resolveSiteId(searchParams(req).get("site"))) : idParam(raw);
  return id === null ? null : getHygieneReport(id);
});
