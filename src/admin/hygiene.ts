// 위생 감사 예외 읽기·쓰기. 화면과 API 가 같이 쓴다. 규칙과 경로는 고치지 않는다(끄고 새로 넣는다).
import { asc, eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { hygieneExceptions } from "../db/schema";
import { canMatch, normalizeGlob, normalizeRule } from "../geo/hygiene/exceptions";
import { BadRequest, toDay } from "../metrics/filter";
import type { HygieneExceptionOut } from "../metrics/types";

const toOut = (e: typeof hygieneExceptions.$inferSelect): HygieneExceptionOut => ({
  id: e.id,
  siteId: e.siteId,
  rule: e.rule as HygieneExceptionOut["rule"],
  path: e.path,
  reason: e.reason,
  until: e.until,
  active: e.active,
  createdAt: e.createdAt.toISOString(),
});

function cleanReason(raw: string): string {
  const s = raw.trim();
  if (!s) throw new BadRequest("이유를 적어 주세요");
  // Postgres 가 받지 않는다.
  if (s.includes("\0")) throw new BadRequest("이유에 쓸 수 없는 글자가 있습니다");
  return s;
}

/**
 * 빈 값은 기한 없음(null). 달력에 없는 날(2026-02-30)과 Postgres 가 받지 않는 0000년도 거른다.
 * 감사는 기한이 감사 날 이후인 예외만 쓰므로, 지난 날은 저장해도 숨기는 것이 없어 받지 않는다.
 */
export function cleanUntil(raw: string | null | undefined, today = toDay(new Date())): string | null {
  const s = (raw ?? "").trim();
  if (!s) return null;
  const d = new Date(`${s}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s || s.startsWith("0000")) {
    throw new BadRequest("기한은 YYYY-MM-DD 입니다");
  }
  if (s < today) throw new BadRequest(`기한이 이미 지났습니다: ${s} (오늘 ${today})`);
  return s;
}

export async function listExceptions(siteId: number): Promise<HygieneExceptionOut[]> {
  const rows = await getDb().db.select().from(hygieneExceptions).where(eq(hygieneExceptions.siteId, siteId)).orderBy(asc(hygieneExceptions.id));
  return rows.map(toOut);
}

export async function createException(input: {
  siteId: number;
  rule: string;
  path: string;
  reason: string;
  until?: string | null;
}): Promise<HygieneExceptionOut> {
  const rule = normalizeRule(input.rule);
  if (!rule) throw new BadRequest(`없는 규칙입니다: ${input.rule}`);
  const path = normalizeGlob(input.path);
  if (!path) throw new BadRequest("경로는 / 로 시작해야 합니다");
  if (!canMatch(rule, path)) {
    throw new BadRequest(
      path === "@site" ? "@site 는 사이트 전체 규칙에만 씁니다. 페이지 경로를 적어 주세요" : "이 규칙은 사이트 전체 문제라 경로를 @site 로 적어 주세요",
    );
  }
  const [row] = await getDb()
    .db.insert(hygieneExceptions)
    .values({ siteId: input.siteId, rule, path, reason: cleanReason(input.reason), until: cleanUntil(input.until) })
    .returning();
  if (!row) throw new Error("예외 저장 결과가 비었습니다.");
  return toOut(row);
}

export async function updateException(
  id: number,
  patch: { active?: boolean; reason?: string; until?: string | null },
): Promise<HygieneExceptionOut | null> {
  const set: Partial<typeof hygieneExceptions.$inferInsert> = {};
  if (patch.active !== undefined) set.active = patch.active;
  if (patch.reason !== undefined) set.reason = cleanReason(patch.reason);
  if (patch.until !== undefined) set.until = cleanUntil(patch.until);
  const { db } = getDb();
  const [row] = Object.keys(set).length
    ? await db.update(hygieneExceptions).set(set).where(eq(hygieneExceptions.id, id)).returning()
    : await db.select().from(hygieneExceptions).where(eq(hygieneExceptions.id, id));
  return row ? toOut(row) : null;
}
