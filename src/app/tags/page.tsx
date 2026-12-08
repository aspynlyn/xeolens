import { getTagsReport } from "@/metrics/queries";
import type { TagRow } from "@/metrics/types";
import { FilterBar, readFilter, SampleNote, type SearchParams } from "../filters";
import { pct } from "../format";

export const dynamic = "force-dynamic";

const QUADRANT: Record<NonNullable<TagRow["quadrant"]>, string> = {
  strong: "많이 나오고 많이 인용됨",
  mentioned_not_cited: "나오지만 우리 페이지는 인용 안 됨",
  cited_not_mentioned: "인용되지만 이름은 덜 나옴",
  weak: "둘 다 기준 아래",
};

const W = 520;
const H = 320;
const PAD = 36;
// 오른쪽은 점 이름이 잘리지 않게 넓게 둔다.
const PAD_R = 110;

export default async function TagsPage({ searchParams }: { searchParams: SearchParams }) {
  const { filter, error } = await readFilter(searchParams);
  const r = await getTagsReport(filter);
  const points = r.tags.filter((t) => t.exposure !== null && t.ownCitationShare !== null);
  const maxX = Math.max(0.05, r.baseline.exposure ?? 0, ...points.map((t) => t.exposure ?? 0)) * 1.1;
  const maxY = Math.max(0.05, r.baseline.ownCitationShare ?? 0, ...points.map((t) => t.ownCitationShare ?? 0)) * 1.1;
  const x = (v: number) => PAD + (v / maxX) * (W - PAD - PAD_R);
  const y = (v: number) => H - PAD - (v / maxY) * (H - PAD * 2);

  return (
    <>
      <h1>태그별 비교</h1>
      <FilterBar filter={filter} error={error} />
      <section className="block">
        <h2>사분면</h2>
        <p className="muted">
          가로 노출률, 세로 자사 인용 비중. 기준선은 같은 기간·플랫폼의 전체 값(노출률 {pct(r.baseline.exposure)}, 자사 인용 비중{" "}
          {pct(r.baseline.ownCitationShare)})입니다.
        </p>

        {points.length > 0 && r.baseline.exposure !== null && r.baseline.ownCitationShare !== null ? (
          <svg className="quad" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="태그별 노출률과 자사 인용 비중">
            <line x1={PAD} y1={H - PAD} x2={W - PAD_R} y2={H - PAD} className="axis" />
            <line x1={PAD} y1={PAD} x2={PAD} y2={H - PAD} className="axis" />
            <line x1={x(r.baseline.exposure)} y1={PAD} x2={x(r.baseline.exposure)} y2={H - PAD} className="base" />
            <line x1={PAD} y1={y(r.baseline.ownCitationShare)} x2={W - PAD_R} y2={y(r.baseline.ownCitationShare)} className="base" />
            <text x={W - PAD_R} y={H - 10} textAnchor="end" className="axis-label">
              노출률 →
            </text>
            <text x={8} y={PAD - 12} className="axis-label">
              ↑ 자사 인용 비중
            </text>
            {points.map((t) => (
              <g key={t.tag}>
                <circle cx={x(t.exposure ?? 0)} cy={y(t.ownCitationShare ?? 0)} r={5} className="pt" />
                <text x={x(t.exposure ?? 0) + 8} y={y(t.ownCitationShare ?? 0) + 4} className="pt-label">
                  {t.tag}
                </text>
              </g>
            ))}
          </svg>
        ) : (
          <p className="muted">그릴 데이터가 없습니다. 질문에 태그를 달고 실행하면 나타납니다</p>
        )}
      </section>

      <section className="block">
        <h2>태그별 값</h2>
        <table>
          <thead>
            <tr>
              <th>태그</th>
              <th className="r">질문</th>
              <th className="r">노출률</th>
              <th className="r">자사 인용 비중</th>
              <th>칸</th>
              <th className="r">답변</th>
            </tr>
          </thead>
          <tbody>
            {r.tags.map((t) => (
              <tr key={t.tag}>
                <td>{t.tag}</td>
                <td className="r">{t.prompts}</td>
                <td className="r">{pct(t.exposure)}</td>
                <td className="r">{pct(t.ownCitationShare)}</td>
                <td>{t.quadrant ? QUADRANT[t.quadrant] : "–"}</td>
                <td className="r">
                  <SampleNote {...t.sample} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
