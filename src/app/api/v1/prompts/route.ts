import { addPrompts } from "@/admin/prompts";
import { asObject, optOneOf, optStringArray, reqString } from "@/admin/validate";
import { PROMPT_SOURCES } from "@/db/schema";
import { BadRequest, parseFilter } from "@/metrics/filter";
import { api, Created, jsonBody, searchParams } from "@/metrics/http";
import { getPromptRows, periodOf } from "@/metrics/queries";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  const f = parseFilter(searchParams(req));
  return { period: periodOf(f), prompts: await getPromptRows(f) };
});

// { prompts: [{ text, tags?, source? }] }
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
    return new Created(await addPrompts(items));
  },
  { write: true },
);
