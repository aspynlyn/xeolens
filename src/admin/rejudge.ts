// 저장된 답변의 언급을 지금 별칭으로 다시 판정한다. 답변은 그 질문이 속한 사이트의 브랜드로만 본다.
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { getDb } from "../db/client";
import { answers, brands, mentions, prompts } from "../db/schema";
import { findMentions } from "../judge/mentions";

/** siteId 를 주면 그 사이트 답변만, 안 주면 전체. */
export async function rejudge(siteId?: number): Promise<{ answers: number; mentions: number }> {
  const { db } = getDb();
  const brandRows = await db
    .select({ siteId: brands.siteId, brandId: brands.id, aliases: brands.aliases })
    .from(brands)
    .where(and(eq(brands.active, true), siteId === undefined ? undefined : eq(brands.siteId, siteId)));
  const bySite = new Map<number, { brandId: number; aliases: string[] }[]>();
  for (const b of brandRows) bySite.set(b.siteId, [...(bySite.get(b.siteId) ?? []), b]);

  const rows = await db
    .select({ id: answers.id, text: answers.text, siteId: prompts.siteId })
    .from(answers)
    .innerJoin(prompts, eq(prompts.id, answers.promptId))
    .where(and(isNotNull(answers.text), siteId === undefined ? undefined : eq(prompts.siteId, siteId)));
  let total = 0;
  await db.transaction(async (tx) => {
    if (siteId === undefined) await tx.delete(mentions);
    else
      await tx.delete(mentions).where(
        inArray(
          mentions.answerId,
          tx.select({ id: answers.id }).from(answers).innerJoin(prompts, eq(prompts.id, answers.promptId)).where(eq(prompts.siteId, siteId)),
        ),
      );
    for (const r of rows) {
      const found = findMentions(r.text ?? "", bySite.get(r.siteId) ?? []);
      total += found.length;
      if (found.length) await tx.insert(mentions).values(found.map((m) => ({ answerId: r.id, ...m })));
    }
  });
  return { answers: rows.length, mentions: total };
}
