import { enqueueAudit } from "@/geo/queue";
import { getAudits } from "@/geo/queries";
import { BadRequest } from "@/metrics/filter";
import { api, searchParams } from "@/metrics/http";

export const dynamic = "force-dynamic";

// GEO 진단 이력(DESIGN.md 4-2절). 최신순.
export const GET = api(async (req) => {
  const raw = searchParams(req).get("limit");
  const limit = raw === null ? 50 : Number(raw);
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new BadRequest("limit 은 1~500 입니다.");
  return { audits: await getAudits(limit) };
});

// 진단 요청. 실제 진단은 worker 가 한다. ?trigger=schedule 로 부르면 정기 진단으로 기록된다.
export const POST = api(
  async (req) => {
    const trigger = searchParams(req).get("trigger") ?? "manual";
    if (trigger !== "manual" && trigger !== "schedule") throw new BadRequest("trigger 는 manual 또는 schedule 입니다.");
    return { id: await enqueueAudit(trigger), status: "queued" };
  },
  { write: true },
);
