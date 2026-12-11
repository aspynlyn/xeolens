import { addPrompts } from "@/admin/prompts";
import { resolveSiteId, siteFilter } from "@/admin/sites";
import { asObject, optOneOf, optStringArray, reqString } from "@/admin/validate";
import { PROMPT_SOURCES } from "@/db/schema";
import { BadRequest } from "@/metrics/filter";
import { api, Created, jsonBody, searchParams } from "@/metrics/http";
import { getPromptRows, periodOf } from "@/metrics/queries";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  const f = await siteFilter(searchParams(req));
  return { period: periodOf(f), prompts: await getPromptRows(f) };
});

// { site?, prompts: [{ text, tags?, source? }] }. site 는 켜진 사이트가 하나면 생략할 수 있다.
export const POST = api(
  async (req) => {
    const body = asObject(await jsonBody(req));
    if (!Array.isArray(body.prompts) || body.prompts.length === 0 || body.prompts.length > 200) {
      throw new BadRequest("prompts 는 1~200개 배열이어야 합니다.");
    }
    const items = body.prompts.map((p, i) => {
      const o = asObject(p, `prompts[${i}]`);
      return {
        text: reqString(o, "text", 300),
        tags: optStringArray(o, "tags", 10),
        source: optOneOf(o, "source", PROMPT_SOURCES),
      };
    });
    return new Created(await addPrompts(await resolveSiteId(body.site), items));
  },
  { write: true },
);
