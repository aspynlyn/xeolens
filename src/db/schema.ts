// 표 구조는 DESIGN.md 6절이 정본이다.
// 외래 키는 CASCADE 없이 둔다. 질문·브랜드는 지우지 않고 active=false 로 끈다.
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";

export const PLATFORMS = ["chatgpt", "gemini", "perplexity", "claude"] as const;
export type Platform = (typeof PLATFORMS)[number];

// 질문이 어디서 왔는지. 사람이 쓴 것, 틀로 만든 것, LLM 이 제안한 것.
export const PROMPT_SOURCES = ["manual", "template", "generated"] as const;

export const RUN_TRIGGERS = ["schedule", "manual"] as const;
// queued: 실행 요청만 들어온 상태. worker 가 하나씩 가져가 running 으로 바꾼다.
export const RUN_STATUSES = ["queued", "running", "ok", "partial", "failed"] as const;

// 자사·경쟁사는 brands 에서 정하므로 여기엔 나머지 유형만 둔다.
export const DOMAIN_TYPES = ["media", "social", "commerce", "other"] as const;

const inList = (column: string, values: readonly string[]) =>
  sql.raw(`${column} in (${values.map((v) => `'${v}'`).join(", ")})`);

const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

// 사이트: 같은 회사라도 도메인·손님이 다른 웹사이트. 브랜드·질문·사이트 진단은 사이트마다 따로 둔다(DESIGN.md 6절).
// 지우지 않고 active=false 로 끈다.
export const sites = pgTable("sites", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  name: text("name").notNull(),
  /** 대표 주소. 질문 추천이 읽고 위생 감사가 시작하는 곳 */
  url: text("url"),
  /** 페이지 언어(html lang 앞부분, 예: ko). 비우면 위생 감사가 lang 이 있는지만 본다 */
  lang: text("lang"),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

const siteId = () => integer("site_id").notNull().references(() => sites.id);

export const brands = pgTable("brands", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  siteId: siteId(),
  name: text("name").notNull(),
  isOwn: boolean("is_own").notNull().default(false),
  aliases: text("aliases").array().notNull().default(sql`'{}'`),
  domains: text("domains").array().notNull().default(sql`'{}'`),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

export const prompts = pgTable(
  "prompts",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    siteId: siteId(),
    text: text("text").notNull(),
    tags: text("tags").array().notNull().default(sql`'{}'`),
    active: boolean("active").notNull().default(true),
    source: text("source").notNull().default("manual"),
    createdAt: createdAt(),
  },
  (t) => [check("prompts_source_check", inList("source", PROMPT_SOURCES)), index("prompts_site_idx").on(t.siteId)],
);

export const runs = pgTable(
  "runs",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    /** 이 사이트 질문만 물었으면 그 사이트, 켜진 사이트 전부면 null */
    siteId: integer("site_id").references(() => sites.id),
    trigger: text("trigger").notNull(),
    status: text("status").notNull().default("queued"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    error: text("error"),
    plannedCalls: integer("planned_calls").notNull().default(0),
    doneCalls: integer("done_calls").notNull().default(0),
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    notifyError: text("notify_error"),
  },
  (t) => [
    check("runs_trigger_check", inList("trigger", RUN_TRIGGERS)),
    check("runs_status_check", inList("status", RUN_STATUSES)),
  ],
);

export const answers = pgTable(
  "answers",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    runId: integer("run_id").notNull().references(() => runs.id),
    promptId: integer("prompt_id").notNull().references(() => prompts.id),
    platform: text("platform").notNull(),
    model: text("model").notNull(),
    sampleNo: integer("sample_no").notNull(),
    // 호출이 실패하면 text 는 null 이고 error 에 이유가 남는다.
    text: text("text"),
    raw: jsonb("raw"),
    error: text("error"),
    latencyMs: integer("latency_ms"),
    createdAt: createdAt(),
  },
  (t) => [
    check("answers_platform_check", inList("platform", PLATFORMS)),
    check("answers_text_or_error_check", sql`${t.text} is not null or ${t.error} is not null`),
    unique("answers_sample_unique").on(t.runId, t.promptId, t.platform, t.sampleNo),
    index("answers_prompt_idx").on(t.promptId),
  ],
);

export const mentions = pgTable(
  "mentions",
  {
    answerId: bigint("answer_id", { mode: "number" }).notNull().references(() => answers.id),
    brandId: integer("brand_id").notNull().references(() => brands.id),
    firstOffset: integer("first_offset").notNull(),
    rank: integer("rank").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.answerId, t.brandId] }),
    index("mentions_brand_idx").on(t.brandId),
  ],
);

export const citations = pgTable(
  "citations",
  {
    answerId: bigint("answer_id", { mode: "number" }).notNull().references(() => answers.id),
    position: integer("position").notNull(),
    url: text("url").notNull(),
    domain: text("domain").notNull(),
    title: text("title"),
  },
  (t) => [
    primaryKey({ columns: [t.answerId, t.position] }),
    index("citations_domain_idx").on(t.domain),
  ],
);

export const domainLabels = pgTable(
  "domain_labels",
  {
    domain: text("domain").primaryKey(),
    type: text("type").notNull(),
  },
  () => [check("domain_labels_type_check", inList("type", DOMAIN_TYPES))],
);

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  encrypted: boolean("encrypted").notNull().default(false),
});

// 사이트 진단(DESIGN.md 4-2절). 자사 도메인 페이지를 읽어 AI 검색이 읽고 인용할 수 있는지 규칙으로 본다.
// 페이지에서 뽑은 사실(facts)과 판정(audit_findings)을 나눠 둬서, 규칙이 바뀌면 다시 읽지 않고 재판정한다.
export const AUDIT_STATUSES = RUN_STATUSES;
export const FINDING_RESULTS = ["pass", "warn", "fail", "info"] as const;
export type FindingResult = (typeof FINDING_RESULTS)[number];

export const siteAudits = pgTable(
  "site_audits",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    siteId: siteId(),
    trigger: text("trigger").notNull(),
    status: text("status").notNull().default("queued"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    error: text("error"),
    /** 판정 규칙 판. 규칙을 바꾸면 올리고 재판정한다 */
    rulesVersion: integer("rules_version").notNull().default(0),
    /** 사이트 단위 사실(robots.txt, llms.txt, 사이트맵). 호스트별 */
    siteFacts: jsonb("site_facts"),
    plannedPages: integer("planned_pages").notNull().default(0),
    donePages: integer("done_pages").notNull().default(0),
  },
  () => [
    check("site_audits_trigger_check", inList("trigger", RUN_TRIGGERS)),
    check("site_audits_status_check", inList("status", AUDIT_STATUSES)),
  ],
);

export const auditPages = pgTable(
  "audit_pages",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    auditId: integer("audit_id").notNull().references(() => siteAudits.id),
    url: text("url").notNull(),
    finalUrl: text("final_url"),
    statusCode: integer("status_code"),
    /** 못 읽었으면 이유. facts 는 null */
    error: text("error"),
    facts: jsonb("facts"),
    /** 이 페이지가 AI 답변에 인용된 적이 있어 먼저 읽었는지 */
    cited: boolean("cited").notNull().default(false),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("audit_pages_url_unique").on(t.auditId, t.url)],
);

export const auditFindings = pgTable(
  "audit_findings",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    auditId: integer("audit_id").notNull().references(() => siteAudits.id),
    /** 사이트 단위 검사면 null */
    pageId: integer("page_id").references(() => auditPages.id),
    /** 사이트 단위 검사의 호스트 */
    host: text("host").notNull(),
    check: text("check").notNull(),
    result: text("result").notNull(),
    detail: jsonb("detail"),
  },
  (t) => [
    check("audit_findings_result_check", inList("result", FINDING_RESULTS)),
    index("audit_findings_audit_idx").on(t.auditId, t.check),
  ],
);

export const HYGIENE_STATUSES = ["running", "ok", "partial", "failed"] as const;
export const HYGIENE_STATES = ["new", "open", "carried", "resolved", "suppressed", "newly_suppressed"] as const;

// 위생 감사(DESIGN.md 4-4절). 사이트 진단 한 번에 한 줄. GEO·SEO 판정과 표를 나눠 통과율이 섞이지 않게 한다.
export const hygieneRuns = pgTable(
  "hygiene_runs",
  {
    auditId: integer("audit_id").primaryKey().references(() => siteAudits.id),
    status: text("status").notNull().default("running"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    error: text("error"),
    /** 감사한 주소(origin). 달라지면 비교하지 않는다 */
    base: text("base"),
    homePath: text("home_path"),
    /** 비교한 지난 감사. 다시 판정해도 같은 결과가 나오게 남긴다 */
    baselineAuditId: integer("baseline_audit_id").references(() => siteAudits.id),
    rulesVersion: integer("rules_version").notNull().default(0),
    /** 크롤 단위 사실(HygieneCrawl) */
    crawl: jsonb("crawl"),
    /** 판정 요약(HygieneSummary). 실패한 감사는 null */
    summary: jsonb("summary"),
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    notifyError: text("notify_error"),
  },
  () => [check("hygiene_runs_status_check", inList("status", HYGIENE_STATUSES))],
);

export const hygienePages = pgTable(
  "hygiene_pages",
  {
    auditId: integer("audit_id").notNull().references(() => siteAudits.id),
    /** 비교 키. 끝 슬래시를 뗀 경로(쿼리는 ?page=N 만) */
    path: text("path").notNull(),
    /** 실제로 요청한 주소 */
    url: text("url").notNull(),
    /** 1 = 사이트맵, 2 = 사이트맵에 없는 내부 링크 대상 */
    pass: integer("pass").notNull(),
    lastmod: text("lastmod"),
    statusCode: integer("status_code"),
    redirectUrl: text("redirect_url"),
    /** 응답을 못 받았으면 이유. 429 도 여기 남는다 */
    error: text("error"),
    skippedByRobots: boolean("skipped_by_robots").notNull().default(false),
    facts: jsonb("facts"),
  },
  (t) => [primaryKey({ columns: [t.auditId, t.path] })],
);

export const hygieneFindings = pgTable(
  "hygiene_findings",
  {
    auditId: integer("audit_id").notNull().references(() => siteAudits.id),
    rule: text("rule").notNull(),
    /** 페이지 경로, 사이트 단위면 @site */
    scope: text("scope").notNull(),
    template: text("template").notNull(),
    state: text("state").notNull(),
    detail: text("detail"),
  },
  (t) => [
    primaryKey({ columns: [t.auditId, t.rule, t.scope] }),
    check("hygiene_findings_state_check", inList("state", HYGIENE_STATES)),
  ],
);

// 지우지 않고 active=false 로 끈다.
export const hygieneExceptions = pgTable("hygiene_exceptions", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  siteId: siteId(),
  /** 규칙 id 또는 * */
  rule: text("rule").notNull(),
  path: text("path").notNull(),
  reason: text("reason").notNull(),
  /** 이 날까지 적용(포함) */
  until: date("until"),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});
