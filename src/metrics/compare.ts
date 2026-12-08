// 조회 결과를 묶고 비교하는 순수 함수. DB 없이 단위 테스트한다.
import type { Platform } from "../db/schema";
import { isLowSample } from "./sample";
import type { BrandRow, ExposureChange, UrlShift } from "./types";

export const ratio = (a: number, b: number) => (b > 0 ? a / b : null);

/** 브랜드 x 플랫폼 한 칸. 언급이 없는 브랜드는 platform 이 null 인 줄 하나로 온다(left join). */
export type BrandCell = {
  id: number;
  name: string;
  is_own: boolean;
  platform: Platform | null;
  mentions: number;
  rank_sum: number;
};

/** 브랜드별로 합쳐 노출률·언급 점유율·평균 순위를 낸다. 노출률 높은 순, 같으면 언급 많은 순·id 순. */
export function toBrandRows(
  cells: BrandCell[],
  totals: { answers: number; allMentions: number },
  platformAnswers: { platform: Platform; answers: number }[],
): BrandRow[] {
  const byId = new Map<number, { name: string; isOwn: boolean; mentions: number; rankSum: number; per: Map<Platform, number> }>();
  for (const c of cells) {
    const b = byId.get(c.id) ?? { name: c.name, isOwn: c.is_own, mentions: 0, rankSum: 0, per: new Map() };
    b.mentions += c.mentions;
    b.rankSum += c.rank_sum;
    if (c.platform) b.per.set(c.platform, (b.per.get(c.platform) ?? 0) + c.mentions);
    byId.set(c.id, b);
  }
  return [...byId.entries()]
    .map(([id, b]) => ({
      id,
      name: b.name,
      isOwn: b.isOwn,
      mentions: b.mentions,
      exposure: ratio(b.mentions, totals.answers),
      mentionShare: ratio(b.mentions, totals.allMentions),
      avgRank: ratio(b.rankSum, b.mentions),
      byPlatform: platformAnswers.map((p) => ({ platform: p.platform, answers: p.answers, exposure: ratio(b.per.get(p.platform) ?? 0, p.answers) })),
    }))
    .sort((a, b) => (b.exposure ?? -1) - (a.exposure ?? -1) || b.mentions - a.mentions || a.id - b.id);
}

/** 한 기간의 노출 집계 한 줄. exposed 는 노출된 답변 수, answers 는 성공 답변 수. */
export type ExposureCount = { id: string; label: string; answers: number; exposed: number };

/** 두 기간을 id 로 맞춰 노출률 변화를 낸다. 변화 폭(절댓값) 큰 순, 한쪽이 비어 비교할 수 없는 줄은 뒤. */
export function exposureChanges(cur: ExposureCount[], prev: ExposureCount[]): ExposureChange[] {
  const c = new Map(cur.map((x) => [x.id, x]));
  const p = new Map(prev.map((x) => [x.id, x]));
  const ids = [...new Set([...c.keys(), ...p.keys()])];
  return ids
    .map((id): ExposureChange => {
      const a = c.get(id);
      const b = p.get(id);
      const exposure = a ? ratio(a.exposed, a.answers) : null;
      const previousExposure = b ? ratio(b.exposed, b.answers) : null;
      const answers = a?.answers ?? 0;
      const previousAnswers = b?.answers ?? 0;
      return {
        id,
        label: (a ?? b)!.label,
        exposure,
        previousExposure,
        delta: exposure !== null && previousExposure !== null ? exposure - previousExposure : null,
        answers,
        previousAnswers,
        lowSample: isLowSample(answers) || isLowSample(previousAnswers),
      };
    })
    .sort(
      (x, y) =>
        Number(x.delta === null) - Number(y.delta === null) ||
        Math.abs(y.delta ?? 0) - Math.abs(x.delta ?? 0) ||
        x.id.localeCompare(y.id, "en", { numeric: true }),
    );
}

/** 한 기간의 URL 별 인용 수. */
export type UrlCount = { url: string; domain: string; type: string; citations: number };

/** 두 기간의 URL 별 인용 수를 맞대어, 수가 바뀐 URL 을 변화 폭 큰 순(같으면 지금 많은 순·URL 순)으로 limit 줄과 전체 수. */
export function urlShifts(cur: UrlCount[], prev: UrlCount[], limit = 100): { rows: UrlShift[]; total: number } {
  const rows = new Map<string, UrlShift>();
  for (const x of prev) rows.set(x.url, { url: x.url, domain: x.domain, type: x.type, citations: 0, previousCitations: x.citations });
  for (const x of cur) rows.set(x.url, { url: x.url, domain: x.domain, type: x.type, citations: x.citations, previousCitations: rows.get(x.url)?.previousCitations ?? 0 });
  const changed = [...rows.values()]
    .filter((r) => r.citations !== r.previousCitations)
    .sort(
      (a, b) =>
        Math.abs(b.citations - b.previousCitations) - Math.abs(a.citations - a.previousCitations) ||
        b.citations - a.citations ||
        a.url.localeCompare(b.url),
    );
  return { rows: changed.slice(0, limit), total: changed.length };
}
