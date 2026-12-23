// 위생 감사 조회. API·화면·알림이 같이 쓴다.
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "../../db/client";
import { hygieneFindings, hygienePages, hygieneRuns, siteAudits } from "../../db/schema";
import type { HygieneFindingOut, HygienePreview, HygieneReport, HygieneRule, HygieneRunOut } from "../../metrics/types";
import { buildPreview } from "./preview";
import { HYGIENE_SEVERITY } from "./rules";
import type { HygieneCrawl, HygienePage } from "./types";

/** 판정이 끝난 감사. 비교 기준과 화면 기본값은 여기서만 고른다 */
export const QUALIFIED = ["ok", "partial"];

const joined = () =>
  getDb()
    .db.select({ run: hygieneRuns, siteId: siteAudits.siteId, trigger: siteAudits.trigger })
    .from(hygieneRuns)
    .innerJoin(siteAudits, eq(siteAudits.id, hygieneRuns.auditId));

const toOut = ({ run, siteId, trigger }: Awaited<ReturnType<typeof joined>>[number]): HygieneRunOut => ({
  auditId: run.auditId,
  siteId,
  trigger: trigger as HygieneRunOut["trigger"],
  status: run.status as HygieneRunOut["status"],
  startedAt: run.startedAt.toISOString(),
  finishedAt: run.finishedAt?.toISOString() ?? null,
  error: run.error,
  base: run.base,
  baselineAuditId: run.baselineAuditId,
  rulesVersion: run.rulesVersion,
  summary: run.summary as HygieneRunOut["summary"],
  notifiedAt: run.notifiedAt?.toISOString() ?? null,
  notifyError: run.notifyError,
});

/** 최신순. siteId 를 주면 그 사이트 감사만. */
export async function getHygieneRuns(siteId?: number, limit = 50): Promise<HygieneRunOut[]> {
  const rows = await joined()
    .where(siteId === undefined ? undefined : eq(siteAudits.siteId, siteId))
    .orderBy(desc(hygieneRuns.auditId))
    .limit(limit);
  return rows.map(toOut);
}

export async function getHygieneRun(auditId: number): Promise<HygieneRunOut | null> {
  // 화면 주소의 id 는 아무 숫자나 온다. int4 를 넘으면 쿼리가 실패한다.
  if (auditId > 2_147_483_647) return null;
  const [row] = await joined().where(eq(hygieneRuns.auditId, auditId));
  return row ? toOut(row) : null;
}

/** 그 사이트에서 가장 최근에 끝난 감사 id. qualifiedOnly 면 실패한 감사를 뺀다. 없으면 null */
export async function latestHygieneId(siteId: number, qualifiedOnly = false): Promise<number | null> {
  const [row] = await joined()
    .where(and(eq(siteAudits.siteId, siteId), inArray(hygieneRuns.status, qualifiedOnly ? QUALIFIED : [...QUALIFIED, "failed"])))
    .orderBy(desc(hygieneRuns.auditId))
    .limit(1);
  return row?.run.auditId ?? null;
}

export async function getHygieneReport(auditId: number): Promise<HygieneReport | null> {
  const run = await getHygieneRun(auditId);
  if (!run) return null;
  const rows = await getDb()
    .db.select()
    .from(hygieneFindings)
    .where(eq(hygieneFindings.auditId, auditId))
    .orderBy(asc(hygieneFindings.rule), asc(hygieneFindings.scope));
  const findings = rows.map((f): HygieneFindingOut => {
    const rule = f.rule as HygieneRule;
    return { rule, severity: HYGIENE_SEVERITY[rule], scope: f.scope, template: f.template, state: f.state as HygieneFindingOut["state"], detail: f.detail };
  });
  return { run, findings };
}

/** 저장된 사실로 공유 미리보기를 만든다. 판정이 끝난 감사가 아니면 null */
export async function getHygienePreview(auditId: number): Promise<HygienePreview | null> {
  const { db } = getDb();
  const [run] = await db.select().from(hygieneRuns).where(and(eq(hygieneRuns.auditId, auditId), inArray(hygieneRuns.status, QUALIFIED)));
  if (!run?.base || !run.homePath || !run.crawl) return null;
  const pages = await db
    .select({
      path: hygienePages.path,
      url: hygienePages.url,
      pass: hygienePages.pass,
      lastmod: hygienePages.lastmod,
      statusCode: hygienePages.statusCode,
      redirectUrl: hygienePages.redirectUrl,
      error: hygienePages.error,
      skippedByRobots: hygienePages.skippedByRobots,
      // 링크 목록이 사실의 대부분을 차지하는데 미리보기는 쓰지 않는다.
      facts: sql`${hygienePages.facts} - '{links,unfollowed}'::text[]`,
    })
    .from(hygienePages)
    .where(eq(hygienePages.auditId, auditId));
  return buildPreview(auditId, run.base, run.homePath, pages as HygienePage[], (run.crawl as HygieneCrawl).images);
}
