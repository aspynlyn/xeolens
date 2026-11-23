import { BadRequest, parseFilter } from "@/metrics/filter";
import { api, searchParams } from "@/metrics/http";
import { getPromptDetail, periodOf } from "@/metrics/queries";

export const dynamic = "force-dynamic";
export const GET = api(async (req, ctx) => {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id < 1) throw new BadRequest("id 가 올바르지 않습니다.");
  const f = parseFilter(searchParams(req));
  const detail = await getPromptDetail(id, f);
  return detail && { period: periodOf(f), ...detail };
});
