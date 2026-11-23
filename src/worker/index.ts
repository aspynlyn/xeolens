// 스케줄 수집 worker. 수집기와 스케줄은 2단계에서 채운다.
// 지금은 DB 에 붙는지만 확인하고 떠 있는다.
import { getDb } from "../db/client";

async function main() {
  const { sql } = getDb();
  await sql`select 1`;
  console.log("[worker] DB 연결 확인. 수집기는 아직 없습니다(2단계).");

  const shutdown = async () => {
    await sql.end();
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);

  setInterval(() => {}, 1 << 30);
}

main().catch((err: unknown) => {
  console.error("[worker] 시작 실패:", err instanceof Error ? err.message : err);
  process.exit(1);
});
