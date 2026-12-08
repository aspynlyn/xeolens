import Link from "next/link";
import { PLATFORMS } from "@/db/schema";
import { filterQuery } from "@/metrics/filter";
import { getPromptRows } from "@/metrics/queries";
import { FilterBar, readFilter, SampleNote, type SearchParams } from "../filters";
import { PLATFORM_LABEL, pct } from "../format";

export const dynamic = "force-dynamic";

export default async function ByPromptPage({ searchParams }: { searchParams: SearchParams }) {
  const { filter, error } = await readFilter(searchParams);
  const rows = await getPromptRows(filter);
  const q = filterQuery(filter);

  return (
    <>
      <h1>질문별</h1>
      <FilterBar filter={filter} error={error} />
      <section className="block">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th className="q-col">질문</th>
                {PLATFORMS.map((p) => (
                  <th key={p} className="r">
                    {PLATFORM_LABEL[p]}
                  </th>
                ))}
                <th className="r">통합</th>
                <th>1위 브랜드</th>
                <th className="r">인용</th>
                <th className="r">답변</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={r.active ? "" : "off"}>
                  <td>
                    <Link href={`/by-prompt/${r.id}?${q}`}>{r.text}</Link>
                    {r.tags.length > 0 && <div className="muted small">{r.tags.join(" · ")}</div>}
                  </td>
                  {PLATFORMS.map((p) => {
                    const x = r.byPlatform.find((b) => b.platform === p);
                    return (
                      <td key={p} className="r">
                        {pct(x?.exposure)}
                      </td>
                    );
                  })}
                  <td className="r strong">{pct(r.exposure)}</td>
                  <td>{r.topBrand ? `${r.topBrand.name}${r.topBrand.isOwn ? " (자사)" : ""}` : "–"}</td>
                  <td className="r">{r.citations}</td>
                  <td className="r">
                    <SampleNote {...r.sample} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
