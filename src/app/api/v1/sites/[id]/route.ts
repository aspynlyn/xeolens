import { getSite, updateSite } from "@/admin/sites";
import { asObject, idParam, optBool, optString } from "@/admin/validate";
import { BadRequest } from "@/metrics/filter";
import { api, jsonBody } from "@/metrics/http";

export const dynamic = "force-dynamic";

export const GET = api(async (_req, ctx) => getSite(idParam((await ctx.params).id)));

// { name?, url?: "..." | null, lang?: "ko" | null, active? }. 지우지 않고 끈다.
export const PATCH = api(
  async (req, ctx) => {
    const id = idParam((await ctx.params).id);
    const o = asObject(await jsonBody(req));
    if (o.url !== undefined && o.url !== null && typeof o.url !== "string") throw new BadRequest("url 은 문자열이나 null 입니다.");
    const name = optString(o, "name", 100);
    if (name === "") throw new BadRequest("name 이 비었습니다.");
    return updateSite(id, {
      name,
      url: o.url === null ? null : optString(o, "url", 500),
      lang: o.lang === null ? null : optString(o, "lang", 35),
      active: optBool(o, "active"),
    });
  },
  { write: true },
);
