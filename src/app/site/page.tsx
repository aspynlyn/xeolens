import Link from "next/link";
import { loadOwnDomains } from "@/geo/audit";
import { SEO_CHECKS } from "@/geo/checks";
import { getAuditReport, getAudits, latestAuditId } from "@/geo/queries";
import type { AuditCheck, AuditFindingOut, AuditPageOut, AuditReport } from "@/metrics/types";
import { requestAudit } from "../actions";
import type { SearchParams } from "../filters";
import { currentSite } from "../site-context";
import {
  CHECK_HELP,
  CHECK_LABEL,
  CRAWLER_ROLE_LABEL,
  dateTime,
  deltaPct,
  PLATFORM_LABEL,
  pct,
  RESULT_LABEL,
  STATUS_LABEL,
} from "../format";

export const dynamic = "force-dynamic";

const isSeo = (check: AuditCheck) => (SEO_CHECKS as readonly string[]).includes(check);
const isIssue = (f: AuditFindingOut) => f.result === "fail" || f.result === "warn";

/** 판정 상세를 한 줄로. 값이 없으면 빈 문자열 */
function describe(f: AuditFindingOut): string {
  const d = f.detail ?? {};
  switch (f.check) {
    case "ai_crawler_access": {
      const blocked = (d.blocked as { agent: string; role: string }[] | undefined) ?? [];
      const judged = blocked.filter((b) => b.role !== "training");
      return judged.length ? `막힘: ${judged.map((b) => b.agent).join(", ")}` : "";
    }
    case "snippet_controls":
      return ((d.directives as string[] | undefined) ?? []).join(", ");
    case "server_text":
      return `본문 ${d.textLength ?? "–"}자${d.appShell ? " · 빈 앱 뿌리만 있음" : ""}`;
    case "structured_data":
      return f.result === "fail" ? `깨진 블록 ${d.errors}개` : ((d.types as string[] | undefined) ?? []).join(", ");
    case "page_fetch":
      return [d.status ? `응답 ${d.status}` : "", (d.error as string | null) ?? "", (d.note as string | undefined) ?? ""].filter(Boolean).join(" · ");
    case "heading_structure":
      return `H2 ${d.h2 ?? 0} · H3 ${d.h3 ?? 0}`;
    case "robots_txt":
      return (d.note as string | undefined) ?? "";
    case "llms_txt":
      return d.present === null ? "확인 못 함" : d.present ? "있음" : "없음";
    case "seo_title":
    case "seo_description":
      return d.missing ? "없음" : d.duplicates ? `같은 페이지 ${d.duplicates}개 더 있음` : "";
    case "seo_h1":
      return d.h1 === 0 ? "없음" : "";
    case "seo_canonical":
      return (d.note as string | undefined) ?? "";
    case "seo_internal_links":
      return d.broken ? `깨진 링크 ${d.broken}개: ${((d.urls as string[] | undefined) ?? []).join(", ")}` : "";
    default:
      return "";
  }
}

function CheckTable({ checks }: { checks: AuditReport["checks"] }) {
  return (
    <table>
      <thead>
        <tr>
          <th>검사</th>
          <th className="r r-fail">실패</th>
          <th className="r r-warn">경고</th>
          <th className="r r-pass">통과</th>
          <th className="r">참고</th>
          <th className="r">통과율</th>
        </tr>
      </thead>
      <tbody>
        {checks.map((c) => (
          <tr key={c.check}>
            <td>
              {CHECK_LABEL[c.check]}
              <div className="help">{CHECK_HELP[c.check]}</div>
            </td>
            <td className="r">{c.fail}</td>
            <td className="r">{c.warn}</td>
            <td className="r">{c.pass}</td>
            <td className="r">{c.info}</td>
            <td className="r">{pct(c.passRate)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Result({ r }: { r: string }) {
  return <span className={`result r-${r}`}>{RESULT_LABEL[r] ?? r}</span>;
}

function Issues({ page, seo = false }: { page: AuditPageOut; seo?: boolean }) {
  const own = page.findings.filter((f) => isSeo(f.check) === seo);
  if (!own.length) return <span className="muted">–</span>;
  const issues = own.filter(isIssue);
  if (!issues.length) return <span className="muted">문제 없음</span>;
  return (
    <ul className="chips">
      {issues.map((f) => (
        <li key={f.check} title={describe(f)}>
          <Result r={f.result} /> {CHECK_LABEL[f.check]}
          {describe(f) && <span className="muted small"> {describe(f)}</span>}
        </li>
      ))}
    </ul>
  );
}

export default async function SitePage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const raw = params.id;
  const asked = Number(Array.isArray(raw) ? raw[0] : raw);
  const { site } = await currentSite(params);
  const [own, audits, latest] = await Promise.all([loadOwnDomains(site.id), getAudits(10, site.id), latestAuditId(site.id)]);
  const id = Number.isInteger(asked) && asked > 0 ? asked : latest;
  const report = id ? await getAuditReport(id) : null;
  const busy = audits.some((a) => a.status === "queued" || a.status === "running");
  const cited = report?.pages.filter((p) => p.cited) ?? [];
  const citedWithIssues = cited.filter((p) => p.findings.some((f) => !isSeo(f.check) && isIssue(f)));
  const seoChecks = report?.checks.filter((c) => isSeo(c.check)) ?? [];

  return (
    <>
      <h1>사이트 진단</h1>
      <p className="muted">
        자사 사이트를 AI 검색이 읽고 인용할 수 있는지 규칙으로 보고, SEO 기본 항목도 함께 검사합니다. 자사 브랜드 도메인 안의 페이지만 읽고, 자바스크립트는 돌리지 않습니다.
      </p>
      {own.length === 0 ? (
        <p className="note err">
          자사 브랜드에 도메인이 없어 진단할 사이트가 없습니다. <Link href={`/setup?site=${site.id}`}>설정</Link>에서 자사 브랜드 도메인을 넣어 주세요.
        </p>
      ) : (
        <form action={requestAudit} className="inline">
          <input type="hidden" name="site" value={site.id} />
          <button type="submit" disabled={busy}>
            지금 진단
          </button>
          <span className="muted">
            {busy ? "대기 중이거나 도는 진단이 있습니다. 새로고침하면 진행 상황이 보입니다" : `대상: ${own.join(", ")}`}
          </span>
        </form>
      )}

      {!report ? (
        <p className="note">아직 끝난 진단이 없습니다</p>
      ) : (
        <>
          <p>
            <span className={`status s-${report.audit.status}`}>{STATUS_LABEL[report.audit.status]}</span>{" "}
            <span className="muted">
              진단 #{report.audit.id} · {dateTime(report.audit.finishedAt ?? report.audit.startedAt)} · {report.audit.trigger === "schedule" ? "정기" : "수동"}
              {report.audit.error ? ` · ${report.audit.error}` : ""}
            </span>
          </p>
          <p className="muted">
            전체 페이지의 세부 문제는 <Link href={`/hygiene?site=${site.id}`}>위생 감사</Link>에서 봅니다
          </p>

          <div className="cards stats">
            <div className="card" title="통과 / (통과 + 경고 + 실패). 참고 항목은 뺍니다">
              <div className="card-head">GEO 통과율</div>
              <div className="big key">{pct(report.passRate)}</div>
              <span className="muted">
                {report.previous && deltaPct(report.passRate, report.previous.passRate)
                  ? `직전 ${pct(report.previous.passRate)} · ${deltaPct(report.passRate, report.previous.passRate)}`
                  : "직전 비교 없음"}
              </span>
            </div>
            <div className="card" title="SEO 기본 검사의 통과 / (통과 + 경고 + 실패). GEO 통과율과 따로 셉니다">
              <div className="card-head">SEO 통과율</div>
              <div className="big">{pct(report.seo.passRate)}</div>
              <span className="muted">
                {report.seo.passRate === null
                  ? "이 진단에는 SEO 판정이 없음"
                  : report.previous && deltaPct(report.seo.passRate, report.previous.seoPassRate)
                    ? `직전 ${pct(report.previous.seoPassRate)} · ${deltaPct(report.seo.passRate, report.previous.seoPassRate)}`
                    : "직전 비교 없음"}
              </span>
            </div>
            <div className="card">
              <div className="card-head">GEO 판정</div>
              <div className="big">
                <span className="r-fail">{report.counts.fail}</span> / <span className="r-warn">{report.counts.warn}</span> /{" "}
                <span className="r-pass">{report.counts.pass}</span>
              </div>
              <span className="muted">실패 / 경고 / 통과</span>
            </div>
            <div className="card" title={`최대 ${report.audit.plannedPages}쪽. robots.txt 가 이 도구를 막은 페이지도 셉니다`}>
              <div className="card-head">읽은 페이지</div>
              <div className="big">{report.pages.length}</div>
            </div>
            <div className="card" title="인용된 자사 페이지 중 경고·실패가 있는 수">
              <div className="card-head">AI 가 인용한 페이지</div>
              <div className="big">
                {citedWithIssues.length}
                <span className="muted small"> / {cited.length}</span>
              </div>
            </div>
          </div>

          <section className="block">
            <h2>AI 크롤러 허용</h2>
            <p className="muted">robots.txt 기준. 학습용 크롤러를 막는 것은 정당한 선택이라 판정하지 않고 보여만 줍니다.</p>
            <table>
              <thead>
                <tr>
                  <th>크롤러</th>
                  <th>플랫폼</th>
                  <th>역할</th>
                  <th className="r">막힌 페이지</th>
                </tr>
              </thead>
              <tbody>
                {report.crawlers.map((c) => (
                  <tr key={c.agent}>
                    <td>{c.agent}</td>
                    <td>{PLATFORM_LABEL[c.platform]}</td>
                    <td>{CRAWLER_ROLE_LABEL[c.role]}</td>
                    <td className={`r ${c.blocked ? (c.role === "search" ? "r-fail" : c.role === "user" ? "r-warn" : "r-info") : ""}`}>
                      {c.pages ? `${c.blocked} / ${c.pages}` : "–"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="block">
            <h2>AI 가 인용한 페이지</h2>
            {cited.length === 0 ? (
              <p className="muted">AI 답변에 인용된 자사 페이지가 아직 없습니다</p>
            ) : (
              <table>
                <tbody>
                  {cited.map((p) => (
                    <tr key={p.id}>
                      <td className="url">
                        <a href={p.url} rel="noreferrer" target="_blank">
                          {p.url}
                        </a>
                      </td>
                      <td>
                        <Issues page={p} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="block">
            <h2>검사 항목별</h2>
            <CheckTable checks={report.checks.filter((c) => !isSeo(c.check))} />
          </section>

          {seoChecks.length > 0 && (
            <section className="block">
              <h2>SEO 기본 검사</h2>
              <p className="muted">GEO 통과율에는 넣지 않습니다. noindex 페이지는 보지 않습니다.</p>
              <CheckTable checks={seoChecks} />
            </section>
          )}

          <section className="block">
            <h2>사이트</h2>
            <table>
              <tbody>
                {report.sites.map((s) => (
                  <tr key={s.host}>
                    <td>{s.host}</td>
                    <td>
                      <ul className="chips">
                        {s.findings.map((f) => (
                          <li key={f.check}>
                            <Result r={f.result} /> {CHECK_LABEL[f.check]} <span className="muted small">{describe(f)}</span>
                          </li>
                        ))}
                      </ul>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="block">
            <h2>페이지</h2>
            <table>
              <thead>
                <tr>
                  <th>주소</th>
                  <th className="r">응답</th>
                  <th>GEO 경고·실패</th>
                  <th>SEO 경고·실패</th>
                </tr>
              </thead>
              <tbody>
                {report.pages.map((p) => (
                  <tr key={p.id}>
                    <td className="url">
                      <a href={p.url} rel="noreferrer" target="_blank">
                        {p.url}
                      </a>
                      {p.cited && <span className="muted small"> · AI 인용</span>}
                      {p.finalUrl && p.finalUrl !== p.url && <div className="muted small">→ {p.finalUrl}</div>}
                    </td>
                    <td className="r">{p.skipped ? "건너뜀" : (p.statusCode ?? "–")}</td>
                    <td>
                      <Issues page={p} />
                    </td>
                    <td>
                      <Issues page={p} seo />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}

      {audits.length > 0 && (
        <section className="block">
          <h2>진단 이력</h2>
          <table>
            <thead>
              <tr>
                <th className="r">#</th>
                <th>상태</th>
                <th>방식</th>
                <th>시작</th>
                <th className="r">페이지</th>
                <th>메모·오류</th>
              </tr>
            </thead>
            <tbody>
              {audits.map((a) => (
                <tr key={a.id}>
                  <td className="r">
                    <Link href={`/site?site=${site.id}&id=${a.id}`}>{a.id}</Link>
                  </td>
                  <td>
                    <span className={`status s-${a.status}`}>{STATUS_LABEL[a.status]}</span>
                  </td>
                  <td>{a.trigger === "schedule" ? "정기" : "수동"}</td>
                  <td>{dateTime(a.startedAt)}</td>
                  <td className="r">{a.donePages}</td>
                  <td className="small">{a.error ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
