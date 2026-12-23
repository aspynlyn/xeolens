import { updateException } from "@/admin/hygiene";
import { asObject, idParam, optBool, optString, reqString } from "@/admin/validate";
import { BadRequest } from "@/metrics/filter";
import { api, jsonBody } from "@/metrics/http";

export const dynamic = "force-dynamic";

// { active?, reason?, until?: "YYYY-MM-DD" | null }. 지우지 않고 끈다.
export const PATCH = api(
  async (req, ctx) => {
    const id = idParam((await ctx.params).id);
    const o = asObject(await jsonBody(req));
    if ("rule" in o || "path" in o) throw new BadRequest("rule 과 path 는 바꿀 수 없습니다. 끄고 새로 만드세요.");
    return updateException(id, {
      active: optBool(o, "active"),
      reason: optString(o, "reason", 500),
      until: o.until == null ? o.until : reqString(o, "until"),
    });
  },
  { write: true },
);
