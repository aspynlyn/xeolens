import { NOTICE_PENDING } from "@/geo/hygiene/notify";
import { getRuns } from "@/metrics/queries";
import { requestRun } from "../actions";
import type { SearchParams } from "../filters";
import { currentSite } from "../site-context";
import { dateTime, STATUS_LABEL } from "../format";

export const dynamic = "force-dynamic";

export default async function RunsPage({ searchParams }: { searchParams: SearchParams }) {
  const { site, sites } = await currentSite(await searchParams);
  const many = sites.filter((s) => s.active).length > 1;
  const name = new Map(sites.map((s) => [s.id, s.name]));
  // 사이트가 여럿이면 이 사이트만 물은 실행과 전체 실행만 보여 준다.
  const runs = await getRuns(100, many ? site.id : undefined);
  const busy = runs.some((r) => r.status === "queued" || r.status === "running");

  return (
    <>
      <h1>실행 기록</h1>
      <form action={requestRun} className="inline">
        <input type="hidden" name="site" value={site.id} />
        {many ? (
          <>
            <button type="submit" name="scope" value="site">
              {site.name}만 지금 실행
            </button>
            <button type="submit" name="scope" value="all" className="secondary">
              전체 사이트 지금 실행
            </button>
          </>
        ) : (
          <button type="submit">지금 실행</button>
        )}
        <span className="muted">
          {busy ? "대기 중이거나 도는 실행이 있습니다. 새로고침하면 진행 상황이 보입니다" : "worker 가 30초 안에 가져갑니다"}
        </span>
      </form>
      <section className="block">
        <table>
          <thead>
            <tr>
              <th className="r">#</th>
              <th>상태</th>
              <th>방식</th>
              {many && <th>대상</th>}
              <th>시작</th>
              <th>끝</th>
              <th className="r">호출</th>
              <th>메모·오류</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.id}>
                <td className="r">{r.id}</td>
                <td>
                  <span className={`status s-${r.status}`}>{STATUS_LABEL[r.status]}</span>
                </td>
                <td>{r.trigger === "schedule" ? "정기" : "수동"}</td>
                {many && <td>{r.siteId === null ? "전체" : (name.get(r.siteId) ?? r.siteId)}</td>}
                <td>{dateTime(r.startedAt)}</td>
                <td>{dateTime(r.finishedAt)}</td>
                <td className="r">
                  {r.doneCalls}/{r.plannedCalls}
                </td>
                <td className="small">{[r.error, r.notifyError && `알림 ${r.notifyError === NOTICE_PENDING ? "" : "실패: "}${r.notifyError}`].filter(Boolean).join(" · ")}</td>
              </tr>
            ))}
            {runs.length === 0 && (
              <tr>
                <td colSpan={many ? 8 : 7} className="muted">
                  아직 실행이 없습니다
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
    </>
  );
}
