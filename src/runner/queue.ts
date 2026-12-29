// 실행 요청은 runs 표에 queued 로 들어온다. 누가 넣든(스케줄, 수동 버튼, 외부 cron) worker 가 하나씩 처리한다.
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "../db/client";
import { prompts, runs, sites } from "../db/schema";
import { NOTICE_PENDING, webhookUrl } from "../geo/hygiene/notify";
import { isScheduleDue, type Schedule } from "./schedule";

/** siteId 를 주면 그 사이트 질문만, null 이면 켜진 사이트 전부를 묻는다. */
export async function enqueueRun(trigger: "schedule" | "manual", siteId: number | null = null): Promise<number> {
  const { db } = getDb();
  const [row] = await db.insert(runs).values({ trigger, siteId, status: "queued" }).returning({ id: runs.id });
  if (!row) throw new Error("실행 요청을 넣지 못했습니다.");
  return row.id;
}

/** 가장 오래된 queued 하나를 running 으로 바꿔 가져온다. 여러 worker 가 떠도 겹치지 않는다. */
export async function claimNextRun(): Promise<number | null> {
  const { sql: pg } = getDb();
  const rows = await pg<{ id: number }[]>`
    update runs set status = 'running', started_at = now()
    where id = (
      select id from runs where status = 'queued' order by id limit 1 for update skip locked
    )
    returning id`;
  return rows[0]?.id ?? null;
}

/** worker 가 죽어 running 으로 남은 실행을 failed 로 닫는다. */
export async function failStaleRuns(): Promise<number> {
  const { db } = getDb();
  const rows = await db
    .update(runs)
    .set({
      status: "failed",
      finishedAt: new Date(),
      error: sql`coalesce(${runs.error} || ' · ', '') || 'worker 재시작으로 중단됨'`,
      notifyError: webhookUrl() ? NOTICE_PENDING : null,
    })
    .where(eq(runs.status, "running"))
    .returning({ id: runs.id });
  return rows.length;
}

/**
 * 정기 실행이 밀렸으면 하나 넣는다. 이미 대기·진행 중인 실행이 있으면 넣지 않는다.
 * 켜진 사이트에 켜진 질문이 하나도 없으면(막 설치한 상태) 물을 것이 없으니 넣지 않는다.
 * 정기 실행은 켜진 사이트 전부를 한 번에 묻는다(site_id = null).
 */
export async function enqueueScheduledIfDue(schedule: Schedule, now = new Date()): Promise<number | null> {
  if (schedule.intervalHours <= 0) return null;
  const { db } = getDb();
  const asked = await db
    .select({ id: prompts.id })
    .from(prompts)
    .innerJoin(sites, eq(sites.id, prompts.siteId))
    .where(and(eq(prompts.active, true), eq(sites.active, true)))
    .limit(1);
  if (asked.length === 0) return null;

  const pending = await db
    .select({ id: runs.id })
    .from(runs)
    .where(inArray(runs.status, ["queued", "running"]))
    .limit(1);
  if (pending.length) return null;

  const [last] = await db
    .select({ startedAt: runs.startedAt })
    .from(runs)
    .where(and(eq(runs.trigger, "schedule")))
    .orderBy(desc(runs.startedAt))
    .limit(1);
  if (!isScheduleDue(schedule, last?.startedAt ?? null, now)) return null;
  return enqueueRun("schedule");
}
