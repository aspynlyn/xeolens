import Link from "next/link";
import { listExceptions } from "@/admin/hygiene";
import { loadOwnDomains } from "@/geo/audit";
import { toLines } from "@/geo/hygiene/lines";
import { NOTICE_PENDING } from "@/geo/hygiene/notify";
import { getHygieneReport, getHygieneRuns, latestHygieneId } from "@/geo/hygiene/queries";
import { isOff } from "@/geo/hygiene/run";
import { showPath } from "@/geo/hygiene/url";
import { getAudits } from "@/geo/queries";
import { toDay } from "@/metrics/filter";
import type { HygieneExceptionOut, HygieneFindingOut, HygieneSeverity, HygieneState, HygieneSummary } from "@/metrics/types";
import { requestAudit } from "../actions";
import type { SearchParams } from "../filters";
import { dateTime, HYGIENE_LABEL, SEVERITY_CLASS, SEVERITY_LABEL, STATUS_LABEL } from "../format";
import { Select } from "../select";
import { currentSite } from "../site-context";
import { ActionForm } from "../ui";
import { addException, setExceptionActive } from "./actions";

export const dynamic = "force-dynamic";

const SEVERITIES: HygieneSeverity[] = ["error", "warn", "info"];
const RULE_OPTIONS = [{ value: "*", label: "모든 문제" }, ...Object.entries(HYGIENE_LABEL).map(([value, label]) => ({ value, label }))];

function Place({ path, base }: { path: string; base: string | null }) {
  if (path === "@site") return <>사이트 전체</>;
  if (!base) return <>{showPath(path)}</>;
  return (
    <a href={base + path} rel="noreferrer" target="_blank">
      {showPath(path)}
    </a>
  );
}

/** all 이 아니면 같은 틀의 문제를 묶고 limit 줄에서 자른다 */
function Findings({ findings, base, limit, all, allHref }: { findings: HygieneFindingOut[]; base: string | null; limit: number; all: boolean; allHref: string }) {
  const lines = toLines(findings, all);
  const shown = all ? lines : lines.slice(0, limit);
  const hidden = findings.length - shown.reduce((n, l) => n + l.count, 0);
  return (
    <>
      <table>
        <thead>
          <tr>
            <th>등급</th>
            <th>문제</th>
            <th>위치</th>
            <th>내용</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((l) => (
            <tr key={`${l.rule} ${l.template} ${l.paths[0]}`}>
              <td>
                <span className={`result ${SEVERITY_CLASS[l.severity]}`}>{SEVERITY_LABEL[l.severity]}</span>
              </td>
              <td className="problem">{HYGIENE_LABEL[l.rule]}</td>
              <td className="url">
                <div>
                  {l.count > 1 && (
                    <div>
                      {showPath(l.template ?? "")} <span className="muted small">{l.count}건, 예:</span>
                    </div>
                  )}
                  {l.paths.map((p) => (
                    <div key={p}>
                      <Place path={p} base={base} />
                    </div>
                  ))}
                </div>
              </td>
              <td className="small detail">{l.detail ?? "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!all && (hidden > 0 || shown.some((l) => l.count > l.paths.length)) && (
        <p className="note">
          {hidden > 0 && `외 ${hidden}건 · `}
          <Link href={allHref}>모두 보기</Link>
        </p>
      )}
    </>
  );
}

function exceptionEffect(e: HygieneExceptionOut, summary: HygieneSummary | null): string {
  const hit = summary?.exceptionHits.find((h) => h.id === e.id);
  if (hit?.hits) return `${hit.hits}건 숨김`;
  if (!e.active) return "–";
  if (e.until && e.until < toDay(new Date())) return "기한 지남";
  return hit ? "숨긴 것 없음" : "다음 감사부터";
}

export default async function HygienePage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const asked = Number([params.id].flat()[0]);
  const all = [params.all].flat()[0] === "1";
  const { site } = await currentSite(params);
  const [own, audits, runs, latest, exceptions] = await Promise.all([
    loadOwnDomains(site.id),
    getAudits(10, site.id),
    getHygieneRuns(site.id, 20),
    latestHygieneId(site.id, true),
    listExceptions(site.id),
  ]);
  const id = Number.isInteger(asked) && asked > 0 ? asked : latest;
  const found = id ? await getHygieneReport(id) : null;
  const report = found?.run.siteId === site.id ? found : null;
  const run = report?.run;
  const summary = run?.summary ?? null;
  const first = !!summary && run?.baselineAuditId === null;
  const off = isOff();
  const running = runs.some((r) => r.status === "running");
  const busy = running || audits.some((a) => a.status === "queued" || a.status === "running");
  const lastDone = runs.find((r) => r.status !== "running");

  const inState = (state: HygieneState) => report?.findings.filter((f) => f.state === state) ?? [];
  const open = inState("open");
  const carried = inState("carried");
  const resolved = new Map<HygieneFindingOut["rule"], number>();
  for (const f of inState("resolved")) resolved.set(f.rule, (resolved.get(f.rule) ?? 0) + 1);
  const list = { base: run?.base ?? null, all, allHref: `/hygiene?site=${site.id}&id=${id}&all=1` };
  const hiddenByException = inState("suppressed").length + inState("newly_suppressed").length;

  return (
    <>
      <h1>위생 감사</h1>
      <p className="muted">
        사이트맵의 모든 페이지를 읽어 제목·설명·대표 주소·링크·공유 정보의 문제를 찾고, 지난 감사와 견줘 새로 생긴 것을 먼저 보여줍니다. 통과율에는 넣지
        않습니다. 사이트 진단을 돌리면 이어서 돕니다.
      </p>
      {off ? (
        <p className="note">위생 감사가 꺼져 있습니다(AUDIT_HYGIENE_MAX_PAGES=0)</p>
      ) : own.length === 0 ? (
        <p className="note err">
          자사 브랜드에 도메인이 없어 진단할 사이트가 없습니다. <Link href={`/setup?site=${site.id}`}>설정</Link>에서 자사 브랜드 도메인을 넣어 주세요.
        </p>
      ) : (
        <form action={requestAudit} className="inline">
          <input type="hidden" name="site" value={site.id} />
          <button type="submit" disabled={busy}>
            지금 진단
          </button>
          {busy && !running && <span className="muted">대기 중이거나 도는 진단이 있습니다. 새로고침하면 진행 상황이 보입니다</span>}
        </form>
      )}

      {running && <p className="note">감사가 도는 중입니다. 끝나면 결과가 바뀝니다.</p>}
      {lastDone?.status === "failed" && lastDone.auditId !== run?.auditId && (
        <p className="note err">
          마지막 감사(#{lastDone.auditId})는 실패했습니다: {(lastDone.error ?? "이유 없음").replace(/\.$/, "")}.{summary && ` 아래는 #${run?.auditId} 결과입니다.`}
        </p>
      )}
      {lastDone?.notifyError === NOTICE_PENDING ? (
        <p className="note">알림을 아직 보내지 않았습니다</p>
      ) : (
        lastDone?.notifyError && <p className="note err">알림을 보내지 못했습니다: {lastDone.notifyError}</p>
      )}
      {first && (
        <p className="note">비교할 지난 감사가 없습니다. 이번 결과를 기준으로 삼고, 다음 감사부터 새로 생긴 문제를 가려냅니다.</p>
      )}

      {run ? (
        <p>
          <span className={`status s-${run.status}`}>{STATUS_LABEL[run.status]}</span>{" "}
          <span className="muted">
            감사 #{run.auditId} · {dateTime(run.finishedAt ?? run.startedAt)} · {run.trigger === "schedule" ? "정기" : "수동"}
            {run.baselineAuditId && ` · 비교 기준 #${run.baselineAuditId}`}
            {run.error && ` · ${run.error}`}
          </span>
        </p>
      ) : (
        <p className="note">{id ? `이 사이트에는 #${id} 감사가 없습니다` : "아직 끝난 위생 감사가 없습니다"}</p>
      )}

      {summary && (
        <>
          <div className="cards stats">
            <div className="card">
              <div className="card-head">새로 생김</div>
              <div className="big key">{first ? "–" : summary.new}</div>
            </div>
            <div className="card">
              <div className="card-head">해소</div>
              <div className="big">{first ? "–" : summary.resolved}</div>
            </div>
            <div className="card" title="새로 생긴 것과 남아 있는 것만 셉니다. 보류와 예외는 뺍니다">
              <div className="card-head">오류 / 경고 / 참고</div>
              <div className="big fit">
                <span className="r-fail">{summary.error}</span> / <span className="r-warn">{summary.warn}</span> / <span className="r-info">{summary.info}</span>
              </div>
              {hiddenByException > 0 && <span className="muted">예외로 숨김 {hiddenByException}</span>}
            </div>
            <div className="card">
              <div className="card-head">사이트맵 / 읽은 페이지</div>
              <div className="big fit">
                {summary.sitemap} / {summary.crawled}
              </div>
            </div>
            <div className="card" title="응답을 못 받았거나, 5xx·403 처럼 내용을 볼 수 없었거나, robots.txt 가 막아 읽지 않은 페이지">
              <div className="card-head">판정 못 함</div>
              <div className="big">{summary.unjudged}</div>
            </div>
          </div>

          {!first && (
            <section className="block">
              <h2>이번에 새로 생긴 문제</h2>
              {summary.new === 0 ? <p className="muted">새로 생긴 문제가 없습니다</p> : <Findings {...list} findings={inState("new")} limit={30} />}
            </section>
          )}

          {(resolved.size > 0 || summary.newlySuppressed > 0) && (
            <section className="block">
              <h2>해소됨</h2>
              {resolved.size > 0 && (
                <table>
                  <thead>
                    <tr>
                      <th>문제</th>
                      <th className="r">건수</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...resolved].map(([rule, n]) => (
                      <tr key={rule}>
                        <td>{HYGIENE_LABEL[rule]}</td>
                        <td className="r">{n}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {summary.newlySuppressed > 0 && <p className="note">예외로 새로 숨김 {summary.newlySuppressed}건. 고쳐진 것이 아닙니다.</p>}
            </section>
          )}

          <section className="block">
            <h2>남아 있는 문제</h2>
            {open.length === 0 && <p className="muted">남아 있는 문제가 없습니다</p>}
            {SEVERITIES.map((s) => {
              const own = open.filter((f) => f.severity === s);
              return (
                own.length > 0 && (
                  <details key={s} open={all}>
                    <summary>
                      <span className={SEVERITY_CLASS[s]}>{SEVERITY_LABEL[s]}</span> {own.length}건
                    </summary>
                    <Findings {...list} findings={own} limit={40} />
                  </details>
                )
              );
            })}
          </section>

          {carried.length > 0 && (
            <section className="block">
              <h2>판정을 보류한 지난 문제</h2>
              <p className="muted">이번에 확인하지 못해 해소로 세지 않았습니다.</p>
              <Findings {...list} findings={carried} limit={40} />
            </section>
          )}

          {(summary.unjudged > 0 || summary.skippedRules.length > 0 || summary.notes.length > 0) && (
            <section className="block">
              <h2>이번 감사에서 확인하지 못한 것</h2>
              {summary.unjudgedPages.length > 0 && (
                <details>
                  <summary>페이지 {summary.unjudged}쪽</summary>
                  <table>
                    <thead>
                      <tr>
                        <th>페이지</th>
                        <th>이유</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.unjudgedPages.map((p) => (
                        <tr key={p.path}>
                          <td className="url">
                            <Place path={p.path} base={list.base} />
                          </td>
                          <td>{p.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {summary.unjudged > summary.unjudgedPages.length && <p className="note">외 {summary.unjudged - summary.unjudgedPages.length}쪽</p>}
                </details>
              )}
              <ul>
                {summary.skippedRules.map((r) => (
                  <li key={r.rule}>
                    {HYGIENE_LABEL[r.rule]} <span className="muted">판정 건너뜀: {r.reason}</span>
                  </li>
                ))}
                {summary.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <section className="block">
        <h2>예외</h2>
        {exceptions.length > 0 && (
          <table>
            <thead>
              <tr>
                <th>문제</th>
                <th>경로</th>
                <th>이유</th>
                <th>기한</th>
                <th>이번 감사</th>
                <th data-label="" aria-label="켜기·끄기" />
              </tr>
            </thead>
            <tbody>
              {exceptions.map((e) => (
                <tr key={e.id} className={e.active ? undefined : "off"}>
                  <td className="problem">{e.rule === "*" ? "모든 문제" : HYGIENE_LABEL[e.rule]}</td>
                  <td className="url">{showPath(e.path)}</td>
                  <td className="detail">{e.reason}</td>
                  <td className="nowrap">{e.until ?? "–"}</td>
                  <td className="nowrap">{exceptionEffect(e, summary)}</td>
                  <td className="r nowrap">
                    <form action={setExceptionActive}>
                      <input type="hidden" name="id" value={e.id} />
                      <input type="hidden" name="active" value={String(!e.active)} />
                      <button className="link">{e.active ? "끄기" : "켜기"}</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <ActionForm action={addException} className="inline">
          <input type="hidden" name="site" value={site.id} />
          <div className="field">
            문제
            <Select name="rule" label="문제" defaultValue="*" options={RULE_OPTIONS} />
          </div>
          <label>
            경로
            <input name="path" placeholder="/event/**" required />
          </label>
          <label>
            이유
            <input name="reason" required maxLength={500} />
          </label>
          <label>
            기한(선택)
            <input name="until" type="date" />
          </label>
          <button type="submit">추가</button>
        </ActionForm>
        <p className="help">
          <code>*</code> 는 한 칸, <code>**</code> 는 아래 전부. 예: /event/**. 사이트 전체 문제는 @site. 다음 감사부터 적용됩니다.
        </p>
      </section>

      {runs.length > 0 && (
        <section className="block">
          <h2>감사 이력</h2>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th className="r">#</th>
                  <th>상태</th>
                  <th>시작</th>
                  <th className="r">사이트맵</th>
                  <th className="r">읽음</th>
                  <th className="r">오류</th>
                  <th className="r">경고</th>
                  <th className="r">참고</th>
                  <th className="r">새로 생김</th>
                  <th className="r">해소</th>
                  <th>메모</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.auditId}>
                    <td className="r">
                      <Link href={`/hygiene?site=${site.id}&id=${r.auditId}`}>{r.auditId}</Link>
                    </td>
                    <td className="nowrap">
                      <span className={`status s-${r.status}`}>{STATUS_LABEL[r.status]}</span>
                    </td>
                    <td className="nowrap">{dateTime(r.startedAt)}</td>
                    <td className="r">{r.summary?.sitemap ?? "–"}</td>
                    <td className="r">{r.summary?.crawled ?? "–"}</td>
                    <td className="r">{r.summary?.error ?? "–"}</td>
                    <td className="r">{r.summary?.warn ?? "–"}</td>
                    <td className="r">{r.summary?.info ?? "–"}</td>
                    <td className="r">{(r.baselineAuditId && r.summary?.new) ?? "–"}</td>
                    <td className="r">{(r.baselineAuditId && r.summary?.resolved) ?? "–"}</td>
                    <td className="small">{[r.error, r.notifyError && `알림 ${r.notifyError === NOTICE_PENDING ? "" : "실패: "}${r.notifyError}`].filter(Boolean).join(" · ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
