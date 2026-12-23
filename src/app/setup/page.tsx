import { and, asc, count, desc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { brands, DOMAIN_TYPES, domainLabels, prompts, sites as sitesTable } from "@/db/schema";
import { loadSettingsView, perplexityApi } from "@/settings";
import {
  deleteApiKey,
  deleteDomainLabel,
  saveApiKey,
  saveBrand,
  saveDomainLabel,
  saveRunSettings,
  saveSite,
  setBrandActive,
  setSiteActive,
} from "../actions";
import type { SearchParams } from "../filters";
import { currentSite } from "../site-context";
import { PLATFORM_LABEL, TYPE_LABEL } from "../format";
import { Select } from "../select";
import { ActionForm } from "../ui";
import { saveInstructions } from "../start/actions";
import { DEFAULT_INSTRUCTIONS } from "@/suggest/instructions";

export const dynamic = "force-dynamic";

const KEY_SOURCE = { env: "환경 변수", saved: "저장됨(암호화)", gateway: "AI 게이트웨이", none: "없음" } as const;
const MODEL_SOURCE = { env: "환경 변수", saved: "저장값", default: "기본값" } as const;

export default async function SetupPage({ searchParams }: { searchParams: SearchParams }) {
  const { db } = getDb();
  const { site, sites } = await currentSite(await searchParams);
  const [view, brandRows, labels, perSite] = await Promise.all([
    loadSettingsView(),
    db
      .select()
      .from(brands)
      .where(eq(brands.siteId, site.id))
      .orderBy(desc(brands.isOwn), desc(brands.active), asc(brands.id)),
    db.select().from(domainLabels).orderBy(asc(domainLabels.type), asc(domainLabels.domain)),
    // 정기 실행은 켜진 사이트의 켜진 질문을 전부 묻는다.
    db
      .select({ id: sitesTable.id, name: sitesTable.name, prompts: count() })
      .from(prompts)
      .innerJoin(sitesTable, eq(sitesTable.id, prompts.siteId))
      .where(and(eq(prompts.active, true), eq(sitesTable.active, true)))
      .groupBy(sitesTable.id, sitesTable.name)
      .orderBy(sitesTable.id),
  ]);
  const ready = view.platforms.filter((p) => p.keySource !== "none").length;
  const activePrompts = perSite.reduce((n, s) => n + s.prompts, 0);
  const callsPerRun = activePrompts * ready * view.samples;

  return (
    <>
      <h1>설정</h1>

      <section className="block">
        <h2>API 키</h2>
        {!view.appSecretOk && (
          <p className="note err">
            APP_SECRET 이 없거나 32자보다 짧아 화면에서 키를 저장할 수 없습니다. .env 에 넣거나 키를 환경 변수로 주세요.
          </p>
        )}
        <div className="cards">
          {view.platforms.map((p) => (
            <ActionForm key={p.platform} action={saveApiKey} className="card">
              <input type="hidden" name="platform" value={p.platform} />
              <h3>{PLATFORM_LABEL[p.platform]}</h3>
              <p className="muted">키: {KEY_SOURCE[p.keySource]}</p>
              <label>
                새 키
                <input
                  name="apiKey"
                  type="password"
                  autoComplete="off"
                  placeholder={
                    p.keySource === "env" ? "환경 변수 값을 씁니다" : p.keySource === "gateway" ? "게이트웨이가 키를 갖고 있습니다" : "붙여넣기"
                  }
                  disabled={!view.appSecretOk || p.keySource === "env" || p.keySource === "gateway"}
                />
              </label>
              <label>
                {p.platform === "perplexity" && perplexityApi() === "agent" ? "effort" : "모델"} ({MODEL_SOURCE[p.modelSource]})
                <input name="model" defaultValue={p.modelSource === "saved" ? p.model : ""} placeholder={p.model} />
              </label>
              <button type="submit">저장</button>
            </ActionForm>
          ))}
        </div>
        <div className="row">
          {view.platforms
            .filter((p) => p.keySource === "saved")
            .map((p) => (
              <form key={p.platform} action={deleteApiKey}>
                <input type="hidden" name="platform" value={p.platform} />
                <button className="link">{PLATFORM_LABEL[p.platform]} 저장 키 삭제</button>
              </form>
            ))}
        </div>
      </section>

      <section className="block">
        <h2>AI 게이트웨이(라우터)</h2>
        {view.gateway.url ? (
          <>
            <p className="note ok">
              켜짐. 아래 플랫폼은 API 키 대신 게이트웨이 토큰으로 게이트웨이를 거쳐 부릅니다.
              {!view.gateway.tokenSet && <span className="r-fail"> AI_GATEWAY_TOKEN 이 없어 실행이 멈춥니다.</span>}
            </p>
            <table>
              <tbody>
                {view.gateway.platforms.map((p) => (
                  <tr key={p}>
                    <td>{PLATFORM_LABEL[p]}</td>
                    <td className="url">{view.gateway.baseUrls[p]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : (
          <p className="muted">꺼짐. 위의 API 키로 각 플랫폼을 직접 부릅니다.</p>
        )}
        <p className="help">
          키를 모아 둔 게이트웨이를 거쳐 부르려면 환경 변수 AI_GATEWAY_URL, AI_GATEWAY_TOKEN 을 줍니다(README 의 AI 게이트웨이). 보내는 곳이
          바뀌는 설정이라 화면에서는 바꾸지 않습니다.
        </p>
      </section>

      <section className="block">
        <h2>실행</h2>
        <ActionForm action={saveRunSettings} className="inline">
          <label>
            같은 질문을 몇 번 물을지
            <input name="samples" type="number" min={1} max={20} defaultValue={view.samples} disabled={view.envOverrides.samples} />
          </label>
          <label>
            자동 실행 간격 (시간, 0이면 끔)
            <input name="interval" type="number" min={0} defaultValue={view.intervalHours} disabled={view.envOverrides.interval} />
          </label>
          <label>
            자동 실행 시각 (0~23시, 비우면 아무 때나)
            <input
              name="hour"
              type="number"
              min={0}
              max={23}
              defaultValue={view.scheduleHour ?? ""}
              disabled={view.envOverrides.hour}
            />
          </label>
          <button type="submit">저장</button>
        </ActionForm>
        <p className="muted">
          한 번 실행하면 질문 {activePrompts}개를 플랫폼 {ready}곳에 {view.samples}번씩, 모두{" "}
          <strong>{callsPerRun}번</strong> 물어봅니다. 웹 검색 요금이 물을 때마다 따로 붙습니다.
        </p>
        {perSite.length > 1 && (
          <p className="muted">
            사이트별:{" "}
            {perSite.map((s) => `${s.name} ${s.prompts * ready * view.samples}번(질문 ${s.prompts}개)`).join(", ")}
          </p>
        )}
        <p className="muted">
          자동 실행 시각을 정하면 간격을 하루 단위로 맞춰 그날 그 시각이 지나면 실행합니다. 시간대는 {view.timeZone} 입니다(TZ 환경 변수로 바꿈).
        </p>
      </section>

      <section className="block">
        <h2>사이트</h2>
        <p className="muted">
          같은 회사라도 도메인과 손님이 다른 웹사이트는 사이트로 나눕니다. 브랜드, 질문, 사이트 진단은 사이트마다 따로 두고, 지표도 사이트 안에서만
          셉니다. 대표 주소는 질문 추천이 읽고 위생 감사가 사이트를 읽기 시작하는 곳입니다. 다른 도메인으로 바꾸거나 http 와 https 를 바꾸면 다음 위생 감사는
          지난 결과와 견주지 않습니다. 사이트는 지우지 않고 끕니다.
        </p>
        <p className="muted">페이지 언어는 위생 감사가 html lang 을 견줄 값입니다. 비우면 있는지만 봅니다.</p>
        <div className="brand-list">
          {sites.map((s) => (
            <div key={s.id} className={s.active ? "brand-row" : "brand-row off"}>
              <ActionForm action={saveSite} className="brand-form site-form">
                <input type="hidden" name="id" value={s.id} />
                <input name="name" defaultValue={s.name} aria-label="사이트 이름" />
                <input name="url" defaultValue={s.url ?? ""} placeholder="https://example.com" aria-label="대표 주소" />
                <input name="lang" defaultValue={s.lang ?? ""} placeholder="ko" aria-label="페이지 언어" />
                <button type="submit">저장</button>
              </ActionForm>
              <form action={setSiteActive}>
                <input type="hidden" name="id" value={s.id} />
                <input type="hidden" name="active" value={String(!s.active)} />
                <button className="link">{s.active ? "끄기" : "켜기"}</button>
              </form>
            </div>
          ))}
          <div className="brand-row">
            <ActionForm action={saveSite} className="brand-form site-form">
              <input name="name" placeholder="새 사이트 이름" aria-label="사이트 이름" />
              <input name="url" placeholder="https://example.com" aria-label="대표 주소" />
              <input name="lang" placeholder="ko" aria-label="페이지 언어" />
              <button type="submit">추가</button>
            </ActionForm>
          </div>
        </div>
      </section>

      <section className="block">
        <h2>브랜드 · {site.name}</h2>
        <p className="muted">
          별칭은 답변에서 찾을 이름들(쉼표로 구분), 도메인은 인용을 브랜드로 묶을 주소입니다. 하위 도메인도 함께 묶입니다.
        </p>
        <div className="brand-list">
          <div className="brand-head muted">
            <span>이름</span>
            <span>자사</span>
            <span>별칭</span>
            <span>도메인</span>
            <span />
            <span />
          </div>
          {brandRows.map((b) => (
            <div key={b.id} className={b.active ? "brand-row" : "brand-row off"}>
              <ActionForm action={saveBrand} className="brand-form">
                <input type="hidden" name="id" value={b.id} />
                <input name="name" defaultValue={b.name} aria-label="이름" />
                <label className="own-check">
                  <input type="checkbox" name="isOwn" defaultChecked={b.isOwn} />
                  <span>자사</span>
                </label>
                <input name="aliases" defaultValue={b.aliases.join(", ")} aria-label="별칭" />
                <input name="domains" defaultValue={b.domains.join(", ")} aria-label="도메인" />
                <button type="submit">저장</button>
              </ActionForm>
              <form action={setBrandActive}>
                <input type="hidden" name="id" value={b.id} />
                <input type="hidden" name="active" value={String(!b.active)} />
                <button className="link">{b.active ? "끄기" : "켜기"}</button>
              </form>
            </div>
          ))}
          <div className="brand-row">
            <ActionForm action={saveBrand} className="brand-form">
              <input type="hidden" name="site" value={site.id} />
              <input name="name" placeholder="새 브랜드" aria-label="이름" />
              <label className="own-check">
                <input type="checkbox" name="isOwn" />
                <span>자사</span>
              </label>
              <input name="aliases" placeholder="별칭1, 별칭2" aria-label="별칭" />
              <input name="domains" placeholder="example.com" aria-label="도메인" />
              <button type="submit">추가</button>
            </ActionForm>
          </div>
        </div>
      </section>

      <section className="block">
        <h2>AI 추천 지시문</h2>
        <p className="muted">
          질문 추천에서 AI 에게 주는 지시문입니다. 회사 정보와 금지 규칙(우리 이름 넣지 않기 등)은 뒤에 자동으로 붙고, 결과는
          규칙으로 한 번 더 거릅니다.
        </p>
        <form action={saveInstructions}>
          <textarea name="instructions" rows={7} className="full" defaultValue={view.instructions ?? DEFAULT_INSTRUCTIONS} />
          <div className="row">
            <button type="submit">저장</button>
            <button type="submit" name="reset" value="1" className="link">
              기본값으로
            </button>
          </div>
        </form>
      </section>

      <section className="block">
        <h2>인용 사이트 분류</h2>
        <p className="muted">
          AI 답변이 인용한 사이트를 뉴스·블로그·쇼핑몰로 나눠 인용 출처 화면에 보여줍니다. 우리·경쟁사 사이트는 위의 브랜드에서
          정하고, 여기 없는 사이트는 기타로 셉니다. 하위 주소도 같이 묶입니다(blog.naver.com 을 넣으면 m.blog.naver.com 도).
        </p>
        <ActionForm action={saveDomainLabel} className="inline">
          <label>
            사이트 주소
            <input name="domain" placeholder="예: news.example.com" />
          </label>
          <div className="field">
            분류
            <Select name="type" label="분류" defaultValue="media" options={DOMAIN_TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] ?? t }))} />
          </div>
          <button type="submit">추가</button>
        </ActionForm>
        <details>
          <summary className="muted">분류된 사이트 {labels.length}개 보기</summary>
          <ul className="chips">
          {labels.map((l) => (
            <li key={l.domain}>
              <span className="muted">{TYPE_LABEL[l.type]}</span> {l.domain}
              <form action={deleteDomainLabel}>
                <input type="hidden" name="domain" value={l.domain} />
                <button className="link" aria-label={`${l.domain} 삭제`}>
                  ×
                </button>
              </form>
            </li>
          ))}
        </ul>
        </details>
      </section>
    </>
  );
}
