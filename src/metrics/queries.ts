// 지표 조회. 뷰(v_answer_flags, v_mentions, v_citations)만 읽는다. API 와 화면이 같이 쓴다.
// 통합 값은 플랫폼별 값의 평균이 아니라 모든 답변을 합쳐 계산한다. 모든 조회는 필터의 사이트 안에서만 센다.
import type { Platform } from "../db/schema";
import { getDb } from "../db/client";
import { previousPeriod, toDay, type Filter } from "./filter";
import { exposureChanges, ratio, toBrandRows, urlShifts, type BrandCell, type ExposureCount, type UrlCount } from "./compare";
import { isLowSample } from "./sample";
import type {
  AnswerDetail,
  BrandRow,
  CitationsReport,
  Metrics,
  Overview,
  Period,
  PromptDetail,
  PromptRow,
  RunRow,
  Sample,
  TagRow,
  TagsReport,
} from "./types";

type Sql = ReturnType<typeof getDb>["sql"];

/** 날짜 열은 drizzle 설정 때문에 문자열로 온다. */
const asDate = (v: Date | string) => (v instanceof Date ? v : new Date(v));

function where(sql: Sql, f: Filter, alias = "") {
  const col = (c: string) => sql.unsafe(alias ? `${alias}.${c}` : c);
  // drizzle 이 드라이버의 날짜 변환을 끄므로 ISO 문자열로 넘기고 형을 붙인다.
  return sql`${col("site_id")} = ${f.siteId} and ${col("created_at")} >= ${f.from.toISOString()}::timestamptz and ${col("created_at")} < ${f.to.toISOString()}::timestamptz
    ${f.platform ? sql`and ${col("platform")} = ${f.platform}` : sql``}`;
}

export function periodOf(f: Filter): Period {
  return { siteId: f.siteId, from: toDay(f.from), to: toDay(new Date(f.to.getTime() - 1)), platform: f.platform };
}

type Agg = {
  answers: number;
  failed: number;
  exposed: number;
  own_mentions: number;
  all_mentions: number;
  rank_sum: number;
  citations: number;
  own_citations: number;
};

// v_answer_flags 를 묶을 때 쓰는 집계 열. 비율은 밖에서 나눈다.
const AGG_COLUMNS = `
  count(*) filter (where ok)::int as answers,
  count(*) filter (where not ok)::int as failed,
  count(*) filter (where ok and own_mentioned)::int as exposed,
  coalesce(sum(own_mentions) filter (where ok), 0)::int as own_mentions,
  coalesce(sum(all_mentions) filter (where ok), 0)::int as all_mentions,
  coalesce(sum(own_rank) filter (where ok), 0)::float8 as rank_sum,
  coalesce(sum(citations) filter (where ok), 0)::int as citations,
  coalesce(sum(own_citations) filter (where ok), 0)::int as own_citations`;

function toMetrics(r: Agg): Metrics {
  return {
    exposure: ratio(r.exposed, r.answers),
    mentionShare: ratio(r.own_mentions, r.all_mentions),
    avgRank: ratio(r.rank_sum, r.exposed),
    ownCitationShare: ratio(r.own_citations, r.citations),
  };
}

const toSample = (r: Agg): Sample => ({ answers: r.answers, failed: r.failed, lowSample: isLowSample(r.answers) });

const EMPTY: Agg = {
  answers: 0,
  failed: 0,
  exposed: 0,
  own_mentions: 0,
  all_mentions: 0,
  rank_sum: 0,
  citations: 0,
  own_citations: 0,
};

/** 사이트의 켜진 브랜드 x 플랫폼별 언급. 한 답변에서 브랜드 언급은 한 줄이다(mentions 의 키). */
function brandCells(f: Filter) {
  const { sql } = getDb();
  return sql<BrandCell[]>`
    select b.id, b.name, b.is_own, m.platform, count(m.answer_id)::int as mentions, coalesce(sum(m.rank), 0)::float8 as rank_sum
    from brands b left join v_mentions m on m.brand_id = b.id and ${where(sql, f, "m")}
    where b.active and b.site_id = ${f.siteId} group by b.id, b.name, b.is_own, m.platform`;
}

function platformAgg(f: Filter) {
  const { sql } = getDb();
  return sql<(Agg & { platform: Platform })[]>`
    select platform, ${sql.unsafe(AGG_COLUMNS)} from v_answer_flags
    where ${where(sql, f)} group by platform order by platform`;
}

/** 질문별 우리 브랜드 노출(기간 비교용). 답변이 있는 질문만 온다. */
function promptExposure(f: Filter) {
  const { sql } = getDb();
  return sql<ExposureCount[]>`
    select p.id::text as id, p.text as label, count(*) filter (where v.ok)::int as answers,
      count(*) filter (where v.ok and v.own_mentioned)::int as exposed
    from v_answer_flags v join prompts p on p.id = v.prompt_id
    where ${where(sql, f, "v")} group by p.id, p.text`;
}

/** 실행 하나의 지표를 사이트별로. 답변이 없는 사이트는 오지 않는다. */
export async function getRunMetrics(runId: number): Promise<{ siteId: number; sample: Sample; metrics: Metrics }[]> {
  const { sql } = getDb();
  const rows = await sql<(Agg & { site_id: number })[]>`
    select site_id, ${sql.unsafe(AGG_COLUMNS)} from v_answer_flags where run_id = ${runId} group by site_id order by site_id`;
  return rows.map((r) => ({ siteId: r.site_id, sample: toSample(r), metrics: toMetrics(r) }));
}

async function aggregate(f: Filter): Promise<Agg> {
  const { sql } = getDb();
  const [row] = await sql<Agg[]>`select ${sql.unsafe(AGG_COLUMNS)} from v_answer_flags where ${where(sql, f)}`;
  return row ?? EMPTY;
}

export async function getOverview(f: Filter): Promise<Overview> {
  const { sql } = getDb();
  const prev = previousPeriod(f);
  const [cur, before, platforms, prevPlatforms, trend, brandNow, brandBefore, promptsNow, promptsBefore] = await Promise.all([
    aggregate(f),
    aggregate(prev),
    platformAgg(f),
    platformAgg(prev),
    sql<{ week_start: Date | string; answers: number; exposed: number }[]>`
      select date_trunc('week', created_at) as week_start,
        count(*) filter (where ok)::int as answers,
        count(*) filter (where ok and own_mentioned)::int as exposed
      from v_answer_flags
      where ${where(sql, { ...f, from: new Date(Math.min(f.from.getTime(), f.to.getTime() - 84 * 86_400_000)) })}
      group by 1 order by 1`,
    brandCells(f),
    brandCells(prev),
    promptExposure(f),
    promptExposure(prev),
  ]);
  const brands = toBrandRows(brandNow, { answers: cur.answers, allMentions: cur.all_mentions }, platforms);
  const brandsBefore = toBrandRows(brandBefore, { answers: before.answers, allMentions: before.all_mentions }, []);
  const platformCount = (rows: (Agg & { platform: Platform })[]): ExposureCount[] =>
    rows.map((r) => ({ id: r.platform, label: r.platform, answers: r.answers, exposed: r.exposed }));
  const brandCount = (rows: BrandRow[], answers: number): ExposureCount[] =>
    rows.map((b) => ({ id: String(b.id), label: b.name, answers, exposed: b.mentions }));
  return {
    period: periodOf(f),
    sample: toSample(cur),
    metrics: toMetrics(cur),
    previous: { period: periodOf(prev), sample: toSample(before), metrics: toMetrics(before) },
    byPlatform: platforms.map((p) => ({ platform: p.platform, sample: toSample(p), metrics: toMetrics(p) })),
    trend: trend.map((t) => ({ weekStart: toDay(asDate(t.week_start)), answers: t.answers, exposure: ratio(t.exposed, t.answers) })),
    brands,
    changes: {
      prompts: exposureChanges(promptsNow, promptsBefore),
      platforms: exposureChanges(platformCount(platforms), platformCount(prevPlatforms)),
      brands: exposureChanges(brandCount(brands, cur.answers), brandCount(brandsBefore, before.answers)),
    },
  };
}

export async function getPromptRows(f: Filter, onlyId?: number): Promise<PromptRow[]> {
  const { sql } = getDb();
  const idCond = onlyId === undefined ? sql`` : sql`and p.id = ${onlyId}`;
  const [prompts, perPlatform, tops] = await Promise.all([
    sql<(Agg & { id: number; text: string; tags: string[]; active: boolean })[]>`
      select p.id, p.text, p.tags, p.active, ${sql.unsafe(AGG_COLUMNS)}
      from prompts p left join v_answer_flags v on v.prompt_id = p.id and ${where(sql, f, "v")}
      where p.site_id = ${f.siteId} ${idCond}
      group by p.id order by p.active desc, p.id`,
    sql<{ prompt_id: number; platform: Platform; answers: number; exposed: number }[]>`
      select prompt_id, platform, count(*) filter (where ok)::int as answers,
        count(*) filter (where ok and own_mentioned)::int as exposed
      from v_answer_flags where ${where(sql, f)} group by 1, 2 order by 1, 2`,
    sql<{ prompt_id: number; brand_id: number; brand_name: string; is_own: boolean; mentions: number }[]>`
      select distinct on (prompt_id) prompt_id, brand_id, brand_name, is_own, count(*)::int as mentions
      from v_mentions where ${where(sql, f)}
      group by prompt_id, brand_id, brand_name, is_own
      order by prompt_id, count(*) desc, min(first_offset), brand_id`,
  ]);
  return prompts.map((p) => ({
    id: p.id,
    text: p.text,
    tags: p.tags,
    active: p.active,
    sample: toSample(p),
    exposure: ratio(p.exposed, p.answers),
    citations: p.citations,
    byPlatform: perPlatform
      .filter((x) => x.prompt_id === p.id)
      .map((x) => ({ platform: x.platform, answers: x.answers, exposure: ratio(x.exposed, x.answers) })),
    topBrand: (() => {
      const t = tops.find((x) => x.prompt_id === p.id);
      return t ? { id: t.brand_id, name: t.brand_name, isOwn: t.is_own, mentions: t.mentions } : null;
    })(),
  }));
}

export async function getPromptDetail(id: number, f: Filter): Promise<PromptDetail | null> {
  const { sql } = getDb();
  const [prompt] = await getPromptRows(f, id);
  if (!prompt) return null;
  const [answers, mentions, citations] = await Promise.all([
    sql<
      {
        id: number;
        run_id: number;
        platform: Platform;
        model: string;
        sample_no: number;
        created_at: Date | string;
        text: string | null;
        error: string | null;
      }[]
    >`
      select a.id, a.run_id, a.platform, a.model, a.sample_no, a.created_at, a.text, a.error
      from answers a join v_answer_flags v on v.answer_id = a.id
      where a.prompt_id = ${id} and ${where(sql, f, "v")}
      order by a.created_at desc, a.platform, a.sample_no limit 200`,
    sql<{ answer_id: number; brand_id: number; brand_name: string; is_own: boolean; rank: number }[]>`
      select answer_id, brand_id, brand_name, is_own, rank from v_mentions
      where prompt_id = ${id} and ${where(sql, f)} order by answer_id, rank`,
    sql<{ answer_id: number; position: number; url: string; domain: string; title: string | null; domain_type: string }[]>`
      select answer_id, position, url, domain, title, domain_type from v_citations
      where prompt_id = ${id} and ${where(sql, f)} order by answer_id, position`,
  ]);
  return {
    prompt,
    answers: answers.map(
      (a): AnswerDetail => ({
        id: Number(a.id),
        runId: a.run_id,
        platform: a.platform,
        model: a.model,
        sampleNo: a.sample_no,
        createdAt: asDate(a.created_at).toISOString(),
        text: a.text,
        error: a.error,
        mentions: mentions
          .filter((m) => Number(m.answer_id) === Number(a.id))
          .map((m) => ({ brandId: m.brand_id, brandName: m.brand_name, isOwn: m.is_own, rank: m.rank })),
        citations: citations
          .filter((c) => Number(c.answer_id) === Number(a.id))
          .map((c) => ({ position: c.position, url: c.url, domain: c.domain, title: c.title, type: c.domain_type })),
      }),
    ),
  };
}

/** URL 별 인용 수. 도메인이 같으면 유형도 같으므로 함께 묶는다. */
function urlCounts(f: Filter) {
  const { sql } = getDb();
  return sql<UrlCount[]>`
    select url, domain, domain_type as type, count(*)::int as citations
    from v_citations where ${where(sql, f)} group by url, domain, domain_type`;
}

export async function getCitationsReport(f: Filter): Promise<CitationsReport> {
  const { sql } = getDb();
  const prev = previousPeriod(f);
  const [domains, compOnly, urlsNow, urlsBefore] = await Promise.all([
    sql<{ domain: string; domain_type: string; brand_id: number | null; citations: number; answers: number }[]>`
      select domain, domain_type, brand_id, count(*)::int as citations, count(distinct answer_id)::int as answers
      from v_citations where ${where(sql, f)}
      group by 1, 2, 3 order by citations desc, domain limit 200`,
    sql<{ id: number; text: string; competitor_citations: number }[]>`
      select p.id, p.text, sum(v.competitor_citations)::int as competitor_citations
      from v_answer_flags v join prompts p on p.id = v.prompt_id
      where v.ok and ${where(sql, f, "v")}
      group by p.id, p.text
      having sum(v.competitor_citations) > 0 and sum(v.own_citations) = 0
      order by competitor_citations desc, p.id`,
    urlCounts(f),
    urlCounts(prev),
  ]);
  const total = domains.reduce((s, d) => s + d.citations, 0);
  const byTypeMap = new Map<string, number>();
  for (const d of domains) byTypeMap.set(d.domain_type, (byTypeMap.get(d.domain_type) ?? 0) + d.citations);
  return {
    period: periodOf(f),
    totalCitations: total,
    domains: domains.map((d) => ({
      domain: d.domain,
      type: d.domain_type,
      brandId: d.brand_id,
      citations: d.citations,
      answers: d.answers,
    })),
    byType: [...byTypeMap.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([type, citations]) => ({ type, citations, share: total ? citations / total : 0 })),
    competitorOnlyPrompts: compOnly.map((c) => ({ id: c.id, text: c.text, competitorCitations: c.competitor_citations })),
    urlShifts: { previousPeriod: periodOf(prev), ...urlShifts(urlsNow, urlsBefore) },
  };
}

export function quadrantOf(
  exposure: number | null,
  citeShare: number | null,
  base: { exposure: number | null; ownCitationShare: number | null },
): TagRow["quadrant"] {
  if (exposure === null || citeShare === null || base.exposure === null || base.ownCitationShare === null) return null;
  const hiE = exposure >= base.exposure;
  const hiC = citeShare >= base.ownCitationShare;
  if (hiE && hiC) return "strong";
  if (hiE) return "mentioned_not_cited";
  if (hiC) return "cited_not_mentioned";
  return "weak";
}

export async function getTagsReport(f: Filter): Promise<TagsReport> {
  const { sql } = getDb();
  const [all, rows] = await Promise.all([
    aggregate(f),
    sql<(Agg & { tag: string; prompts: number })[]>`
      select t.tag, count(distinct p.id)::int as prompts, ${sql.unsafe(AGG_COLUMNS)}
      from prompts p cross join unnest(p.tags) as t(tag)
      left join v_answer_flags v on v.prompt_id = p.id and ${where(sql, f, "v")}
      where p.site_id = ${f.siteId}
      group by t.tag order by t.tag`,
  ]);
  const base = toMetrics(all);
  const baseline = { exposure: base.exposure, ownCitationShare: base.ownCitationShare };
  return {
    period: periodOf(f),
    baseline,
    tags: rows.map((r) => {
      const m = toMetrics(r);
      return {
        tag: r.tag,
        prompts: r.prompts,
        sample: toSample(r),
        exposure: m.exposure,
        ownCitationShare: m.ownCitationShare,
        quadrant: quadrantOf(m.exposure, m.ownCitationShare, baseline),
      };
    }),
  };
}

/** siteId 를 주면 그 사이트만 물은 실행과 전체 사이트 실행. */
export async function getRuns(limit = 50, siteId?: number): Promise<RunRow[]> {
  const { sql } = getDb();
  const rows = await sql<
    {
      id: number;
      site_id: number | null;
      trigger: RunRow["trigger"];
      status: RunRow["status"];
      started_at: Date | string;
      finished_at: Date | string | null;
      planned_calls: number;
      done_calls: number;
      error: string | null;
      notified_at: Date | string | null;
      notify_error: string | null;
    }[]
  >`select id, site_id, trigger, status, started_at, finished_at, planned_calls, done_calls, error, notified_at, notify_error
    from runs ${siteId === undefined ? sql`` : sql`where site_id is null or site_id = ${siteId}`}
    order by id desc limit ${limit}`;
  return rows.map((r) => ({
    id: r.id,
    siteId: r.site_id,
    trigger: r.trigger,
    status: r.status,
    startedAt: asDate(r.started_at).toISOString(),
    finishedAt: r.finished_at ? asDate(r.finished_at).toISOString() : null,
    plannedCalls: r.planned_calls,
    doneCalls: r.done_calls,
    error: r.error,
    notifiedAt: r.notified_at ? asDate(r.notified_at).toISOString() : null,
    notifyError: r.notify_error,
  }));
}
