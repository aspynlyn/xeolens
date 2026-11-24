import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { dbOptions } from "./options";
import * as schema from "./schema";

export function databaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL 이 없습니다. .env.example 을 참고하세요.");
  return url;
}

let cached: ReturnType<typeof create> | undefined;

function create() {
  const { max, prepare } = dbOptions();
  const sql = postgres(databaseUrl(), { max, prepare });
  return { sql, db: drizzle(sql, { schema }) };
}

// 빌드 단계에서 DB 연결을 만들지 않도록 처음 쓸 때 연결한다.
export function getDb() {
  cached ??= create();
  return cached;
}
