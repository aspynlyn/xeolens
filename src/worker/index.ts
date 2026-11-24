// 스케줄 수집 worker.
// - 주기마다 정기 실행이 밀렸는지 보고 queued 로 넣는다(SCHEDULE_INTERVAL_HOURS=0 이면 끈다).
//   SCHEDULE_HOUR 를 주면 그 시각(TZ 기준) 이후에만 넣는다.
// - queued 실행을 하나씩 가져가 처리한다.
import { getDb } from "../db/client";
import { claimNextRun, enqueueScheduledIfDue, failStaleRuns } from "../runner/queue";
import { executeRun } from "../runner/run";
import { loadSchedule } from "../settings";

const POLL_MS = Math.max(1, Number(process.env.WORKER_POLL_SECONDS) || 30) * 1000;

let stopping = false;

async function tick() {
  const scheduled = await enqueueScheduledIfDue(await loadSchedule());
  if (scheduled) console.log(`[worker] 정기 실행 ${scheduled} 예약`);

  for (let id = await claimNextRun(); id !== null && !stopping; id = await claimNextRun()) {
    await executeRun(id);
  }
}

async function main() {
  const { sql } = getDb();
  await sql`select 1`;
  const stale = await failStaleRuns();
  if (stale) console.log(`[worker] 중단된 실행 ${stale}개를 failed 로 닫음`);
  console.log(`[worker] 시작. ${POLL_MS / 1000}초마다 확인`);

  const shutdown = () => {
    stopping = true;
    console.log("[worker] 종료 요청. 진행 중인 실행이 있으면 다음 시작 때 failed 로 닫힙니다.");
    void sql.end({ timeout: 5 }).finally(() => process.exit(0));
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);

  while (!stopping) {
    try {
      await tick();
    } catch (err) {
      // 한 번 실패해도 worker 는 계속 돈다. 원인은 로그에 남긴다.
      console.error("[worker] 확인 중 오류:", err instanceof Error ? err.message : err);
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

main().catch((err: unknown) => {
  console.error("[worker] 시작 실패:", err instanceof Error ? err.message : err);
  process.exit(1);
});
