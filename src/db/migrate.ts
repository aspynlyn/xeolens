// 컨테이너 시작 때 web 과 worker 가 둘 다 부른다.
// 동시에 돌아도 한쪽만 적용하도록 advisory lock 을 잡는다.
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { databaseUrl } from "./client";

const LOCK_KEY = 0x78656f6c; // "xeol"

async function main() {
  // 연결을 하나로 묶어야 lock 과 마이그레이션이 같은 세션에서 돈다.
  const sql = postgres(databaseUrl(), { max: 1, onnotice: () => {} });
  try {
    await sql`select pg_advisory_lock(${LOCK_KEY})`;
    await migrate(drizzle(sql), { migrationsFolder: "./drizzle" });
    await sql`select pg_advisory_unlock(${LOCK_KEY})`;
    console.log("[migrate] 완료");
  } finally {
    await sql.end();
  }
}

main().catch((err: unknown) => {
  console.error("[migrate] 실패:", err instanceof Error ? err.message : err);
  process.exit(1);
});
