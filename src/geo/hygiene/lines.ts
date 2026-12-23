// 문제 목록을 화면에 보일 줄로 묶는다.
import type { HygieneFindingOut, HygieneRule, HygieneSeverity } from "../../metrics/types";

const ROLLUP_MIN = 10;
const RANK: Record<HygieneSeverity, number> = { error: 0, warn: 1, info: 2 };
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export type HygieneLine = {
  rule: HygieneRule;
  severity: HygieneSeverity;
  /** 묶은 줄이면 틀, 한 건이면 null */
  template: string | null;
  count: number;
  /** 한 건이면 그 경로, 묶은 줄이면 앞 3개 */
  paths: string[];
  detail: string | null;
};

/** 같은 규칙과 틀이 10건 이상이면 한 줄로 묶는다. full 이면 묶지 않는다 */
export function toLines(findings: readonly HygieneFindingOut[], full: boolean): HygieneLine[] {
  const sorted = [...findings].sort(
    (a, b) =>
      RANK[a.severity] - RANK[b.severity] || cmp(a.rule, b.rule) || cmp(a.template, b.template) || cmp(a.scope, b.scope),
  );
  return [...Map.groupBy(sorted, (f) => `${f.rule} ${f.template}`).values()].flatMap((group): HygieneLine[] => {
    const { rule, severity, template } = group[0]!;
    if (!full && group.length >= ROLLUP_MIN) {
      return [{ rule, severity, template, count: group.length, paths: group.slice(0, 3).map((f) => f.scope), detail: null }];
    }
    return group.map((f) => ({ rule, severity, template: null, count: 1, paths: [f.scope], detail: f.detail }));
  });
}
