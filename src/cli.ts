// 운영용 명령. 화면(3단계)이 생기기 전에도 쓸 수 있게 둔다.
//   pnpm cli run        수동 실행 요청(worker 가 가져간다)
//   pnpm cli rejudge    저장된 답변 전체의 언급을 지금 별칭으로 다시 판정
import { eq, isNotNull } from "drizzle-orm";
import { getDb } from "./db/client";
import { answers, brands, mentions } from "./db/schema";
import { findMentions } from "./judge/mentions";
import { enqueueRun } from "./runner/queue";

async function rejudge() {
  const { db } = getDb();
  const brandAliases = await db
    .select({ brandId: brands.id, aliases: brands.aliases })
    .from(brands)
    .where(eq(brands.active, true));
  const rows = await db.select({ id: answers.id, text: answers.text }).from(answers).where(isNotNull(answers.text));
  await db.transaction(async (tx) => {
    await tx.delete(mentions);
    for (const r of rows) {
      const found = findMentions(r.text ?? "", brandAliases);
      if (found.length) await tx.insert(mentions).values(found.map((m) => ({ answerId: r.id, ...m })));
    }
  });
  console.log(`답변 ${rows.length}개 다시 판정`);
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
