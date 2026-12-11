import { siteOfPrompt, updatePromptFields } from "@/admin/prompts";
import { siteFilter } from "@/admin/sites";
import { asObject, idParam, optBool, optStringArray } from "@/admin/validate";
import { BadRequest } from "@/metrics/filter";
import { api, jsonBody, searchParams } from "@/metrics/http";
import { getPromptDetail, periodOf } from "@/metrics/queries";

export const dynamic = "force-dynamic";

export const GET = api(async (req, ctx) => {
  const id = idParam((await ctx.params).id);
  // 사이트는 질문에서 정해진다. ?site= 는 받지 않는다.
  const siteId = await siteOfPrompt(id);
  if (siteId === null) return null;
  const f = await siteFilter(searchParams(req), siteId);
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
