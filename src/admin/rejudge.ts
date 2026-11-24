// 저장된 답변 전체의 언급을 지금 별칭으로 다시 판정한다.
import { eq, isNotNull } from "drizzle-orm";
import { getDb } from "../db/client";
import { answers, brands, mentions } from "../db/schema";
import { findMentions } from "../judge/mentions";

export async function rejudgeAll(): Promise<{ answers: number; mentions: number }> {
  const { db } = getDb();
  const brandAliases = await db
    .select({ brandId: brands.id, aliases: brands.aliases })
    .from(brands)
    .where(eq(brands.active, true));
  const rows = await db.select({ id: answers.id, text: answers.text }).from(answers).where(isNotNull(answers.text));
  let total = 0;
  await db.transaction(async (tx) => {
    await tx.delete(mentions);
    for (const r of rows) {
      const found = findMentions(r.text ?? "", brandAliases);
      total += found.length;
      if (found.length) await tx.insert(mentions).values(found.map((m) => ({ answerId: r.id, ...m })));
    }
  });
  return { answers: rows.length, mentions: total };
}
