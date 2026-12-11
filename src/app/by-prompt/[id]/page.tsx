import Link from "next/link";
import { notFound } from "next/navigation";
import { siteOfPrompt } from "@/admin/prompts";
import { filterQuery } from "@/metrics/filter";
import { getPromptDetail } from "@/metrics/queries";
import { FilterBar, readFilter, SampleNote, type SearchParams } from "../../filters";
import { dateTime, PLATFORM_LABEL, pct, TYPE_LABEL } from "../../format";

export const dynamic = "force-dynamic";

export default async function PromptDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: SearchParams;
}) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1) notFound();
  // 질문 상세의 사이트는 질문에서 정해진다.
  const siteId = await siteOfPrompt(id);
  if (siteId === null) notFound();
  const { filter, error } = await readFilter(searchParams, siteId);
  const d = await getPromptDetail(id, filter);
  if (!d) notFound();

  return (
    <>
      <h1>
        <Link href={`/by-prompt?${filterQuery(filter)}`} className="h1-back" aria-label="질문별로 돌아가기">
          ←
        </Link>
        {d.prompt.text}
      </h1>
      <FilterBar filter={filter} error={error} />
      <p>
        노출률 <strong>{pct(d.prompt.exposure)}</strong> · <SampleNote {...d.prompt.sample} />
      </p>

      {d.answers.map((a) => (
        <article key={a.id} className="answer">
          <header>
            <strong>{PLATFORM_LABEL[a.platform]}</strong>
            <span className="muted">
              {a.model} · 표본 {a.sampleNo} · 실행 {a.runId} · {dateTime(a.createdAt)}
            </span>
          </header>
          {a.error ? (
            <p className="note err">호출 실패: {a.error}</p>
          ) : (
            <>
              <p>
                언급:{" "}
                {a.mentions.length
                  ? a.mentions.map((m) => `${m.rank}. ${m.brandName}${m.isOwn ? "(자사)" : ""}`).join("  ")
                  : "추적 브랜드 없음"}
              </p>
              {a.citations.length > 0 && (
                <ol className="cites">
                  {a.citations.map((c) => (
                    <li key={c.position}>
                      <span className={`tag t-${c.type}`}>{TYPE_LABEL[c.type] ?? c.type}</span>{" "}
                      <a href={c.url} target="_blank" rel="noreferrer noopener">
                        {c.title ?? c.domain}
                      </a>{" "}
                      <span className="muted small">{c.domain}</span>
                    </li>
                  ))}
                </ol>
              )}
              <details>
                <summary>답변 원문</summary>
                <pre className="text">{a.text}</pre>
              </details>
            </>
          )}
        </article>
      ))}
      {d.answers.length === 0 && <p className="muted">이 기간에 이 질문의 답변 없음</p>}
    </>
  );
}
