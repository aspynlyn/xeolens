// GEO 진단 요청은 site_audits 표에 queued 로 들어온다. 실행 큐(runner/queue.ts)와 같은 방식이다.
import { desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "../db/client";
import { siteAudits } from "../db/schema";
import { isScheduleDue, type Schedule } from "../runner/schedule";
import { loadOwnDomains } from "./audit";

export async function enqueueAudit(trigger: "schedule" | "manual"): Promise<number> {
  const { db } = getDb();
  const [row] = await db.insert(siteAudits).values({ trigger, status: "queued" }).returning({ id: siteAudits.id });
  if (!row) throw new Error("진단 요청을 넣지 못했습니다.");
  return row.id;
}

export async function claimNextAudit(): Promise<number | null> {
  const { sql: pg } = getDb();
  const rows = await pg<{ id: number }[]>`
    update site_audits set status = 'running', started_at = now()
    where id = (
      select id from site_audits where status = 'queued' order by id limit 1 for update skip locked
    )
    returning id`;
  return rows[0]?.id ?? null;
}

export async function failStaleAudits(): Promise<number> {
  const { db } = getDb();
  const rows = await db
    .update(siteAudits)
    .set({
      status: "failed",
      finishedAt: new Date(),
      error: sql`coalesce(${siteAudits.error} || ' · ', '') || 'worker 재시작으로 중단됨'`,
    })
    .where(eq(siteAudits.status, "running"))
    .returning({ id: siteAudits.id });
  return rows.length;
}

/** 정기 실행과 같은 주기로 진단을 넣는다. 자사 도메인이 없으면 넣지 않는다. */
export async function enqueueScheduledAuditIfDue(schedule: Schedule, now = new Date()): Promise<number | null> {
  if (schedule.intervalHours <= 0) return null;
  if ((await loadOwnDomains()).length === 0) return null;
  const { db } = getDb();
  const pending = await db
    .select({ id: siteAudits.id })
    .from(siteAudits)
    .where(inArray(siteAudits.status, ["queued", "running"]))
    .limit(1);
  if (pending.length) return null;
  const [last] = await db
    .select({ startedAt: siteAudits.startedAt })
    .from(siteAudits)
    .where(eq(siteAudits.trigger, "schedule"))
    .orderBy(desc(siteAudits.startedAt))
    .limit(1);
  if (!isScheduleDue(schedule, last?.startedAt ?? null, now)) return null;
  return enqueueAudit("schedule");
}
