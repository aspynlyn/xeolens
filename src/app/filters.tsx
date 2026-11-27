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

export function FilterBar({ filter, error }: { filter: Filter; error: string | null }) {
  return (
    <form className="filters" method="get">
      <label>
        시작
        <input type="date" name="from" defaultValue={toDay(filter.from)} />
      </label>
      <label>
        끝
        <input type="date" name="to" defaultValue={toDay(new Date(filter.to.getTime() - 1))} />
      </label>
      <label>
        플랫폼
        <select name="platform" defaultValue={filter.platform ?? ""}>
          <option value="">통합</option>
          {PLATFORMS.map((p) => (
            <option key={p} value={p}>
              {PLATFORM_LABEL[p]}
            </option>
          ))}
        </select>
      </label>
      <button type="submit">적용</button>
      {error && <span className="note err">{error}</span>}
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
