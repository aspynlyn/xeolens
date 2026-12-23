// 위생 감사 한 번: 사이트맵의 모든 페이지를 읽어 사실을 저장하고, 지난 감사와 견줘 판정한다. DESIGN.md 4-4절.
// 사이트 진단(audit.ts)이 끝난 뒤 이어서 돈다. 여기서 실패해도 진단 결과는 그대로다.
import { and, asc, desc, eq, inArray, isNull, lt, lte, ne, sql } from "drizzle-orm";
import { getDb } from "../../db/client";
import { hygieneExceptions, hygieneFindings, hygienePages, hygieneRuns, siteAudits, sites } from "../../db/schema";
import { toDay } from "../../metrics/filter";
import type { HygieneSummary } from "../../metrics/types";
import { auditLimits, loadOwnDomains } from "../audit";
import { crawlSite, HygieneAbort, resolveBase, spaced } from "./crawl";
import { cutLinks, formsBefore, judgeHygiene } from "./judge";
import { errorText, NOTICE_PENDING, notifyHygiene, webhookUrl } from "./notify";
import { QUALIFIED } from "./queries";
import { allowedBy, toRecall } from "./recall";
import { HYGIENE_RULES_VERSION, linksRead, unread } from "./rules";
import type { Baseline, ExceptionRule, HygieneCrawl, HygienePage } from "./types";

/** 이보다 가까운 감사와 견주면, 고치고 바로 다시 돌렸을 때 새 문제가 묻힌다. */
const BASELINE_GAP_MS = 48 * 3_600_000;

export const isOff = () => process.env.AUDIT_HYGIENE_MAX_PAGES === "0";

type Candidate = { id: number; startedAt: Date; trigger: string };

/**
 * 48시간 넘게 앞선 것 중 가장 최근 감사. 없으면 가장 오래된 감사, 그것도 없으면 null. rows 는 최근 것부터.
 * 정기 감사에는 그보다 가까운 앞 정기 감사도 된다. 매일 돌 때 48시간만 보면 하루씩 건너 두 줄로 갈라져,
 * 같은 변화를 이틀 잇달아 새로 생김으로 알리고 전날 알린 문제가 보류되지 않고 사라진다.
 */
export function chooseBaseline(rows: readonly Candidate[], trigger: string, startedAt: Date): number | null {
  const cutoff = startedAt.getTime() - BASELINE_GAP_MS;
  const fits = (r: Candidate) => r.startedAt.getTime() <= cutoff || (trigger === "schedule" && r.trigger === "schedule");
  return (rows.find(fits) ?? rows.at(-1))?.id ?? null;
}

async function pickBaseline(auditId: number, siteId: number, base: string, startedAt: Date, trigger: string): Promise<number | null> {
  const rows = await getDb()
    .db.select({ id: hygieneRuns.auditId, startedAt: hygieneRuns.startedAt, trigger: siteAudits.trigger })
    .from(hygieneRuns)
    .innerJoin(siteAudits, eq(siteAudits.id, hygieneRuns.auditId))
    .where(and(eq(siteAudits.siteId, siteId), eq(hygieneRuns.base, base), inArray(hygieneRuns.status, QUALIFIED), lt(hygieneRuns.auditId, auditId)))
    .orderBy(desc(hygieneRuns.startedAt));
  return chooseBaseline(rows, trigger, startedAt);
}

/** 경로마다 auditId 까지의 감사에서 마지막으로 링크까지 읽은(rules.ts 의 linksRead) 기록 */
async function lastRead(auditId: number, siteId: number, base: string, paths: string[]): Promise<HygienePage[]> {
  const rows = await getDb()
    .db.selectDistinctOn([hygienePages.path], { page: hygienePages })
    .from(hygienePages)
    .innerJoin(hygieneRuns, eq(hygieneRuns.auditId, hygienePages.auditId))
    .innerJoin(siteAudits, eq(siteAudits.id, hygienePages.auditId))
    .where(
      and(
        // 경로마다 값을 하나씩 묶으면 많을 때 매개변수 한도(65534개)를 넘는다.
        sql`${hygienePages.path} in (select jsonb_array_elements_text(${JSON.stringify(paths)}::text::jsonb))`,
        eq(siteAudits.siteId, siteId),
        eq(hygieneRuns.base, base),
        inArray(hygieneRuns.status, QUALIFIED),
        lte(hygienePages.auditId, auditId),
        isNull(hygienePages.error),
        eq(hygienePages.skippedByRobots, false),
        sql`(${hygienePages.statusCode} in (200, 204, 404, 410) or ${hygienePages.statusCode} between 300 and 399)`,
      ),
    )
    .orderBy(hygienePages.path, desc(hygienePages.auditId));
  return rows.map((r) => r.page as HygienePage);
}

async function loadBaseline(auditId: number, siteId: number, base: string, crawl: HygieneCrawl, now: readonly HygienePage[]): Promise<Baseline> {
  const { db } = getDb();
  const [run] = await db.select({ summary: hygieneRuns.summary, crawl: hygieneRuns.crawl }).from(hygieneRuns).where(eq(hygieneRuns.auditId, auditId));
  const summary = run?.summary as HygieneSummary | null | undefined;
  if (!summary) throw new Error(`비교할 감사 ${auditId} 의 요약이 없습니다.`);
  const findings = await db
    .select({ rule: hygieneFindings.rule, scope: hygieneFindings.scope, template: hygieneFindings.template, state: hygieneFindings.state, detail: hygieneFindings.detail })
    .from(hygieneFindings)
    .where(and(eq(hygieneFindings.auditId, auditId), ne(hygieneFindings.state, "resolved")));
  const { true: hidden = [], false: visible = [] } = Object.groupBy(findings as Baseline["findings"], (f) => `${f.state.endsWith("suppressed")}`);
  const pages = await db
    .select({
      path: hygienePages.path,
      url: hygienePages.url,
      pass: hygienePages.pass,
      statusCode: hygienePages.statusCode,
      error: hygienePages.error,
      skippedByRobots: hygienePages.skippedByRobots,
      // 사실의 대부분은 1차 페이지의 링크 목록인데, 지난번에 읽었는지 가리는 데는 쓰지 않는다.
      facts: sql`${hygienePages.facts} - 'links'`,
    })
    .from(hygienePages)
    .where(eq(hygienePages.auditId, auditId));
  // 링크 목록은 겹치는 것을 DB 에서 걸러 받는다. 상한에 걸린 대상이 무엇이었는지만 알면 된다.
  const linked = await db
    .selectDistinct({ link: sql<string>`jsonb_array_elements_text(${hygienePages.facts} -> 'links')` })
    .from(hygienePages)
    .where(and(eq(hygienePages.auditId, auditId), eq(hygienePages.pass, 1)));
  const { true: missed = [], false: read = [] } = Object.groupBy(pages as HygienePage[], (p) => `${unread(p)}`);
  const recalled = new Map<string, HygienePage | null>();
  const allowed = allowedBy(crawl.robots);
  for (let ask = toRecall(now, allowed, recalled); ask.length; ask = toRecall(now, allowed, recalled)) {
    for (const path of ask) recalled.set(path, null);
    for (const page of await lastRead(auditId, siteId, base, ask)) recalled.set(page.path, page);
  }
  return {
    findings: visible,
    hidden,
    sitemap: summary.sitemap,
    sitemapTop: summary.sitemapTop,
    skippedRules: summary.skippedRules.map((r) => r.rule),
    uncrawled: cutLinks(linked.map((l) => l.link), pages.map((p) => p.path), (run!.crawl as HygieneCrawl).robots),
    crawl: run!.crawl as HygieneCrawl,
    read: read.map((p) => p.path),
    unread: missed.map((p) => p.path),
    linksOnly: missed.filter(linksRead).map((p) => p.path),
    ...formsBefore(pages as HygienePage[]),
    recalled: [...recalled.values()].filter((p) => p !== null),
    lostPages: summary.lostPages,
    lostSources: summary.lostSources,
  };
}

/** 끝난 시각과 함께 보낼 알림이 있다고 적는다. 보내기 전에 worker 가 죽어도 다음 시작 때 unsentNotices 가 찾는다 */
const finished = () => ({ finishedAt: new Date(), notifyError: webhookUrl() ? NOTICE_PENDING : null });

/** 저장된 사실로 판정을 (다시) 만든다. 비교 대상은 그때 저장한 감사 그대로다. 실패했거나 없는 감사면 null */
export async function judgeHygieneRun(auditId: number): Promise<{ findings: number } | null> {
  const { db } = getDb();
  const [row] = await db
    .select({ run: hygieneRuns, siteId: siteAudits.siteId })
    .from(hygieneRuns)
    .innerJoin(siteAudits, eq(siteAudits.id, hygieneRuns.auditId))
    .where(eq(hygieneRuns.auditId, auditId));
  const run = row?.run;
  if (!row || !run || run.status === "failed" || !run.crawl || !run.base || !run.homePath) return null;

  const pages = await db.select().from(hygienePages).where(eq(hygienePages.auditId, auditId));
  const exceptions = await db
    .select({ id: hygieneExceptions.id, rule: hygieneExceptions.rule, path: hygieneExceptions.path, until: hygieneExceptions.until })
    .from(hygieneExceptions)
    .where(and(eq(hygieneExceptions.siteId, row.siteId), eq(hygieneExceptions.active, true)))
    .orderBy(asc(hygieneExceptions.id));
  const { findings, summary } = judgeHygiene({
    base: run.base,
    homePath: run.homePath,
    startedAt: run.startedAt,
    runDate: toDay(run.startedAt),
    crawl: run.crawl as HygieneCrawl,
    pages: pages as HygienePage[],
    baseline: run.baselineAuditId === null ? null : await loadBaseline(run.baselineAuditId, row.siteId, run.base, run.crawl as HygieneCrawl, pages as HygienePage[]),
    exceptions: exceptions as ExceptionRule[],
  });

  const rows = findings.map((f) => ({ auditId, ...f }));
  await db.transaction(async (tx) => {
    await tx.delete(hygieneFindings).where(eq(hygieneFindings.auditId, auditId));
    for (let i = 0; i < rows.length; i += 500) await tx.insert(hygieneFindings).values(rows.slice(i, i + 500));
    await tx
      .update(hygieneRuns)
      .set({
        summary,
        status: summary.unjudged || summary.uncrawledLinks ? "partial" : "ok",
        rulesVersion: HYGIENE_RULES_VERSION,
        ...(!run.finishedAt && finished()),
      })
      .where(eq(hygieneRuns.auditId, auditId));
  });
  return { findings: rows.length };
}

async function crawlAndJudge(auditId: number, startedAt: Date) {
  const { db } = getDb();
  const { hygieneMaxPages, delayMs } = auditLimits();
  const [site] = await db
    .select({ id: sites.id, url: sites.url, lang: sites.lang, trigger: siteAudits.trigger })
    .from(siteAudits)
    .innerJoin(sites, eq(sites.id, siteAudits.siteId))
    .where(eq(siteAudits.id, auditId));
  if (!site) throw new HygieneAbort("진단 요청을 찾지 못했습니다.");
  const own = await loadOwnDomains(site.id);
  if (own.length === 0) throw new HygieneAbort("이 사이트의 자사 브랜드에 도메인이 없습니다.");

  const save = (set: Partial<typeof hygieneRuns.$inferInsert>) => db.update(hygieneRuns).set(set).where(eq(hygieneRuns.auditId, auditId));
  const { base, homePath } = await resolveBase(site.url ?? `https://${own[0]}`, own, spaced(delayMs));
  await save({ base, homePath });
  const crawl = await crawlSite({
    base,
    lang: site.lang,
    maxPages: hygieneMaxPages,
    delayMs,
    save: async (page) => {
      await db.insert(hygienePages).values({ auditId, ...page });
    },
  });
  await save({ crawl, baselineAuditId: await pickBaseline(auditId, site.id, base, startedAt, site.trigger) });
  const judged = await judgeHygieneRun(auditId);
  console.log(`[hygiene ${auditId}] 끝: 문제 ${judged?.findings}건`);
}

/** 사이트 진단보다 먼저 줄을 만든다. 진단을 마친 뒤 여기 닿기 전에 worker 가 죽어도 closeInterrupted 가 찾아 닫는다 */
export async function reserveHygiene(auditId: number): Promise<void> {
  if (isOff()) return;
  try {
    await getDb().db.insert(hygieneRuns).values({ auditId }).onConflictDoNothing();
  } catch (err) {
    // 사이트 진단까지 막지 않는다. executeHygiene 이 다시 만든다.
    console.error(`[hygiene ${auditId}] 기록 실패:`, errorText(err));
  }
}

export async function executeHygiene(auditId: number): Promise<void> {
  if (isOff()) return;
  try {
    const { db } = getDb();
    const startedAt = new Date();
    const [run] = await db
      .insert(hygieneRuns)
      .values({ auditId, startedAt })
      .onConflictDoUpdate({ target: hygieneRuns.auditId, set: { startedAt } })
      .returning({ startedAt: hygieneRuns.startedAt });
    try {
      await crawlAndJudge(auditId, run!.startedAt);
    } catch (err) {
      const error = err instanceof HygieneAbort ? err.message : `감사 중단: ${errorText(err)}`.slice(0, 300);
      console.error(`[hygiene ${auditId}] 실패: ${error}`);
      await db.update(hygieneRuns).set({ status: "failed", error, ...finished() }).where(eq(hygieneRuns.auditId, auditId));
    }
  } catch (err) {
    // DB 에 못 남긴 경우다. running 으로 남은 줄은 다음 시작 때 closeInterrupted 가 닫는다.
    console.error(`[hygiene ${auditId}] 기록 실패:`, errorText(err));
  }
  await notifyHygiene(auditId);
}

/** 지난 worker 가 끝내지 못한 감사를 failed 로 닫는다. auditIds 는 위생 감사를 시작하기 전에 끊긴 진단이다. */
export async function closeInterrupted(auditIds: readonly number[]): Promise<void> {
  const { db } = getDb();
  const closed = { status: "failed", error: "worker 재시작으로 중단됨", ...finished() };
  await db.update(hygieneRuns).set(closed).where(eq(hygieneRuns.status, "running"));
  if (auditIds.length && !isOff()) {
    await db.insert(hygieneRuns).values(auditIds.map((auditId) => ({ auditId, ...closed }))).onConflictDoNothing();
  }
}

/** 끝났지만 알림을 보내기 전에 끊긴 감사. 웹훅 없이 끝난 감사는 표시가 없어 들지 않는다 */
export async function unsentNotices(): Promise<number[]> {
  const rows = await getDb()
    .db.select({ id: hygieneRuns.auditId })
    .from(hygieneRuns)
    .where(eq(hygieneRuns.notifyError, NOTICE_PENDING))
    .orderBy(asc(hygieneRuns.auditId));
  return rows.map((r) => r.id);
}
