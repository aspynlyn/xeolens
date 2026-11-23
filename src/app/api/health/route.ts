import { getDb } from "@/db/client";

export const dynamic = "force-dynamic";

// 상태 확인용. DB 에 못 붙으면 503 을 준다.
export async function GET() {
  try {
    const { sql } = getDb();
    await sql`select 1`;
    return Response.json({ ok: true, db: "ok" });
  } catch (err) {
    console.error("[health] DB 확인 실패:", err instanceof Error ? err.message : err);
    return Response.json({ ok: false, db: "unreachable" }, { status: 503 });
  }
}
