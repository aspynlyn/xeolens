// 마이그레이션만 적용하고 끝난다. 컨테이너 시작 때(MIGRATE_ON_START, 기본 켬) 또는 migrate 역할로 따로 부른다.
// web 과 worker 가 동시에 돌아도 한쪽만 적용하도록 advisory lock 을 잡는다.
// pgbouncer transaction 모드에서는 세션 잠금이 보장되지 않으므로 잠금 없이 돌린다.
// 그때는 마이그레이션을 한 곳(배포 전 Job 등)에서만 돌린다.
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { databaseUrl } from "./client";
import { dbOptions } from "./options";

const LOCK_KEY = 0x78656f6c; // "xeol"

async function main() {
  const { prepare, pgbouncer } = dbOptions();
  // 연결을 하나로 묶어야 lock 과 마이그레이션이 같은 세션에서 돈다.
  const sql = postgres(databaseUrl(), { max: 1, prepare, onnotice: () => {} });
  try {
    if (pgbouncer) {
      console.log("[migrate] pgbouncer 모드: 잠금 없이 적용합니다. 한 곳에서만 실행하세요.");
      await migrate(drizzle(sql), { migrationsFolder: "./drizzle" });
    } else {
      await sql`select pg_advisory_lock(${LOCK_KEY})`;
      await migrate(drizzle(sql), { migrationsFolder: "./drizzle" });
      await sql`select pg_advisory_unlock(${LOCK_KEY})`;
    }
    console.log("[migrate] 완료");
  } finally {
    await sql.end();
  }
}

main().catch((err: unknown) => {
  console.error("[migrate] 실패:", err instanceof Error ? err.message : err);
  process.exit(1);
});
