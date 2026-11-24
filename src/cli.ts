// 운영용 명령. 화면(3단계)이 생기기 전에도 쓸 수 있게 둔다.
//   pnpm cli run        수동 실행 요청(worker 가 가져간다)
//   pnpm cli rejudge    저장된 답변 전체의 언급을 지금 별칭으로 다시 판정
import { rejudgeAll } from "./admin/rejudge";
import { getDb } from "./db/client";
import { enqueueRun } from "./runner/queue";

async function rejudge() {
  const r = await rejudgeAll();
  console.log(`답변 ${r.answers}개 다시 판정, 언급 ${r.mentions}건`);
}

async function main() {
  const cmd = process.argv[2];
  if (cmd === "run") console.log(`실행 ${await enqueueRun("manual")} 요청함`);
  else if (cmd === "rejudge") await rejudge();
  else {
    console.error("사용법: pnpm cli run | rejudge");
    process.exitCode = 1;
  }
  await getDb().sql.end();
}

main().catch(async (err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
  await getDb().sql.end();
});
