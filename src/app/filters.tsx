import { PLATFORMS } from "@/db/schema";
import { BadRequest, parseFilter, toDay, type Filter } from "@/metrics/filter";
import { PLATFORM_LABEL } from "./format";

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** 화면용 필터 해석. 잘못된 값이면 오류 문구를 돌려준다. */
export async function readFilter(sp: SearchParams): Promise<{ filter: Filter; error: string | null }> {
  const raw = await sp;
  const flat: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(raw)) flat[k] = Array.isArray(v) ? v[0] : v;
  try {
    return { filter: parseFilter(flat), error: null };
  } catch (err) {
    if (err instanceof BadRequest) return { filter: parseFilter({}), error: err.message };
    throw err;
  }
}

const PRESETS = [7, 30, 90] as const;
const DAY = 24 * 60 * 60 * 1000;

/** 검색표 모양의 필터: 왼쪽 이름 칸 + 입력. 기간은 오늘까지 N일 바로가기를 둔다 */
export function FilterBar({ filter, error }: { filter: Filter; error: string | null }) {
  const from = toDay(filter.from);
  const to = toDay(new Date(filter.to.getTime() - 1));
  const today = new Date();
  const preset = (n: number) => {
    const q = new URLSearchParams({ from: toDay(new Date(today.getTime() - (n - 1) * DAY)), to: toDay(today) });
    if (filter.platform) q.set("platform", filter.platform);
    return q;
  };
  return (
    <form className="filters" method="get">
      <div className="f-row">
        <span className="f-name">기간</span>
        <div className="f-body">
          <input type="date" name="from" defaultValue={from} aria-label="시작" />
          <span className="muted">~</span>
          <input type="date" name="to" defaultValue={to} aria-label="끝" />
          <span className="presets">
            {PRESETS.map((n) => {
              const q = preset(n);
              return (
                <a key={n} href={`?${q}`} aria-current={q.get("from") === from && q.get("to") === to ? "true" : undefined}>
                  {n}일
                </a>
              );
            })}
          </span>
        </div>
      </div>
      <div className="f-row">
        <span className="f-name">플랫폼</span>
        <div className="f-body">
          <select name="platform" defaultValue={filter.platform ?? ""} aria-label="플랫폼">
            <option value="">통합</option>
            {PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {PLATFORM_LABEL[p]}
              </option>
            ))}
          </select>
          <button type="submit">적용</button>
          {error && <span className="note err">{error}</span>}
        </div>
      </div>
    </form>
  );
}

/** 표본 수와 실패 수. 실패가 있으면 불완전하다고 드러낸다. */
export function SampleNote({ answers, failed }: { answers: number; failed: number }) {
  return (
    <span className={failed ? "sample warn" : "sample"} title={`성공 답변 ${answers}개${failed ? `, 실패 ${failed}개라 불완전` : ""}`}>
      n={answers}
      {failed ? ` · 실패 ${failed} 불완전` : ""}
    </span>
  );
}
