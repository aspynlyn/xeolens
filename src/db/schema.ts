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

export const PLATFORMS = ["chatgpt", "gemini", "perplexity"] as const;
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

export const brands = pgTable("brands", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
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
    text: text("text").notNull(),
    tags: text("tags").array().notNull().default(sql`'{}'`),
    active: boolean("active").notNull().default(true),
    source: text("source").notNull().default("manual"),
    createdAt: createdAt(),
  },
  () => [check("prompts_source_check", inList("source", PROMPT_SOURCES))],
);

export const runs = pgTable(
  "runs",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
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
