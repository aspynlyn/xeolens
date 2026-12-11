// 질문 쓰기. 화면과 API 가 같이 쓴다.
import { eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { PROMPT_SOURCES, prompts } from "../db/schema";
import { normalizeText } from "../judge/mentions";
import type { PromptOut } from "../metrics/types";

export type NewPrompt = { text: string; tags?: string[]; source?: (typeof PROMPT_SOURCES)[number] };

const key = (s: string) => normalizeText(s).replace(/[\s?.!,]/g, "");

const toOut = (r: typeof prompts.$inferSelect): PromptOut => ({
  id: r.id,
  siteId: r.siteId,
  text: r.text,
  tags: r.tags,
  active: r.active,
  source: r.source as PromptOut["source"],
  createdAt: r.createdAt.toISOString(),
});

export async function listPromptsRaw(siteId?: number): Promise<PromptOut[]> {
  const rows = await getDb()
    .db.select()
    .from(prompts)
    .where(siteId === undefined ? undefined : eq(prompts.siteId, siteId))
    .orderBy(prompts.id);
  return rows.map(toOut);
}

/** 여러 개를 한 번에 넣는다. 같은 사이트에 이미 있는 질문(정규화 비교)과 요청 안의 중복은 건너뛴다. */
export async function addPrompts(
  siteId: number,
  items: readonly NewPrompt[],
): Promise<{ created: PromptOut[]; skipped: { text: string; reason: string }[] }> {
  const { db } = getDb();
  const existing = await db.select({ text: prompts.text }).from(prompts).where(eq(prompts.siteId, siteId));
  const seen = new Set(existing.map((e) => key(e.text)));
  const skipped: { text: string; reason: string }[] = [];
  const rows: (typeof prompts.$inferInsert)[] = [];
  for (const it of items) {
    const text = it.text.trim().replace(/\s+/g, " ");
    if (!text) continue;
    const k = key(text);
    if (seen.has(k)) {
      skipped.push({ text, reason: "이미 있는 질문" });
      continue;
    }
    seen.add(k);
    rows.push({ siteId, text, tags: [...new Set((it.tags ?? []).map((t) => t.trim()).filter(Boolean))], source: it.source ?? "manual" });
  }
  const created = rows.length ? await db.insert(prompts).values(rows).returning() : [];
  return { created: created.map(toOut), skipped };
}

/** 태그·켜기/끄기만 바꾼다. 문구는 지난 답변과 뜻이 어긋나므로 바꾸지 않는다. */
export async function updatePromptFields(id: number, patch: { tags?: string[]; active?: boolean }): Promise<PromptOut | null> {
  const set: Partial<typeof prompts.$inferInsert> = {};
  if (patch.tags) set.tags = [...new Set(patch.tags.map((t) => t.trim()).filter(Boolean))];
  if (patch.active !== undefined) set.active = patch.active;
  const { db } = getDb();
  const [row] = Object.keys(set).length
    ? await db.update(prompts).set(set).where(eq(prompts.id, id)).returning()
    : await db.select().from(prompts).where(eq(prompts.id, id));
  return row ? toOut(row) : null;
}

/** 질문이 속한 사이트. 없는 질문이면 null */
export async function siteOfPrompt(id: number): Promise<number | null> {
  const [row] = await getDb().db.select({ siteId: prompts.siteId }).from(prompts).where(eq(prompts.id, id));
  return row?.siteId ?? null;
}
