import { PLATFORMS } from "@/db/schema";
import { BadRequest, parseFilter, toDay, type Filter } from "@/metrics/filter";
import { isLowSample, MIN_SAMPLE } from "@/metrics/sample";
import { PLATFORM_LABEL } from "./format";
import { FilterShell } from "./filter-shell";
import { Select } from "./select";
import { currentSite } from "./site-context";

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** 화면용 필터 해석. 잘못된 값이면 오류 문구를 돌려준다. 사이트를 주면 그 사이트, 아니면 화면이 보던 사이트. */
export async function readFilter(sp: SearchParams, siteId?: number): Promise<{ filter: Filter; error: string | null }> {
  const raw = await sp;
  const site = siteId ?? (await currentSite(raw)).site.id;
  const flat: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(raw)) flat[k] = Array.isArray(v) ? v[0] : v;
  try {
    return { filter: parseFilter(flat, site), error: null };
  } catch (err) {
    if (err instanceof BadRequest) return { filter: parseFilter({}, site), error: err.message };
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
    const q = new URLSearchParams({ site: String(filter.siteId), from: toDay(new Date(today.getTime() - (n - 1) * DAY)), to: toDay(today) });
    if (filter.platform) q.set("platform", filter.platform);
    return q;
  };
  const short = (d: string) => d.slice(5).replace("-", ".");
  const summary = `${short(from)} ~ ${short(to)} · ${filter.platform ? (PLATFORM_LABEL[filter.platform] ?? filter.platform) : "통합"}`;
  return (
    <FilterShell summary={summary} defaultOpen={!!error}>
      <form className="filters" method="get">
        <input type="hidden" name="site" value={filter.siteId} />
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
            <Select
              name="platform"
              label="플랫폼"
              defaultValue={filter.platform ?? ""}
              options={[{ value: "", label: "통합" }, ...PLATFORMS.map((p) => ({ value: p, label: PLATFORM_LABEL[p] ?? p }))]}
            />
            <button type="submit">적용</button>
            {error && <span className="note err">{error}</span>}
          </div>
        </div>
      </form>
    </FilterShell>
  );
}

/** 표본 수와 실패 수. 실패가 있으면 불완전, 표본이 기준 미만이면 점을 찍는다(범례는 LowSampleKey). */
export function SampleNote({ answers, failed }: { answers: number; failed: number }) {
  const low = isLowSample(answers);
  const why = [`성공 답변 ${answers}개`, failed ? `실패 ${failed}개라 불완전` : "", low ? `답변 ${MIN_SAMPLE}개 미만이라 값이 흔들릴 수 있음` : ""].filter(Boolean);
  return (
    <span className={`sample${failed ? " warn" : ""}${low ? " low-dot" : ""}`} title={why.join(" · ")}>
      답변 {answers}개
      {failed ? ` · 실패 ${failed} 불완전` : ""}
    </span>
  );
}

/** 표본 경고 점의 범례 */
export function LowSampleKey() {
  return <span className="sample low-dot">답변 {MIN_SAMPLE}개 미만</span>;
}
