import { resolveSiteId } from "@/admin/sites";
import { enqueueAudit } from "@/geo/queue";
import { getAudits } from "@/geo/queries";
import { BadRequest } from "@/metrics/filter";
import { api, searchParams } from "@/metrics/http";

export const dynamic = "force-dynamic";

// GEO 진단 이력(DESIGN.md 4-2절). 최신순. ?site= 를 주면 그 사이트만.
export const GET = api(async (req) => {
  const raw = searchParams(req).get("limit");
  const limit = raw === null ? 50 : Number(raw);
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new BadRequest("limit 은 1~500 입니다.");
  const site = searchParams(req).get("site");
  return { audits: await getAudits(limit, site ? await resolveSiteId(site) : undefined) };
});

// 진단 요청. 실제 진단은 worker 가 한다. ?trigger=schedule 로 부르면 정기 진단으로 기록된다.
// 사이트는 ?site=, 켜진 사이트가 하나면 생략할 수 있다.
export const POST = api(
  async (req) => {
    const trigger = searchParams(req).get("trigger") ?? "manual";
    if (trigger !== "manual" && trigger !== "schedule") throw new BadRequest("trigger 는 manual 또는 schedule 입니다.");
    return { id: await enqueueAudit(trigger, await resolveSiteId(searchParams(req).get("site"))), status: "queued" };
  },
  { write: true },
);
