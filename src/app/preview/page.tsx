import { getHygienePreview, getHygieneRun, latestHygieneId } from "@/geo/hygiene/queries";
import { showPath } from "@/geo/hygiene/url";
import type { PreviewCard } from "@/metrics/types";
import type { SearchParams } from "../filters";
import { dateTime } from "../format";
import { currentSite } from "../site-context";

export const dynamic = "force-dynamic";

const NO_IMAGE = { missing: "이미지 없음", broken: "이미지가 열리지 않음", unknown: "이미지 확인 못 함" } as const;

function Clamp({ lines, text, empty, className = "" }: { lines: number; text: string; empty: string; className?: string }) {
  return (
    <div className={`clamp ${text ? className : "muted"}`} style={{ "--lines": lines } as React.CSSProperties}>
      {text || empty}
    </div>
  );
}

function SearchCard({ card, host }: { card: PreviewCard; host: string }) {
  return (
    <div className="serp">
      <div className="muted small">{[host, ...showPath(card.path).split("?")[0]!.split("/").filter(Boolean)].join(" › ")}</div>
      <Clamp lines={1} text={card.title} empty="제목 없음" className="serp-title" />
      <Clamp lines={2} text={card.description} empty="설명 없음" className="small" />
    </div>
  );
}

function ShareCard({ card, host }: { card: PreviewCard; host: string }) {
  return (
    <figure>
      <div className="share">
        <div className="share-img">
          {card.image === "ok" ? <img src={card.ogImage} loading="lazy" referrerPolicy="no-referrer" alt="" /> : NO_IMAGE[card.image]}
        </div>
        <div className="share-body">
          <div className="muted small">{host}</div>
          <Clamp lines={2} text={card.ogTitle} empty="제목 없음" className="strong" />
          <Clamp lines={3} text={card.ogDescription} empty="설명 없음" className="small" />
        </div>
      </div>
      <figcaption>
        <a href={card.url} rel="noreferrer" target="_blank">
          {showPath(card.path)}
        </a>
        {card.members > 1 && <span className="muted"> · 같은 틀 {card.members}쪽</span>}
      </figcaption>
    </figure>
  );
}

export default async function PreviewPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const asked = Number([params.id].flat()[0]);
  const { site } = await currentSite(params);
  const id = Number.isInteger(asked) && asked > 0 ? asked : await latestHygieneId(site.id, true);
  const run = id ? await getHygieneRun(id) : null;
  const mine = run?.siteId === site.id ? run : null;
  const preview = mine ? await getHygienePreview(mine.auditId) : null;
  const host = preview ? new URL(preview.base).host : "";

  return (
    <>
      <h1>공유 미리보기</h1>
      <p className="muted">저장된 감사에서 틀마다 한 장씩 뽑아, 검색 결과와 메신저에 어떻게 보이는지 그립니다.</p>
      {mine && (
        <p className="muted">
          감사 #{mine.auditId} · {dateTime(mine.finishedAt ?? mine.startedAt)}
        </p>
      )}
      {!preview ? (
        <p className="note">{mine?.status === "running" ? "감사가 도는 중입니다. 끝나면 미리보기가 나옵니다" : mine ? "이 감사는 끝까지 돌지 못해 미리보기가 없습니다" : id ? `이 사이트에는 #${id} 감사가 없습니다` : "아직 끝난 위생 감사가 없습니다"}</p>
      ) : (
        <>
          {(preview.truncated > 0 || preview.skippedTemplates > 0) && (
            <p className="note">
              {[
                preview.truncated > 0 && `카드가 많아 틀 ${preview.truncated}개는 뺐습니다`,
                preview.skippedTemplates > 0 && `보여 줄 페이지가 없는 틀 ${preview.skippedTemplates}개`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
          <section className="block">
            <h2>검색 결과</h2>
            <div className="previews">
              {preview.cards.map((c) => (
                <SearchCard key={c.path} card={c} host={host} />
              ))}
            </div>
          </section>
          <section className="block">
            <h2>공유 카드</h2>
            <div className="previews">
              {preview.cards.map((c) => (
                <ShareCard key={c.path} card={c} host={host} />
              ))}
            </div>
          </section>
          {preview.sameAsHomeTotal > 0 && (
            <section className="block">
              <h2>첫 페이지와 같은 카드가 나오는 페이지</h2>
              <div className="previews">
                {preview.sameAsHome.map((c) => (
                  <ShareCard key={c.path} card={c} host={host} />
                ))}
              </div>
              {preview.sameAsHomeTotal > preview.sameAsHome.length && <p className="note">외 {preview.sameAsHomeTotal - preview.sameAsHome.length}쪽</p>}
            </section>
          )}
        </>
      )}
    </>
  );
}
