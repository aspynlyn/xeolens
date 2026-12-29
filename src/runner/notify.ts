// 실행이 끝나면 웹훅으로 한 번 알린다. 주소와 보내는 방식은 위생 감사 알림과 같다. DESIGN.md 3절.
import { and, desc, eq, inArray, isNull, lt } from "drizzle-orm";
import { listSites } from "../admin/sites";
import { deltaPct, num, pct, STATUS_LABEL } from "../app/format";
import { getDb } from "../db/client";
import { runs } from "../db/schema";
import { errorText, escape, NOTICE_PENDING, postNotice, webhookUrl } from "../geo/hygiene/notify";
import { toDay } from "../metrics/filter";
import { getRunMetrics } from "../metrics/queries";
import type { Metrics, Sample } from "../metrics/types";

type Run = Pick<typeof runs.$inferSelect, "status" | "startedAt" | "finishedAt" | "error" | "plannedCalls" | "doneCalls">;
export type SiteResult = { siteId: number; name: string; sample: Sample; metrics: Metrics; previous: Metrics | null };

const STATUS_ICON: Record<string, string> = { ok: "✅", partial: "⚠️", failed: "❌" };

export function buildRunNotice(run: Run, results: SiteResult[], publicUrl: string | null): string {
  const lines = [
    `*${STATUS_ICON[run.status] ?? ""} AI 답변 수집 ${STATUS_LABEL[run.status]}*`,
    `${toDay(run.startedAt)}(${"일월화수목금토"[run.startedAt.getDay()]})`,
  ];
  if (run.doneCalls !== run.plannedCalls) lines.push(`호출 ${run.plannedCalls}회 중 ${run.doneCalls}회만 끝남`);
  if (run.error) lines.push(`메모: ${escape(run.error)}`);
  for (const { siteId, name, sample, metrics: m, previous: p } of results) {
    const change = (key: "exposure" | "mentionShare" | "ownCitationShare") => {
      const d = deltaPct(m[key], p?.[key] ?? null);
      return `${pct(m[key])}${d ? ` (${d})` : ""}`;
    };
    const rankBefore = p?.avgRank ? ` (지난번 ${num(p.avgRank, 2)})` : "";
    lines.push("", `*${escape(name)}* (답변 ${sample.answers}개)`);
    if (sample.failed) lines.push(`🔴 실패 ${sample.failed}개, 불완전`);
    if (sample.lowSample) lines.push("🟡 표본 적음");
    if (!p) lines.push("⚪ 비교할 지난 수집 없음");
    lines.push(
      `• 노출률: ${change("exposure")}`,
      `• 언급 점유율: ${change("mentionShare")}`,
      `• 평균 언급 순위: ${num(m.avgRank, 2)}${rankBefore}`,
      `• 자사 인용 비중: ${change("ownCitationShare")}`,
    );
    if (publicUrl) {
      const q = new URLSearchParams({ site: String(siteId), from: toDay(run.startedAt), to: toDay(run.finishedAt ?? run.startedAt) });
      // Slack 글에서는 주소 안의 & 도 바꿔 적어야 한다.
      lines.push(`<${publicUrl.replace(/\/+$/, "")}/?${escape(q.toString())}|개요 열기>`);
    }
  }
  return lines.join("\n");
}

/** 견줄 실행: 같은 방식·같은 대상으로 답변을 받은 바로 앞 실행 */
async function previousRunId(run: typeof runs.$inferSelect): Promise<number | null> {
  const [row] = await getDb()
    .db.select({ id: runs.id })
    .from(runs)
    .where(
      and(
        lt(runs.id, run.id),
        eq(runs.trigger, run.trigger),
        run.siteId === null ? isNull(runs.siteId) : eq(runs.siteId, run.siteId),
        inArray(runs.status, ["ok", "partial"]),
      ),
    )
    .orderBy(desc(runs.id))
    .limit(1);
  return row?.id ?? null;
}

export async function notifyRun(runId: number): Promise<void> {
  const url = webhookUrl();
  if (!url) return;
  try {
    const { db } = getDb();
    const [run] = await db.select().from(runs).where(eq(runs.id, runId));
    if (!run || run.notifyError !== NOTICE_PENDING) return;
    const prevId = await previousRunId(run);
    const [now, before, sites] = await Promise.all([getRunMetrics(runId), prevId === null ? [] : getRunMetrics(prevId), listSites()]);
    const results = now.map((r) => ({
      ...r,
      name: sites.find((s) => s.id === r.siteId)?.name ?? `사이트 ${r.siteId}`,
      previous: before.find((b) => b.siteId === r.siteId)?.metrics ?? null,
    }));
    const notifyError = await postNotice(url, buildRunNotice(run, results, process.env.PUBLIC_URL?.trim() || null));
    if (notifyError) console.error(`[run ${runId}] 알림 실패: ${notifyError}`);
    await db.update(runs).set({ notifyError, notifiedAt: notifyError ? null : new Date() }).where(eq(runs.id, runId));
  } catch (err) {
    console.error(`[run ${runId}] 알림 처리 실패:`, errorText(err));
  }
}

/** 끝났지만 알림을 보내기 전에 끊긴 실행 */
export async function unsentRunNotices(): Promise<number[]> {
  const rows = await getDb().db.select({ id: runs.id }).from(runs).where(eq(runs.notifyError, NOTICE_PENDING)).orderBy(runs.id);
  return rows.map((r) => r.id);
}
