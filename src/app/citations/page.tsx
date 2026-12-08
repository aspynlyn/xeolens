import Link from "next/link";
import { filterQuery } from "@/metrics/filter";
import { getCitationsReport } from "@/metrics/queries";
import { FilterBar, readFilter, type SearchParams } from "../filters";
import { pct, TYPE_LABEL } from "../format";

export const dynamic = "force-dynamic";

export default async function CitationsPage({ searchParams }: { searchParams: SearchParams }) {
  const { filter, error } = await readFilter(searchParams);
  const r = await getCitationsReport(filter);
  const q = filterQuery(filter);

  return (
    <>
      <h1>인용 출처</h1>
      <FilterBar filter={filter} error={error} />
      <p className="muted">이 기간 인용 {r.totalCitations}건</p>

      <section className="block">
        <h2>유형별 비중</h2>
        <div className="stack" role="img" aria-label="유형별 인용 비중">
          {r.byType.map((t) => (
            <span key={t.type} className={`seg t-${t.type}`} style={{ flexGrow: t.citations }} title={`${TYPE_LABEL[t.type]} ${pct(t.share)}`} />
          ))}
        </div>
        <ul className="legend">
          {r.byType.map((t) => (
            <li key={t.type}>
              <span className={`dot t-${t.type}`} /> {TYPE_LABEL[t.type] ?? t.type} {pct(t.share)} ({t.citations})
            </li>
          ))}
        </ul>
      </section>

      <section className="block">
        <h2>우리 사이트가 출처에 없는 질문</h2>
        {r.competitorOnlyPrompts.length ? (
          <ul>
            {r.competitorOnlyPrompts.map((p) => (
              <li key={p.id}>
                <Link href={`/by-prompt/${p.id}?${q}`}>{p.text}</Link> <span className="muted">경쟁사 인용 {p.competitorCitations}건</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">없음</p>
        )}
      </section>

      <section className="block">
        <h2>도메인 순위</h2>
        <table>
          <thead>
            <tr>
              <th>도메인</th>
              <th>유형</th>
              <th className="r">인용</th>
              <th className="r">인용한 답변</th>
            </tr>
          </thead>
          <tbody>
            {r.domains.map((d) => (
              <tr key={`${d.domain}-${d.type}`}>
                <td>{d.domain}</td>
                <td>
                  <span className={`tag t-${d.type}`}>{TYPE_LABEL[d.type] ?? d.type}</span>
                </td>
                <td className="r">{d.citations}</td>
                <td className="r">{d.answers}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="block">
        <h2>
          URL 별 인용 수 변화{" "}
          <span className="muted small">
            {r.urlShifts.previousPeriod.from} ~ {r.urlShifts.previousPeriod.to} 대비 · {r.urlShifts.total > r.urlShifts.rows.length ? `상위 ${r.urlShifts.rows.length} / ` : ""}
            {r.urlShifts.total}개
          </span>
        </h2>
        {r.urlShifts.rows.length ? (
          <table>
            <thead>
              <tr>
                <th>URL</th>
                <th>유형</th>
                <th className="r">직전</th>
                <th className="r">지금</th>
                <th className="r">변화</th>
              </tr>
            </thead>
            <tbody>
              {r.urlShifts.rows.map((u) => (
                <tr key={u.url}>
                  <td className="url">
                    <a href={u.url} target="_blank" rel="noreferrer noopener">
                      {u.url}
                    </a>
                  </td>
                  <td>
                    <span className={`tag t-${u.type}`}>{TYPE_LABEL[u.type] ?? u.type}</span>
                  </td>
                  <td className="r">{u.previousCitations}</td>
                  <td className="r strong">{u.citations}</td>
                  <td className="r nowrap">
                    {u.citations > u.previousCitations ? "+" : ""}
                    {u.citations - u.previousCitations}
                    {u.previousCitations === 0 && <span className="muted small"> 처음</span>}
                    {u.citations === 0 && <span className="muted small"> 사라짐</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">변화 없음</p>
        )}
      </section>
    </>
  );
}
