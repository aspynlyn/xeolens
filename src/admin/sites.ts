// 사이트 읽기·쓰기와 요청의 사이트 고르기. 화면과 API 가 같이 쓴다. DESIGN.md 6절.
import { asc, eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { sites } from "../db/schema";
import { BadRequest, parseFilter, type Filter } from "../metrics/filter";
import type { SiteOut } from "../metrics/types";

const toOut = (s: typeof sites.$inferSelect): SiteOut => ({ id: s.id, name: s.name, url: s.url, lang: s.lang, active: s.active });

/** http(s) 주소만 받는다. 스킴이 없으면 https 를 붙인다. 빈 값은 null. */
export function cleanUrl(raw: string | null | undefined): string | null {
  const s = (raw ?? "").trim();
  if (!s) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`);
    if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error();
    return u.toString().replace(/\/$/, "");
  } catch {
    throw new BadRequest(`url 이 올바른 주소가 아닙니다: ${s}`);
  }
}

/** html lang 앞부분(ko, en-us). 빈 값은 null. */
function cleanLang(raw: string | null | undefined): string | null {
  const s = (raw ?? "").trim().toLowerCase();
  if (!s) return null;
  if (!/^[a-z]{2,3}(-[a-z0-9]+)*$/.test(s)) throw new BadRequest(`lang 이 올바른 언어 코드가 아닙니다: ${s}`);
  return s;
}

export async function listSites(): Promise<SiteOut[]> {
  const rows = await getDb().db.select().from(sites).orderBy(asc(sites.id));
  return rows.map(toOut);
}

export async function getSite(id: number): Promise<SiteOut | null> {
  const [row] = await getDb().db.select().from(sites).where(eq(sites.id, id));
  return row ? toOut(row) : null;
}

export async function createSite(input: { name: string; url?: string | null; lang?: string | null }): Promise<SiteOut> {
  const [row] = await getDb()
    .db.insert(sites)
    .values({ name: input.name, url: cleanUrl(input.url), lang: cleanLang(input.lang) })
    .returning();
  if (!row) throw new Error("사이트 저장 결과가 비었습니다.");
  return toOut(row);
}

export async function updateSite(
  id: number,
  patch: { name?: string; url?: string | null; lang?: string | null; active?: boolean },
): Promise<SiteOut | null> {
  const set: Partial<typeof sites.$inferInsert> = {};
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.url !== undefined) set.url = cleanUrl(patch.url);
  if (patch.lang !== undefined) set.lang = cleanLang(patch.lang);
  if (patch.active !== undefined) set.active = patch.active;
  const { db } = getDb();
  const [row] = Object.keys(set).length
    ? await db.update(sites).set(set).where(eq(sites.id, id)).returning()
    : await db.select().from(sites).where(eq(sites.id, id));
  return row ? toOut(row) : null;
}

/**
 * 요청이 가리키는 사이트 id.
 * - 주면: 있는 사이트여야 한다(꺼진 사이트도 읽기·수정은 된다).
 * - 안 주면: 켜진 사이트가 하나뿐일 때만 그 사이트. 둘 이상이면 엉뚱한 사이트 숫자가 나가지 않게 400.
 */
export async function resolveSiteId(raw: unknown): Promise<number> {
  const { db } = getDb();
  if (raw !== undefined && raw !== null && raw !== "") {
    const id = typeof raw === "number" ? raw : Number(String(raw).trim());
    if (!Number.isInteger(id) || id < 1) throw new BadRequest("site 는 사이트 id(양의 정수)입니다.");
    const [row] = await db.select({ id: sites.id }).from(sites).where(eq(sites.id, id));
    if (!row) throw new BadRequest(`없는 사이트입니다: ${id}`);
    return id;
  }
  const active = await db.select({ id: sites.id }).from(sites).where(eq(sites.active, true)).limit(2);
  if (active.length === 1) return active[0]!.id;
  if (active.length === 0) throw new BadRequest("켜진 사이트가 없습니다. 사이트를 먼저 만들거나 켜 주세요.");
  throw new BadRequest("사이트가 여러 개라 site 가 필요합니다.");
}

/** API 용 지표 필터: ?site= 로 사이트를 고르고 나머지 조건을 읽는다. */
export async function siteFilter(params: URLSearchParams, siteId?: number): Promise<Filter> {
  return parseFilter(params, siteId ?? (await resolveSiteId(params.get("site"))));
}
