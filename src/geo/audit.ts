// 사이트 진단 한 번: 자사 도메인 페이지를 읽어 사실을 저장하고 판정한다. DESIGN.md 4-2절.
// - 자사 브랜드 도메인(하위 도메인 포함) 안에서만 읽는다. 다른 사이트로 넘어가면 그 페이지는 읽지 않는다.
// - AI 답변에 인용된 자사 페이지를 먼저, 그다음 첫 페이지, 사이트맵, 링크 순으로 AUDIT_MAX_PAGES 까지.
// - 한 번에 하나씩, AUDIT_DELAY_MS 간격으로 읽는다. robots.txt 가 이 도구를 막은 페이지는 읽지 않는다.
// - 못 읽은 페이지는 실패로 남긴다. 빠진 값을 채우지 않는다.
import { and, count, desc, eq, sql } from "drizzle-orm";
import { getDb } from "../db/client";
import { answers, auditFindings, auditPages, brands, citations, prompts, siteAudits } from "../db/schema";
import { domainMatches, domainOf, normalizeDomain } from "../judge/domains";
import { judgePage, judgeSeo, judgeSite, RULES_VERSION, type AuditPageInput, type SiteFacts } from "./checks";
import { extractPageFacts, parseSitemap, type PageFacts } from "./extract";
import { fetchText } from "./fetch";
import { isAllowed, parseRobots, SELF_AGENT, type RobotsFetch } from "./robots";

const PAGE_MAX_BYTES = 2_000_000;
const SMALL_MAX_BYTES = 500_000;
const MAX_CHILD_SITEMAPS = 5;
const SKIP_EXT = /\.(pdf|jpe?g|png|gif|webp|avif|svg|ico|css|js|mjs|json|xml|txt|zip|gz|mp4|webm|mp3|woff2?|ttf)$/i;

function positive(raw: string | undefined, fallback: number, max: number, allowZero = false): number {
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < (allowZero ? 0 : 1) || n > max) throw new Error(`설정 값이 올바르지 않습니다: ${raw}`);
  return n;
}

export function auditLimits(env = process.env) {
  return {
    maxPages: positive(env.AUDIT_MAX_PAGES, 50, 1000),
    delayMs: positive(env.AUDIT_DELAY_MS, 500, 60_000, true),
    // 읽을 때 검사한다. 이 값이 틀려도 먼저 도는 사이트 진단까지 실패하지 않게.
    get hygieneMaxPages() {
      return positive(env.AUDIT_HYGIENE_MAX_PAGES, 2000, 50_000, true);
    },
  };
}

/** 사이트의 자사 브랜드 도메인. */
export async function loadOwnDomains(siteId: number): Promise<string[]> {
  const { db } = getDb();
  const rows = await db
    .select({ domains: brands.domains })
    .from(brands)
    .where(and(eq(brands.siteId, siteId), eq(brands.isOwn, true), eq(brands.active, true)))
    // 첫 도메인이 위생 감사의 시작 주소가 되므로, 브랜드를 고쳐도 순서가 바뀌지 않게 한다.
    .orderBy(brands.id);
  return [...new Set(rows.flatMap((r) => r.domains.map(normalizeDomain)).filter(Boolean))];
}

export const isOwn = (own: readonly string[], url: string) => {
  const d = domainOf(url);
  return d !== null && own.some((base) => domainMatches(d, base));
};

/** 쿼리는 두고 # 만 뗀다. http(s) 가 아니면 null */
function normalizeUrl(raw: string, base?: string): string | null {
  try {
    const u = new URL(raw, base);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    u.hash = "";
    return u.toString();
  } catch {
    return null;
  }
}

export async function fetchRobots(origin: string): Promise<RobotsFetch> {
  const r = await fetchText(`${origin}/robots.txt`, "text/plain", SMALL_MAX_BYTES);
  if (r.status === 200 && r.body !== null) return { kind: "ok", body: r.body };
  if (r.status !== null && r.status >= 400 && r.status < 500) return { kind: "missing", status: r.status };
  return { kind: "unreachable", status: r.status, error: r.error ?? undefined };
}

async function loadSite(origin: string): Promise<SiteFacts> {
  const robots = await fetchRobots(origin);
  const l = await fetchText(`${origin}/llms.txt`, "text/plain", 1000);
  const llmsTxt =
    l.status === 200 ? !l.contentType?.includes("html") : l.status !== null && l.status >= 400 && l.status < 500 ? false : null;
  return { host: new URL(origin).hostname, origin, robots, llmsTxt };
}

async function sitemapUrls(site: SiteFacts, own: readonly string[], limit: number): Promise<string[]> {
  const declared = site.robots.kind === "ok" ? parseRobots(site.robots.body).sitemaps : [];
  const queue = (declared.length ? declared : [`${site.origin}/sitemap.xml`]).filter((u) => isOwn(own, u));
  const out: string[] = [];
  let children = 0;
  while (queue.length && out.length < limit) {
    const r = await fetchText(queue.shift()!, "application/xml,text/xml", PAGE_MAX_BYTES);
    if (r.status !== 200 || !r.body) continue;
    const { kind, locs } = parseSitemap(r.body);
    if (kind === "index") {
      for (const loc of locs) if (children++ < MAX_CHILD_SITEMAPS && isOwn(own, loc)) queue.push(loc);
    } else {
      for (const loc of locs) if (isOwn(own, loc)) out.push(loc);
    }
  }
  return out.slice(0, limit);
}

/** 이 사이트 질문의 AI 답변에 인용된 자사 페이지. 많이 인용된 순 */
async function citedOwnUrls(siteId: number, own: readonly string[], limit: number): Promise<string[]> {
  const { db } = getDb();
  const rows = await db
    .select({ url: citations.url, n: count() })
    .from(citations)
    .innerJoin(answers, eq(answers.id, citations.answerId))
    .innerJoin(prompts, eq(prompts.id, answers.promptId))
    .where(eq(prompts.siteId, siteId))
    .groupBy(citations.url)
    .orderBy(desc(count()))
    .limit(2000);
  const out: string[] = [];
  for (const r of rows) {
    const u = normalizeUrl(r.url);
    if (u && isOwn(own, u) && !out.includes(u)) out.push(u);
    if (out.length >= limit) break;
  }
  return out;
}

type StoredFacts = PageFacts | { skipped: "robots" };

function toInput(row: { url: string; finalUrl: string | null; statusCode: number | null; error: string | null; facts: unknown }): AuditPageInput {
  const facts = row.facts as StoredFacts | null;
  const skipped = !!facts && "skipped" in facts;
  return {
    url: row.url,
    finalUrl: row.finalUrl,
    statusCode: row.statusCode,
    error: row.error,
    skippedByRobots: skipped,
    facts: skipped ? null : (facts as PageFacts | null),
  };
}

const originOf = (url: string) => new URL(url).origin;

/** 저장된 사실로 판정을 (다시) 만든다. 규칙이 바뀌었을 때도 이것만 부르면 된다. */
export async function judgeAudit(auditId: number): Promise<{ findings: number }> {
  const { db } = getDb();
  const [audit] = await db.select({ siteFacts: siteAudits.siteFacts }).from(siteAudits).where(eq(siteAudits.id, auditId));
  const sites = ((audit?.siteFacts as { sites?: SiteFacts[] } | null)?.sites ?? []) as SiteFacts[];
  const byOrigin = new Map(sites.map((s) => [s.origin, s]));
  const pages = await db.select().from(auditPages).where(eq(auditPages.auditId, auditId));

  const rows: (typeof auditFindings.$inferInsert)[] = [];
  for (const s of sites) for (const f of judgeSite(s)) rows.push({ auditId, pageId: null, host: s.host, ...f });
  const inputs = pages.map(toInput);
  const seo = judgeSeo(inputs);
  for (const [i, p] of pages.entries()) {
    const input = inputs[i]!;
    const site = byOrigin.get(originOf(input.finalUrl ?? input.url));
    if (!site) continue; // 사이트 사실이 없으면 판정하지 않는다(실행 중단 등)
    for (const f of [...judgePage(input, site), ...seo[i]!]) rows.push({ auditId, pageId: p.id, host: site.host, ...f });
  }
  await db.transaction(async (tx) => {
    await tx.delete(auditFindings).where(eq(auditFindings.auditId, auditId));
    for (let i = 0; i < rows.length; i += 500) await tx.insert(auditFindings).values(rows.slice(i, i + 500));
    await tx.update(siteAudits).set({ rulesVersion: RULES_VERSION }).where(eq(siteAudits.id, auditId));
  });
  return { findings: rows.length };
}

async function finish(auditId: number, status: "ok" | "partial" | "failed", error: string | null) {
  const { db } = getDb();
  await db.update(siteAudits).set({ status, error, finishedAt: new Date() }).where(eq(siteAudits.id, auditId));
  console.log(`[audit ${auditId}] 끝: ${status}${error ? ` (${error})` : ""}`);
}

export async function executeAudit(auditId: number): Promise<void> {
  try {
    await executeAuditInner(auditId);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await finish(auditId, "failed", `진단 중단: ${msg.slice(0, 500)}`);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function executeAuditInner(auditId: number) {
  const { db } = getDb();
  const { maxPages, delayMs } = auditLimits();
  const [audit] = await db.select({ siteId: siteAudits.siteId }).from(siteAudits).where(eq(siteAudits.id, auditId));
  if (!audit) return finish(auditId, "failed", "진단 요청을 찾지 못했습니다.");
  const own = await loadOwnDomains(audit.siteId);
  if (own.length === 0) return finish(auditId, "failed", "이 사이트의 자사 브랜드에 도메인이 없습니다.");

  const sites = new Map<string, SiteFacts>();
  const site = async (origin: string) => {
    let s = sites.get(origin);
    if (!s) {
      s = await loadSite(origin);
      sites.set(origin, s);
      await sleep(delayMs);
    }
    return s;
  };

  // 읽을 순서: 인용된 페이지 → 첫 페이지 → 사이트맵 → 읽으며 찾은 링크
  const cited = new Set(await citedOwnUrls(audit.siteId, own, Math.ceil(maxPages / 2)));
  const queue: string[] = [...cited];
  // 첫 페이지가 루트가 아니거나(예: /ko/) 포트가 다르면 AUDIT_START_URLS 로 준다. 자사 도메인이어야 한다.
  const start = (process.env.AUDIT_START_URLS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  for (const u of start) if (!isOwn(own, u)) return finish(auditId, "failed", `AUDIT_START_URLS 가 자사 도메인이 아닙니다: ${u}`);
  queue.push(...(start.length ? start : own.map((d) => `https://${d}/`)));
  const sitemapQueued = new Set<string>();

  const seen = new Set<string>();
  /** 실제로 읽어 저장한 최종 주소. 리다이렉트로 같은 페이지에 닿으면 한 번만 남긴다 */
  const stored = new Set<string>();
  const notes: string[] = [];
  let fetched = 0;
  let saved = 0;
  let networkErrors = 0;

  await db.update(siteAudits).set({ plannedPages: maxPages }).where(eq(siteAudits.id, auditId));

  while (queue.length && seen.size < maxPages) {
    const url = normalizeUrl(queue.shift()!);
    if (!url || seen.has(url) || SKIP_EXT.test(new URL(url).pathname) || !isOwn(own, url)) continue;
    seen.add(url);

    const s = await site(originOf(url));
    if (!sitemapQueued.has(s.origin)) {
      sitemapQueued.add(s.origin);
      queue.push(...(await sitemapUrls(s, own, maxPages * 3)));
    }

    const u = new URL(url);
    let row: typeof auditPages.$inferInsert;
    if (s.robots.kind === "unreachable" && s.robots.status === null) {
      // 사이트에 아예 연결하지 못했다. robots 로 막힌 것과 구분해 연결 실패로 남긴다.
      networkErrors++;
      row = { auditId, url, finalUrl: null, statusCode: null, error: `사이트 연결 실패: ${s.robots.error ?? "알 수 없음"}`, facts: null, cited: cited.has(url) };
    } else if (!isAllowed(s.robots, SELF_AGENT, u.pathname + u.search)) {
      row = { auditId, url, finalUrl: null, statusCode: null, error: null, facts: { skipped: "robots" }, cited: cited.has(url) };
    } else {
      const r = await fetchText(url, "text/html,application/xhtml+xml", PAGE_MAX_BYTES);
      await sleep(delayMs);
      let error = r.error;
      let facts: PageFacts | null = null;
      if (r.error) networkErrors++;
      else if (r.finalUrl && !isOwn(own, r.finalUrl)) error = "자사 도메인 밖으로 넘어감";
      else if (r.status === 200) {
        const finalUrl = normalizeUrl(r.finalUrl ?? url) ?? url;
        if (stored.has(finalUrl)) continue; // 리다이렉트로 이미 본 페이지에 닿음
        const isHtml = !!r.contentType?.includes("html");
        facts = extractPageFacts(finalUrl, isHtml ? (r.body ?? "") : "", { contentType: r.contentType, xRobotsTag: r.xRobotsTag });
        fetched++;
        if (isHtml) queue.push(...facts.links);
        // 처음 보는 사이트(리다이렉트로 www 등에 닿음)의 robots 도 읽어 둔다.
        await site(originOf(finalUrl));
        seen.add(finalUrl);
        stored.add(finalUrl);
      }
      row = { auditId, url, finalUrl: r.finalUrl, statusCode: r.status, error, facts, cited: cited.has(url) };
    }
    await db.insert(auditPages).values(row).onConflictDoNothing();
    saved++;
    await db
      .update(siteAudits)
      .set({ donePages: sql`${siteAudits.donePages} + 1` })
      .where(eq(siteAudits.id, auditId));
  }

  await db
    .update(siteAudits)
    .set({ siteFacts: { sites: [...sites.values()] } })
    .where(eq(siteAudits.id, auditId));
  const { findings } = await judgeAudit(auditId);
  console.log(`[audit ${auditId}] 페이지 ${saved}개, 판정 ${findings}건`);

  if (fetched === 0) return finish(auditId, "failed", "읽은 페이지가 없습니다.");
  if (networkErrors) notes.push(`연결 실패 ${networkErrors}건`);
  return finish(auditId, networkErrors ? "partial" : "ok", notes.length ? notes.join(" · ") : null);
}
