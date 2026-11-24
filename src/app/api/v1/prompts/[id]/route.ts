import { updatePromptFields } from "@/admin/prompts";
import { asObject, idParam, optBool, optStringArray } from "@/admin/validate";
import { BadRequest, parseFilter } from "@/metrics/filter";
import { api, jsonBody, searchParams } from "@/metrics/http";
import { getPromptDetail, periodOf } from "@/metrics/queries";

export const dynamic = "force-dynamic";

export const GET = api(async (req, ctx) => {
  const id = idParam((await ctx.params).id);
  const f = parseFilter(searchParams(req));
  const detail = await getPromptDetail(id, f);
  return detail && { period: periodOf(f), ...detail };
});

// { tags?, active? }. 문구는 바꾸지 않는다.
export const PATCH = api(
  async (req, ctx) => {
    const id = idParam((await ctx.params).id);
    const body = asObject(await jsonBody(req));
    if ("text" in body) throw new BadRequest("질문 문구는 바꿀 수 없습니다. 끄고 새로 만드세요.");
    return updatePromptFields(id, { tags: optStringArray(body, "tags", 10), active: optBool(body, "active") });
  },
  { write: true },
);
