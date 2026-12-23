import { resolveSiteId } from "@/admin/sites";
import { idParam } from "@/admin/validate";
import { getHygienePreview, latestHygieneId } from "@/geo/hygiene/queries";
import { api, searchParams } from "@/metrics/http";

export const dynamic = "force-dynamic";

// 공유 미리보기. 실패한 감사는 보여 줄 것이 없어 404 이고, 그래서 latest 도 실패를 건너뛴다.
export const GET = api(async (req, ctx) => {
  const raw = (await ctx.params).id;
  const id = raw === "latest" ? await latestHygieneId(await resolveSiteId(searchParams(req).get("site")), true) : idParam(raw);
  return id === null ? null : getHygienePreview(id);
});
