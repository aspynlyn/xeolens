// 운영용 명령. 화면(3단계)이 생기기 전에도 쓸 수 있게 둔다.
//   pnpm cli run [사이트 id]      수동 실행 요청(worker 가 가져간다). 사이트를 안 주면 켜진 사이트 전부
//   pnpm cli rejudge [사이트 id]  저장된 답변의 언급을 지금 별칭으로 다시 판정. 사이트를 안 주면 전체
//   pnpm cli audit [사이트 id]    사이트 진단 요청(worker 가 가져간다). 사이트가 하나면 생략 가능
//   pnpm cli rejudge-geo <진단 id>  저장된 페이지 사실로 사이트 진단과 위생 감사 판정을 다시 만든다
import { rejudge as rejudgeAnswers } from "./admin/rejudge";
import { resolveSiteId } from "./admin/sites";
import { getDb } from "./db/client";
import { judgeAudit } from "./geo/audit";
import { judgeHygieneRun } from "./geo/hygiene/run";
import { enqueueAudit } from "./geo/queue";
import { enqueueRun } from "./runner/queue";

const siteArg = process.argv[3];

async function rejudge() {
  const r = await rejudgeAnswers(siteArg ? await resolveSiteId(siteArg) : undefined);
  console.log(`답변 ${r.answers}개 다시 판정, 언급 ${r.mentions}건`);
}

async function main() {
  const cmd = process.argv[2];
  if (cmd === "run") console.log(`실행 ${await enqueueRun("manual", siteArg ? await resolveSiteId(siteArg) : null)} 요청함`);
  else if (cmd === "rejudge") await rejudge();
  else if (cmd === "audit") console.log(`사이트 진단 ${await enqueueAudit("manual", await resolveSiteId(siteArg))} 요청함`);
  else if (cmd === "rejudge-geo" && Number.isInteger(Number(process.argv[3]))) {
    console.log(`판정 ${(await judgeAudit(Number(process.argv[3]))).findings}건 다시 만듦`);
    const hygiene = await judgeHygieneRun(Number(process.argv[3]));
    console.log(hygiene ? `위생 감사 문제 ${hygiene.findings}건 다시 만듦` : "위생 감사는 실패했거나 없어 건너뜀");
  } else {
    console.error("사용법: pnpm cli run [사이트 id] | rejudge [사이트 id] | audit [사이트 id] | rejudge-geo <진단 id>");
    process.exitCode = 1;
  }
  await getDb().sql.end();
}

main().catch(async (err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
  await getDb().sql.end();
});
