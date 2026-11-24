// DB 연결 옵션. 환경 변수로 조절한다.
//   DB_POOL_MAX   프로세스 하나가 여는 최대 연결 수(기본 10). 연결이 빠듯한 DB 면 2~3 으로 줄인다.
//   DB_PGBOUNCER  true 면 pgbouncer transaction 모드에 맞춘다(prepared statement 끔, 세션 잠금 안 씀).
export type DbOptions = { max: number; prepare: boolean; pgbouncer: boolean };

export function dbOptions(env: Record<string, string | undefined> = process.env): DbOptions {
  const raw = env.DB_POOL_MAX;
  const max = raw === undefined || raw === "" ? 10 : Number(raw);
  if (!Number.isInteger(max) || max < 1 || max > 100) throw new Error(`DB_POOL_MAX 는 1~100 정수여야 합니다: ${raw}`);
  const flag = (env.DB_PGBOUNCER ?? "").toLowerCase();
  if (!["", "true", "false"].includes(flag)) throw new Error(`DB_PGBOUNCER 는 true 또는 false 입니다: ${env.DB_PGBOUNCER}`);
  const pgbouncer = flag === "true";
  return { max, prepare: !pgbouncer, pgbouncer };
}
