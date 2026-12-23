// 사이트 진단 요청은 site_audits 표에 queued 로 들어온다. 실행 큐(runner/queue.ts)와 같은 방식이다.
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "../db/client";
import { siteAudits, sites } from "../db/schema";
import { isScheduleDue, type Schedule } from "../runner/schedule";
import { loadOwnDomains } from "./audit";

export async function enqueueAudit(trigger: "schedule" | "manual", siteId: number): Promise<number> {
  const { db } = getDb();
  const [row] = await db.insert(siteAudits).values({ trigger, siteId, status: "queued" }).returning({ id: siteAudits.id });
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

/** 닫은 진단 id 목록 */
export async function failStaleAudits(): Promise<number[]> {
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
  return rows.map((r) => r.id);
}

/** 정기 실행과 같은 주기로 켜진 사이트마다 진단을 넣는다. 자사 도메인이 없는 사이트는 넣지 않는다. 넣은 id 목록. */
export async function enqueueScheduledAuditsIfDue(schedule: Schedule, now = new Date()): Promise<number[]> {
  if (schedule.intervalHours <= 0) return [];
  const { db } = getDb();
  const active = await db.select({ id: sites.id }).from(sites).where(eq(sites.active, true)).orderBy(sites.id);
  const out: number[] = [];
  for (const { id: siteId } of active) {
    if ((await loadOwnDomains(siteId)).length === 0) continue;
    const pending = await db
      .select({ id: siteAudits.id })
      .from(siteAudits)
      .where(and(eq(siteAudits.siteId, siteId), inArray(siteAudits.status, ["queued", "running"])))
      .limit(1);
    if (pending.length) continue;
    const [last] = await db
      .select({ startedAt: siteAudits.startedAt })
      .from(siteAudits)
      .where(and(eq(siteAudits.siteId, siteId), eq(siteAudits.trigger, "schedule")))
      .orderBy(desc(siteAudits.startedAt))
      .limit(1);
    if (!isScheduleDue(schedule, last?.startedAt ?? null, now)) continue;
    out.push(await enqueueAudit("schedule", siteId));
  }
  return out;
}
