import Link from "next/link";
import { getOverview } from "@/metrics/queries";
import { filterQuery } from "@/metrics/filter";
import type { ExposureChange, Metrics } from "@/metrics/types";
import { isLowSample } from "@/metrics/sample";
import { FilterBar, LowSampleKey, readFilter, SampleNote, type SearchParams } from "./filters";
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

const CHANGE_LIMIT = 10;

/** 0 을 가운데 둔 변화 막대와 %p. 막대 반폭이 50%p */
function DeltaCell({ c }: { c: ExposureChange }) {
  const d = c.delta!;
  return (
    <td className="r nowrap">
      <span className="dbar" aria-hidden>
        {Math.abs(d) >= 0.0005 && <span className={d > 0 ? "up" : "down"} style={{ width: `${Math.min(50, Math.abs(d) * 100)}%` }} />}
      </span>
      {deltaPct(c.exposure, c.previousExposure)}
    </td>
  );
}

/** 직전 기간 대비 노출률 변화 표. 변화 폭이 큰 줄부터 CHANGE_LIMIT 개, 비교할 수 없는 줄은 개수만 */
function ChangeTable({ title, head, rows, name }: { title: string; head: string; rows: ExposureChange[]; name: (c: ExposureChange) => React.ReactNode }) {
  const comparable = rows.filter((c) => c.delta !== null);
  const skipped = rows.length - comparable.length;
  return (
    <section className="block">
      <h2>
        {title} {comparable.length > CHANGE_LIMIT && <span className="muted small">상위 {CHANGE_LIMIT} / {comparable.length}</span>}
      </h2>
      <table>
        <thead>
          <tr>
            <th>{head}</th>
            <th className="r">직전</th>
            <th className="r">지금</th>
            <th className="r">변화</th>
            <th className="r">답변</th>
          </tr>
        </thead>
        <tbody>
          {comparable.slice(0, CHANGE_LIMIT).map((c) => (
            <tr key={c.id}>
              <td>{name(c)}</td>
              <td className={isLowSample(c.previousAnswers) ? "r low" : "r"}>{pct(c.previousExposure)}</td>
              <td className={isLowSample(c.answers) ? "r low" : "r"}>{pct(c.exposure)}</td>
              <DeltaCell c={c} />
              <td className="r">
                <span className={c.lowSample ? "sample low-dot" : "sample"}>
                  {c.previousAnswers}→{c.answers}개
                </span>
              </td>
            </tr>
          ))}
          {(comparable.length === 0 || skipped > 0) && (
            <tr>
              <td colSpan={5} className="muted small">
                {comparable.length === 0 && skipped === 0 ? "데이터 없음" : `비교 불가 ${skipped}개 (한쪽 기간 답변 없음)`}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  );
}

type TrendPoint = { weekStart: string; answers: number; exposure: number | null };

/** 주간 노출률 선 차트. 답변이 없는 주(exposure null)는 선을 끊는다. */
function TrendChart({ trend }: { trend: TrendPoint[] }) {
  const W = 1200;
  const H = 280;
  const pad = { l: 44, r: 56, t: 16, b: 28 };
  // 눈금 상한: 최댓값을 10%p 단위로 올림(최소 10%)
  const top = Math.max(0.1, Math.ceil(Math.max(0, ...trend.map((t) => t.exposure ?? 0)) * 10) / 10);
  const x = (i: number) => pad.l + (trend.length === 1 ? (W - pad.l - pad.r) / 2 : (i / (trend.length - 1)) * (W - pad.l - pad.r));
  const y = (v: number) => pad.t + (1 - v / top) * (H - pad.t - pad.b);
  const pts = trend.map((t, i) => ({ ...t, i }));
  // 끊긴 구간별로 선을 나눈다
  const runs: (typeof pts)[] = [];
  for (const p of pts) {
    if (p.exposure === null) runs.push([]);
    else (runs.at(-1) ?? (runs.push([]), runs.at(-1)!)).push(p);
  }
  const lines = runs.filter((r) => r.length > 0);
  const last = [...pts].reverse().find((p) => p.exposure !== null);
  return (
    <svg className="trend" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="주간 노출률 추이">
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line className="grid" x1={pad.l} x2={W - pad.r} y1={y(top * f)} y2={y(top * f)} />
          <text className="tick" x={pad.l - 8} y={y(top * f) + 4} textAnchor="end">
            {Math.round(top * f * 100)}%
          </text>
        </g>
      ))}
      {pts.map((p) => (
        <text key={p.weekStart} className="tick" x={x(p.i)} y={H - 6} textAnchor="middle">
          {p.weekStart.slice(5)}
        </text>
      ))}
      {lines.map((r) => (
        <g key={r[0]!.weekStart}>
          {r.length > 1 && (
            <path
              className="area"
              d={`M${x(r[0]!.i)},${y(0)} ${r.map((p) => `L${x(p.i)},${y(p.exposure!)}`).join(" ")} L${x(r.at(-1)!.i)},${y(0)}Z`}
            />
          )}
          <path className="line" d={r.map((p, k) => `${k ? "L" : "M"}${x(p.i)},${y(p.exposure!)}`).join(" ")} />
        </g>
      ))}
      {pts.map((p) =>
        p.exposure === null ? null : (
          <circle key={p.weekStart} className={p === last ? "pt last" : "pt"} cx={x(p.i)} cy={y(p.exposure)} r={p === last ? 4 : 3}>
            <title>{`${p.weekStart} 주 · ${pct(p.exposure)} · 답변 ${p.answers}개`}</title>
          </circle>
        ),
      )}
      {last && (
        <text className="val" x={x(last.i) + 10} y={y(last.exposure!) + 4}>
          {pct(last.exposure)}
        </text>
      )}
    </svg>
  );
}

export default async function OverviewPage({ searchParams }: { searchParams: SearchParams }) {
  const { filter, error } = await readFilter(searchParams);
  const o = await getOverview(filter);
  const q = filterQuery(filter);

  return (
    <>
      <h1>브랜드 개요</h1>
      {o.sample.answers + o.sample.failed === 0 && o.previous.sample.answers === 0 && (
        <p className="note">
          아직 수집한 답변이 없습니다. <Link href={`/start?site=${filter.siteId}`}>질문 추천</Link>에서 회사 정보로 추적할 질문을 고르고 실행해 보세요.
        </p>
      )}
      <FilterBar filter={filter} error={error} />
      <p>
        <SampleNote {...o.sample} /> <span className="sample">· 직전 답변 {o.previous.sample.answers}개</span> <span className="muted">·</span> <LowSampleKey />
      </p>

      <div className="cards stats">
        {CARDS.map((c) => (
          <div className="card" key={c.key} title={c.help}>
            <div className="card-head">
              {c.label}
              <span className="n">답변 {o.sample.answers}개</span>
            </div>
            <div className={c.key === "exposure" ? "big key" : "big"}>{c.rank ? (o.metrics[c.key] === null ? "–" : `${num(o.metrics[c.key])}위`) : pct(o.metrics[c.key])}</div>
            <Delta cur={o.metrics[c.key]} prev={o.previous.metrics[c.key]} rank={c.rank} />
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
              <th className="r">답변</th>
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
                  이 기간에 수집된 답변이 없습니다
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <section className="block">
        <h2>
          브랜드 × 플랫폼 노출률
        </h2>
        <table>
          <thead>
            <tr>
              <th>브랜드</th>
              {o.byPlatform.map((p) => (
                <th key={p.platform} className="r">
                  {PLATFORM_LABEL[p.platform]}
                  <SampleNote answers={p.sample.answers} failed={0} />
                </th>
              ))}
              <th className="r">
                전체
                <SampleNote answers={o.sample.answers} failed={0} />
              </th>
              <th className="r">언급 점유율</th>
              <th className="r">평균 순위</th>
            </tr>
          </thead>
          <tbody>
            {o.brands.map((b) => (
              <tr key={b.id}>
                <td className={b.isOwn ? "strong nowrap" : "nowrap"}>
                  {b.name} {b.isOwn && <span className="tag t-own">자사</span>}
                </td>
                {b.byPlatform.map((x) => (
                  <td key={x.platform} className={isLowSample(x.answers) ? "r low" : "r"}>
                    {pct(x.exposure)}
                  </td>
                ))}
                <td className={o.sample.lowSample ? "r strong low" : "r strong"}>{pct(b.exposure)}</td>
                <td className={o.sample.lowSample ? "r low" : "r"}>{pct(b.mentionShare)}</td>
                <td className={o.sample.lowSample ? "r low" : "r"}>{num(b.avgRank)}</td>
              </tr>
            ))}
            {o.brands.length === 0 && (
              <tr>
                <td colSpan={o.byPlatform.length + 4} className="muted">
                  켜진 브랜드가 없습니다. <Link href={`/setup?site=${filter.siteId}`}>설정</Link>에서 자사·경쟁사 브랜드를 추가하세요
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <section className="block panel">
        <h2>주간 노출률 · 최근 12주</h2>
        {o.trend.length === 0 ? <p className="muted">아직 데이터 없음</p> : <TrendChart trend={o.trend} />}
      </section>

      <h2 className="section-title">
        직전 기간 대비 변화{" "}
        <span className="muted small">
          {o.previous.period.from} ~ {o.previous.period.to}
        </span>
      </h2>
      <ChangeTable title="질문별 노출률" head="질문" rows={o.changes.prompts} name={(c) => <Link href={`/by-prompt/${c.id}?${q}`}>{c.label}</Link>} />
      <div className="split">
        <ChangeTable title="플랫폼별 노출률" head="플랫폼" rows={o.changes.platforms} name={(c) => PLATFORM_LABEL[c.id] ?? c.label} />
        <ChangeTable title="브랜드별 노출률" head="브랜드" rows={o.changes.brands} name={(c) => c.label} />
      </div>
    </>
  );
}
