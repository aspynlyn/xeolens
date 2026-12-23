import { createException, listExceptions } from "@/admin/hygiene";
import { resolveSiteId } from "@/admin/sites";
import { asObject, reqString } from "@/admin/validate";
import { api, Created, jsonBody, searchParams } from "@/metrics/http";

export const dynamic = "force-dynamic";

// 위생 감사 예외. 꺼진 것도 온다(active=false).
export const GET = api(async (req) => ({ exceptions: await listExceptions(await resolveSiteId(searchParams(req).get("site"))) }));

// { site?, rule, path, reason, until?: "YYYY-MM-DD" | null }. rule 은 규칙 id 나 *. 다음 감사부터 적용된다.
export const POST = api(
  async (req) => {
    const o = asObject(await jsonBody(req));
    const input = {
      rule: reqString(o, "rule", 100),
      path: reqString(o, "path", 2000),
      reason: reqString(o, "reason", 500),
      // 빈 문자열을 기한 없음으로 받으면 실수로 영구 예외가 된다. 없음은 null 이나 생략으로만.
      until: o.until == null ? null : reqString(o, "until"),
    };
    return new Created(await createException({ siteId: await resolveSiteId(o.site), ...input }));
  },
  { write: true },
);
