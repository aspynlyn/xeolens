import { BadRequest } from "@/metrics/filter";
import { api, searchParams } from "@/metrics/http";
import { getRuns } from "@/metrics/queries";
import { enqueueRun } from "@/runner/queue";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  const raw = searchParams(req).get("limit");
  const limit = raw === null ? 50 : Number(raw);
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new BadRequest("limit 은 1~500 입니다.");
  return { runs: await getRuns(limit) };
});

// 실행 요청. 실제 실행은 worker 가 한다.
// 외부 cron(K8s CronJob 등)은 ?trigger=schedule 로 부르면 정기 실행으로 기록된다.
export const POST = api(async (req) => {
  const trigger = searchParams(req).get("trigger") ?? "manual";
  if (trigger !== "manual" && trigger !== "schedule") throw new BadRequest("trigger 는 manual 또는 schedule 입니다.");
  return { id: await enqueueRun(trigger), status: "queued" };
}, { write: true });
