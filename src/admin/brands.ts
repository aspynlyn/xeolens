// 브랜드·도메인 유형 쓰기. 화면과 API 가 같이 쓴다.
import { asc, eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { brands, DOMAIN_TYPES, domainLabels } from "../db/schema";
import { normalizeDomain } from "../judge/domains";
import type { BrandOut, DomainLabelOut } from "../metrics/types";

const toOut = (b: typeof brands.$inferSelect): BrandOut => ({
  id: b.id,
  siteId: b.siteId,
  name: b.name,
  isOwn: b.isOwn,
  aliases: b.aliases,
  domains: b.domains,
  active: b.active,
});

const uniq = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];
/** 이름은 늘 별칭에 들어간다. */
const withName = (name: string, aliases: string[]) => uniq([name, ...aliases]);
const cleanDomains = (ds: string[]) => uniq(ds.map(normalizeDomain));

/** 사이트를 주면 그 사이트 브랜드만. */
export async function listBrands(siteId?: number): Promise<BrandOut[]> {
  const rows = await getDb()
    .db.select()
    .from(brands)
    .where(siteId === undefined ? undefined : eq(brands.siteId, siteId))
    .orderBy(asc(brands.id));
  return rows.map(toOut);
}

export async function createBrand(input: {
  siteId: number;
  name: string;
  isOwn?: boolean;
  aliases?: string[];
  domains?: string[];
}): Promise<BrandOut> {
  const [row] = await getDb()
    .db.insert(brands)
    .values({
      siteId: input.siteId,
      name: input.name,
      isOwn: input.isOwn ?? false,
      aliases: withName(input.name, input.aliases ?? []),
      domains: cleanDomains(input.domains ?? []),
    })
    .returning();
  if (!row) throw new Error("브랜드 저장 결과가 비었습니다.");
  return toOut(row);
}

export async function updateBrand(
  id: number,
  patch: { name?: string; isOwn?: boolean; aliases?: string[]; domains?: string[]; active?: boolean },
): Promise<BrandOut | null> {
  const { db } = getDb();
  const [cur] = await db.select().from(brands).where(eq(brands.id, id));
  if (!cur) return null;
  const name = patch.name ?? cur.name;
  const [row] = await db
    .update(brands)
    .set({
      name,
      isOwn: patch.isOwn ?? cur.isOwn,
      aliases: withName(name, patch.aliases ?? cur.aliases),
      domains: patch.domains ? cleanDomains(patch.domains) : cur.domains,
      active: patch.active ?? cur.active,
    })
    .where(eq(brands.id, id))
    .returning();
  return row ? toOut(row) : null;
}

export async function listDomainLabels(): Promise<DomainLabelOut[]> {
  return getDb().db.select().from(domainLabels).orderBy(asc(domainLabels.type), asc(domainLabels.domain)) as Promise<DomainLabelOut[]>;
}

export async function upsertDomainLabel(domainInput: string, type: (typeof DOMAIN_TYPES)[number]): Promise<DomainLabelOut> {
  const domain = normalizeDomain(domainInput);
  await getDb()
    .db.insert(domainLabels)
    .values({ domain, type })
    .onConflictDoUpdate({ target: domainLabels.domain, set: { type } });
  return { domain, type };
}

export async function deleteDomainLabel(domainInput: string): Promise<boolean> {
  const rows = await getDb()
    .db.delete(domainLabels)
    .where(eq(domainLabels.domain, normalizeDomain(domainInput)))
    .returning();
  return rows.length > 0;
}
