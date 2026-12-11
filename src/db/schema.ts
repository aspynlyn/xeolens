// 표 구조는 DESIGN.md 6절이 정본이다.
// 외래 키는 CASCADE 없이 둔다. 질문·브랜드는 지우지 않고 active=false 로 끈다.
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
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

// 사이트: 같은 회사라도 도메인·손님이 다른 웹사이트. 브랜드·질문·GEO 진단은 사이트마다 따로 둔다(DESIGN.md 6절).
// 지우지 않고 active=false 로 끈다.
export const sites = pgTable("sites", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  name: text("name").notNull(),
  /** 대표 주소. 질문 추천이 읽는 곳 */
  url: text("url"),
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

// GEO 진단(DESIGN.md 4-2절). 자사 도메인 페이지를 읽어 AI 검색이 읽고 인용할 수 있는지 규칙으로 본다.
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
