// 위생 감사가 끝나면 웹훅으로 한 번 알린다. 주소는 환경 변수(AUDIT_WEBHOOK_URL)로만 받는다.
import { eq } from "drizzle-orm";
import { getSite } from "../../admin/sites";
import { getDb } from "../../db/client";
import { hygieneRuns } from "../../db/schema";
import { toDay } from "../../metrics/filter";
import type { HygieneRunOut } from "../../metrics/types";
import { getHygienePreview, getHygieneRun } from "./queries";

/** 감사나 실행이 끝날 때 notify_error 에 먼저 적어 두는 값. 보내고 나면 결과로 덮는다 */
export const NOTICE_PENDING = "아직 보내지 않음";
export const webhookUrl = () => process.env.AUDIT_WEBHOOK_URL?.trim() || null;

/** Drizzle 오류의 message 에는 쿼리 인자가 들어 있어, 원인이 있으면 원인만 쓴다. */
export function errorText(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  return err.cause instanceof Error ? err.cause.message : err.message;
}

export const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function buildNotice(
  run: HygieneRunOut,
  siteName: string,
  preview: { cards: number; missingImages: number } | null,
  publicUrl: string | null,
): string {
  const link = (page: string, label: string) =>
    publicUrl ? [`<${publicUrl.replace(/\/+$/, "")}/${page}?site=${run.siteId}&id=${run.auditId}|${label}>`] : [];
  const started = new Date(run.startedAt);
  const s = run.summary;
  // 0 인 항목은 빼고 한 줄에 하나씩 적는다.
  const present = (items: [string, number, string][]) => items.flatMap(([label, n, unit]) => (n ? [`${label} ${n.toLocaleString("ko-KR")}${unit}`] : []));
  const [icon, label] = !s ? ["❌", "실패"] : run.status === "partial" ? ["⚠️", "일부만 확인"] : ["✅", "완료"];
  const lines = [
    `*${icon} ${escape(siteName)} 위생 감사 ${label}*`,
    `${toDay(started)}(${"일월화수목금토"[started.getDay()]})${s ? `, ${s.crawled.toLocaleString("ko-KR")}쪽 확인` : ""}`,
    "",
  ];
  if (s) {
    if (run.baselineAuditId === null) lines.push("비교할 지난 감사 없음");
    else lines.push(`${s.new ? `*새로 생긴 문제 ${s.new.toLocaleString("ko-KR")}개*` : "*새로 생긴 문제 없음*"}${s.resolved ? `, 해소 ${s.resolved.toLocaleString("ko-KR")}개` : ""}`);
    const problems = present([["🔴 오류", s.error, "개"], ["🟡 경고", s.warn, "개"], ["🔵 참고", s.info, "개"]]);
    lines.push(...(problems.length ? ["지금 있는 문제", ...problems] : ["지금 있는 문제 없음"]));
    const unknown = present([
      ["페이지", s.unjudged, "쪽"],
      ["규칙", s.skippedRules.length, "개"],
      ["보류한 문제", s.carried, "개"],
      ["읽지 않은 링크", s.uncrawledLinks, "개"],
    ]);
    if (unknown.length) lines.push("", `⚪ 판정 못 함: ${unknown.join(", ")}`);
    if (preview?.missingImages) lines.push("", `🖼️ 공유 이미지 없는 카드 ${preview.missingImages}장`);
  } else {
    lines.push(`이유: ${escape(run.error ?? "알 수 없음")}`);
  }
  if (!preview) lines.push("", "공유 미리보기는 갱신하지 않음");
  const links = [...link("hygiene", "리포트 열기"), ...(preview ? link("preview", "공유 미리보기 열기") : [])];
  if (links.length) lines.push("", ...links);
  return lines.join("\n");
}

/** 보냈으면 null, 못 보냈으면 이유. 웹훅 주소가 곧 비밀이라 원래 오류는 돌려주지 않는다. */
export async function postNotice(url: string, text: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
    });
    return res.ok ? null : `HTTP ${res.status}`;
  } catch {
    return "연결 실패";
  }
}

export async function notifyHygiene(auditId: number): Promise<void> {
  const url = webhookUrl();
  if (!url) return;
  try {
    const run = await getHygieneRun(auditId);
    if (!run || run.status === "running") return;
    const site = await getSite(run.siteId);
    const preview = await getHygienePreview(auditId);
    const text = buildNotice(
      run,
      site?.name ?? `사이트 ${run.siteId}`,
      preview && { cards: preview.cards.length, missingImages: preview.cards.filter((c) => c.image === "missing").length },
      process.env.PUBLIC_URL?.trim() || null,
    );
    const notifyError = await postNotice(url, text);
    if (notifyError) console.error(`[hygiene ${auditId}] 알림 실패: ${notifyError}`);
    await getDb()
      .db.update(hygieneRuns)
      .set({ notifyError, notifiedAt: notifyError ? null : new Date() })
      .where(eq(hygieneRuns.auditId, auditId));
  } catch (err) {
    console.error(`[hygiene ${auditId}] 알림 처리 실패:`, errorText(err));
  }
}
