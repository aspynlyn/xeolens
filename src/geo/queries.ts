// 사이트 진단 조회. API 와 화면이 같이 쓴다.
import { and, desc, eq, inArray, lt } from "drizzle-orm";
import { getDb } from "../db/client";
import { auditFindings, auditPages, siteAudits, type FindingResult } from "../db/schema";
import type { AuditFindingOut, AuditPageOut, AuditReport, AuditRow, AuditCheck } from "../metrics/types";
import { CHECKS, SEO_CHECKS, type CheckId } from "./checks";
import { AI_CRAWLERS } from "./robots";

// checks.ts 의 목록과 응답 타입(AuditCheck)이 어긋나면 여기서 타입 오류가 난다.
const _sameChecks: readonly AuditCheck[] = CHECKS;
void _sameChecks;

type AuditDbRow = typeof siteAudits.$inferSelect;

function toRow(a: AuditDbRow): AuditRow {
  return {
    id: a.id,
    siteId: a.siteId,
    trigger: a.trigger as AuditRow["trigger"],
    status: a.status as AuditRow["status"],
    startedAt: a.startedAt.toISOString(),
    finishedAt: a.finishedAt?.toISOString() ?? null,
    error: a.error,
    rulesVersion: a.rulesVersion,
    plannedPages: a.plannedPages,
    donePages: a.donePages,
  };
}

/** siteId 를 주면 그 사이트 진단만. */
export async function getAudits(limit = 50, siteId?: number): Promise<AuditRow[]> {
  const { db } = getDb();
  const rows = await db
    .select()
    .from(siteAudits)
    .where(siteId === undefined ? undefined : eq(siteAudits.siteId, siteId))
    .orderBy(desc(siteAudits.id))
    .limit(limit);
  return rows.map(toRow);
}

const FINISHED = ["ok", "partial", "failed"];

/** 그 사이트에서 가장 최근에 끝난 진단 id. 없으면 null */
export async function latestAuditId(siteId: number): Promise<number | null> {
  const { db } = getDb();
  const [row] = await db
    .select({ id: siteAudits.id })
    .from(siteAudits)
    .where(and(eq(siteAudits.siteId, siteId), inArray(siteAudits.status, FINISHED)))
    .orderBy(desc(siteAudits.id))
    .limit(1);
  return row?.id ?? null;
}

type Counts = Record<FindingResult, number>;
const empty = (): Counts => ({ pass: 0, warn: 0, fail: 0, info: 0 });
const rateOf = (c: Counts) => {
  const judged = c.pass + c.warn + c.fail;
  return judged === 0 ? null : c.pass / judged;
};

const isSeo = (check: string) => (SEO_CHECKS as readonly string[]).includes(check);

async function passRatesOf(auditId: number): Promise<{ passRate: number | null; seoPassRate: number | null }> {
  const { db } = getDb();
  const rows = await db.select({ check: auditFindings.check, result: auditFindings.result }).from(auditFindings).where(eq(auditFindings.auditId, auditId));
  const geo = empty();
  const seo = empty();
  for (const r of rows) (isSeo(r.check) ? seo : geo)[r.result as FindingResult]++;
  return { passRate: rateOf(geo), seoPassRate: rateOf(seo) };
}

export async function getAuditReport(auditId: number): Promise<AuditReport | null> {
  const { db } = getDb();
  const [audit] = await db.select().from(siteAudits).where(eq(siteAudits.id, auditId));
  if (!audit) return null;

  const [pages, findings, [prev]] = await Promise.all([
    db.select().from(auditPages).where(eq(auditPages.auditId, auditId)).orderBy(auditPages.id),
    db.select().from(auditFindings).where(eq(auditFindings.auditId, auditId)).orderBy(auditFindings.id),
    db
      .select({ id: siteAudits.id })
      .from(siteAudits)
      .where(and(eq(siteAudits.siteId, audit.siteId), lt(siteAudits.id, auditId), inArray(siteAudits.status, FINISHED)))
      .orderBy(desc(siteAudits.id))
      .limit(1),
  ]);

  const counts = empty();
  const seoCounts = empty();
  const byCheck = new Map<CheckId, Counts>(CHECKS.map((c) => [c, empty()]));
  const byPage = new Map<number, AuditFindingOut[]>();
  const bySite = new Map<string, AuditFindingOut[]>();
  const crawler = new Map<string, { pages: number; blocked: number }>(AI_CRAWLERS.map((c) => [c.agent, { pages: 0, blocked: 0 }]));

  for (const f of findings) {
    const result = f.result as FindingResult;
    const out: AuditFindingOut = { check: f.check as AuditCheck, result, detail: (f.detail as Record<string, unknown> | null) ?? null };
    (isSeo(f.check) ? seoCounts : counts)[result]++;
    const perCheck = byCheck.get(f.check as CheckId);
    if (perCheck) perCheck[result]++;
    if (f.pageId === null) bySite.set(f.host, [...(bySite.get(f.host) ?? []), out]);
    else byPage.set(f.pageId, [...(byPage.get(f.pageId) ?? []), out]);

    if (f.check === "ai_crawler_access") {
      const blocked = new Set(((out.detail?.blocked as { agent: string }[] | undefined) ?? []).map((b) => b.agent));
      for (const [agent, c] of crawler) {
        c.pages++;
        if (blocked.has(agent)) c.blocked++;
      }
    }
  }

  const pageOut: AuditPageOut[] = pages.map((p) => ({
    id: p.id,
    url: p.url,
    finalUrl: p.finalUrl,
    statusCode: p.statusCode,
    error: p.error,
    cited: p.cited,
    skipped: !!p.facts && typeof p.facts === "object" && "skipped" in p.facts,
    findings: byPage.get(p.id) ?? [],
  }));

  return {
    audit: toRow(audit),
    passRate: rateOf(counts),
    counts,
    seo: { passRate: rateOf(seoCounts), counts: seoCounts },
    previous: prev ? { id: prev.id, ...(await passRatesOf(prev.id)) } : null,
    checks: CHECKS.map((check) => {
      const c = byCheck.get(check)!;
      return { check, ...c, passRate: rateOf(c) };
    }).filter((c) => c.pass + c.warn + c.fail + c.info > 0),
    crawlers: AI_CRAWLERS.map((c) => ({ agent: c.agent, platform: c.platform, role: c.role, ...crawler.get(c.agent)! })),
    sites: [...bySite].map(([host, f]) => ({ host, findings: f })),
    pages: pageOut,
  };
}
