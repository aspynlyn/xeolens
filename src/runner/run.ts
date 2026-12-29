// 실행 한 번: 활성 질문 x 키가 있는 플랫폼 x 표본 수만큼 묻고, 답변·언급·인용을 저장한다.
// 질문은 켜진 사이트 것만, 실행에 사이트가 정해져 있으면 그 사이트 것만. 언급은 질문이 속한 사이트의 브랜드로만 판정한다.
// 실패는 answers.error 와 runs.status(partial/failed)로 남긴다. 빠진 값을 0 으로 채우지 않는다.
import { and, eq, sql } from "drizzle-orm";
import { COLLECTORS } from "../collectors";
import { CollectError, dedupeCitations, redact } from "../collectors/types";
import { getDb } from "../db/client";
import { answers, brands, citations, mentions, prompts, runs, sites } from "../db/schema";
import { errorText, NOTICE_PENDING, webhookUrl } from "../geo/hygiene/notify";
import { domainOf } from "../judge/domains";
import { findMentions } from "../judge/mentions";
import { loadRunConfig, type PlatformConfig } from "../settings";
import { notifyRun } from "./notify";

const CALL_TIMEOUT_MS = 120_000;
const MAX_ATTEMPTS = 2;

type Task = { prompt: { id: number; siteId: number; text: string }; cfg: PlatformConfig; sampleNo: number };
type BrandAliases = { brandId: number; aliases: string[] }[];

function log(runId: number, msg: string) {
  console.log(`[run ${runId}] ${msg}`);
}

async function finish(runId: number, status: "ok" | "partial" | "failed", error: string | null) {
  const { db } = getDb();
  await db.update(runs).set({ status, error, finishedAt: new Date(), notifyError: webhookUrl() ? NOTICE_PENDING : null }).where(eq(runs.id, runId));
  log(runId, `끝: ${status}${error ? ` (${error})` : ""}`);
}

export async function executeRun(runId: number): Promise<void> {
  try {
    await executeRunInner(runId);
  } catch (err) {
    await finish(runId, "failed", `실행 중단: ${errorText(err).slice(0, 500)}`);
  }
  await notifyRun(runId);
}

async function executeRunInner(runId: number) {
  const { db } = getDb();
  const config = await loadRunConfig();
  const notes: string[] = [];
  if (config.skipped.length) notes.push(`키 없음으로 건너뜀: ${config.skipped.join(", ")}`);

  if (config.platforms.length === 0) return finish(runId, "failed", "API 키가 하나도 없습니다.");

  const [run] = await db.select({ siteId: runs.siteId }).from(runs).where(eq(runs.id, runId));
  const activePrompts = await db
    .select({ id: prompts.id, siteId: prompts.siteId, text: prompts.text })
    .from(prompts)
    .innerJoin(sites, eq(sites.id, prompts.siteId))
    .where(
      and(eq(prompts.active, true), eq(sites.active, true), run?.siteId ? eq(prompts.siteId, run.siteId) : undefined),
    )
    .orderBy(prompts.id);
  if (activePrompts.length === 0) return finish(runId, "failed", "활성 질문이 없습니다.");

  const brandRows = await db
    .select({ siteId: brands.siteId, brandId: brands.id, aliases: brands.aliases })
    .from(brands)
    .where(eq(brands.active, true));
  const brandsBySite = new Map<number, BrandAliases>();
  for (const b of brandRows) brandsBySite.set(b.siteId, [...(brandsBySite.get(b.siteId) ?? []), b]);
  const noBrands = [...new Set(activePrompts.map((p) => p.siteId))].filter((id) => !brandsBySite.has(id));
  if (noBrands.length) notes.push(`브랜드가 없어 언급 판정을 하지 않은 사이트: ${noBrands.join(", ")}`);

  const tasks: Task[] = [];
  for (const prompt of activePrompts)
    for (const cfg of config.platforms)
      for (let s = 1; s <= config.samples; s++) tasks.push({ prompt, cfg, sampleNo: s });

  await db.update(runs).set({ plannedCalls: tasks.length, doneCalls: 0 }).where(eq(runs.id, runId));
  log(runId, `시작: 질문 ${activePrompts.length} x 플랫폼 ${config.platforms.length} x 표본 ${config.samples} = ${tasks.length}회`);

  let failures = 0;
  const concurrency = Math.max(1, Number(process.env.RUN_CONCURRENCY) || 4);
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, async () => {
    for (;;) {
      const task = tasks[next++];
      if (!task) return;
      const ok = await runTask(runId, task, brandsBySite.get(task.prompt.siteId) ?? []);
      if (!ok) failures++;
      await db
        .update(runs)
        .set({ doneCalls: sql`${runs.doneCalls} + 1` })
        .where(eq(runs.id, runId));
    }
  });
  await Promise.all(workers);

  if (failures) notes.push(`실패 ${failures}/${tasks.length}회`);
  const status = failures === 0 ? "ok" : failures === tasks.length ? "failed" : "partial";
  await finish(runId, status, notes.length ? notes.join(" · ") : null);
}

async function runTask(
  runId: number,
  { prompt, cfg, sampleNo }: Task,
  brandAliases: BrandAliases,
): Promise<boolean> {
  const { db } = getDb();
  const collect = COLLECTORS[cfg.platform];
  const started = Date.now();
  let lastError: CollectError | Error | undefined;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const result = await collect(cfg, prompt.text, AbortSignal.timeout(CALL_TIMEOUT_MS));
      const latencyMs = Date.now() - started;
      await db.transaction(async (tx) => {
        const [row] = await tx
          .insert(answers)
          .values({
            runId,
            promptId: prompt.id,
            platform: cfg.platform,
            model: cfg.model,
            sampleNo,
            text: result.text,
            raw: result.raw,
            latencyMs,
          })
          .returning({ id: answers.id });
        if (!row) throw new Error("답변 저장 결과가 비었습니다.");

        const found = findMentions(result.text, brandAliases);
        if (found.length) await tx.insert(mentions).values(found.map((m) => ({ answerId: row.id, ...m })));

        const cites = dedupeCitations(result.citations).map((c, i) => ({
          answerId: row.id,
          position: i + 1,
          url: c.url,
          // 도메인을 못 뽑는 URL 은 버리지 않고 표시해 둔다.
          domain: domainOf(c.url) ?? "(invalid-url)",
          title: c.title,
        }));
        if (cites.length) await tx.insert(citations).values(cites);
      });
      return true;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      const retryable = err instanceof CollectError && err.retryable;
      if (!retryable || attempt === MAX_ATTEMPTS) break;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }

  const message = redact(lastError?.message ?? "알 수 없는 오류", [cfg.apiKey]);
  log(runId, `실패: 질문 ${prompt.id} · ${cfg.platform} · 표본 ${sampleNo}: ${message}`);
  await db.insert(answers).values({
    runId,
    promptId: prompt.id,
    platform: cfg.platform,
    model: cfg.model,
    sampleNo,
    text: null,
    raw: lastError instanceof CollectError ? (lastError.raw ?? null) : null,
    error: message,
    latencyMs: Date.now() - started,
  });
  return false;
}

