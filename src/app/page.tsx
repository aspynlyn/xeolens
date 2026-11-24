import Link from "next/link";
import { getOverview } from "@/metrics/queries";
import type { Metrics } from "@/metrics/types";
import { FilterBar, readFilter, SampleNote, type SearchParams } from "./filters";
import { deltaPct, num, PLATFORM_LABEL, pct } from "./format";

export const dynamic = "force-dynamic";

const CARDS: { key: keyof Metrics; label: string; help: string; rank?: boolean }[] = [
  { key: "exposure", label: "노출률", help: "우리 브랜드가 나온 답변 비율" },
  { key: "mentionShare", label: "언급 점유율", help: "추적 브랜드 언급 중 우리 몫" },
  { key: "avgRank", label: "평균 언급 순위", help: "언급된 답변에서 몇 번째로 나왔는지, 낮을수록 앞", rank: true },
  { key: "ownCitationShare", label: "자사 인용 비중", help: "인용 중 우리 도메인 몫" },
];

function Delta({ cur, prev, rank }: { cur: number | null; prev: number | null; rank?: boolean }) {
  if (rank) {
    if (cur === null || prev === null) return <span className="muted">직전 비교 없음</span>;
    const d = cur - prev;
    return <span className="muted">직전 {num(prev)}위 → {d === 0 ? "변화 없음" : `${d > 0 ? "+" : ""}${d.toFixed(1)}`}</span>;
  }
  const d = deltaPct(cur, prev);
  return <span className="muted">{d ? `직전 ${pct(prev)} · ${d}` : "직전 비교 없음"}</span>;
}

export default async function OverviewPage({ searchParams }: { searchParams: SearchParams }) {
  const { filter, error } = await readFilter(searchParams);
  const o = await getOverview(filter);
  const maxTrend = Math.max(0.0001, ...o.trend.map((t) => t.exposure ?? 0));

  return (
    <>
      <h1>개요</h1>
      {o.sample.answers + o.sample.failed === 0 && o.previous.sample.answers === 0 && (
        <p className="note">
          아직 수집한 답변이 없습니다. <Link href="/start">처음 설정</Link>에서 회사 정보와 질문을 넣고 실행해 보세요.
        </p>
      )}
      <FilterBar filter={filter} error={error} />
      <p>
        <SampleNote {...o.sample} /> <span className="muted">· 직전 같은 기간 답변 {o.previous.sample.answers}개</span>
      </p>

      <div className="cards">
        {CARDS.map((c) => (
          <div className="card" key={c.key}>
            <div className="muted">{c.label}</div>
            <div className="big">{c.rank ? (o.metrics[c.key] === null ? "–" : `${num(o.metrics[c.key])}위`) : pct(o.metrics[c.key])}</div>
            <Delta cur={o.metrics[c.key]} prev={o.previous.metrics[c.key]} rank={c.rank} />
            <p className="help">{c.help}</p>
          </div>
        ))}
      </div>

      <section className="block">
        <h2>플랫폼별</h2>
        <table>
          <thead>
            <tr>
              <th>플랫폼</th>
              <th className="r">노출률</th>
              <th className="r">언급 점유율</th>
              <th className="r">평균 순위</th>
              <th className="r">자사 인용 비중</th>
              <th className="r">표본</th>
            </tr>
          </thead>
          <tbody>
            {o.byPlatform.map((p) => (
              <tr key={p.platform}>
                <td>{PLATFORM_LABEL[p.platform]}</td>
                <td className="r">{pct(p.metrics.exposure)}</td>
                <td className="r">{pct(p.metrics.mentionShare)}</td>
                <td className="r">{num(p.metrics.avgRank)}</td>
                <td className="r">{pct(p.metrics.ownCitationShare)}</td>
                <td className="r">
                  <SampleNote {...p.sample} />
                </td>
              </tr>
            ))}
            {o.byPlatform.length === 0 && (
              <tr>
                <td colSpan={6} className="muted">
                  이 기간에 수집된 답변이 없습니다.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <section className="block">
        <h2>주간 노출률 (최근 12주)</h2>
        {o.trend.length === 0 ? (
          <p className="muted">아직 데이터 없음</p>
        ) : (
          <div className="bars" role="img" aria-label="주간 노출률 막대">
            {o.trend.map((t) => (
              <div className="bar" key={t.weekStart} title={`${t.weekStart} 주 · ${pct(t.exposure)} · 답변 ${t.answers}개`}>
                <span className="bar-val">{pct(t.exposure)}</span>
                <span className="bar-fill" style={{ height: `${((t.exposure ?? 0) / maxTrend) * 100}%` }} />
                <span className="bar-label">{t.weekStart.slice(5)}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
