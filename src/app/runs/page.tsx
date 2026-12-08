import { getRuns } from "@/metrics/queries";
import { requestRun } from "../actions";
import { dateTime, STATUS_LABEL } from "../format";

export const dynamic = "force-dynamic";

export default async function RunsPage() {
  const runs = await getRuns(100);
  const busy = runs.some((r) => r.status === "queued" || r.status === "running");

  return (
    <>
      <h1>실행 기록</h1>
      <form action={requestRun} className="inline">
        <button type="submit">지금 실행</button>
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
                <td>{dateTime(r.startedAt)}</td>
                <td>{dateTime(r.finishedAt)}</td>
                <td className="r">
                  {r.doneCalls}/{r.plannedCalls}
                </td>
                <td className="small">{r.error ?? ""}</td>
              </tr>
            ))}
            {runs.length === 0 && (
              <tr>
                <td colSpan={7} className="muted">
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
