// 질문 후보 만들기. 저장은 하지 않는다. 화면과 API 가 같이 쓴다.
import { eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { brands, prompts, settings } from "../db/schema";
import type { SuggestionsOut } from "../metrics/types";
import { loadRunConfig } from "../settings";
import { filterCandidates } from "../suggest/filter";
import { DEFAULT_INSTRUCTIONS } from "../suggest/instructions";
import { generateCandidates } from "../suggest/llm";
import { readSite } from "../suggest/site";
import { templateCandidates } from "../suggest/templates";
import type { Candidate, SiteInfo } from "../suggest/types";

export type SuggestRequest = {
  companyName: string;
  industry: string;
  website?: string;
  competitors?: string[];
  method?: "llm" | "template";
};

export async function buildSuggestions(req: SuggestRequest): Promise<SuggestionsOut> {
  const competitors = req.competitors ?? [];
  const notes: string[] = [];

  let site: SiteInfo | null = null;
  if (req.website) {
    try {
      site = await readSite(req.website);
    } catch (err) {
      notes.push(`웹사이트를 읽지 못해 근거 없이 만듭니다: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const { db } = getDb();
  const candidates: Candidate[] = [];
  let usedPlatform: string | null = null;
  if ((req.method ?? "llm") === "llm") {
    const cfg = (await loadRunConfig()).platforms[0];
    if (!cfg) {
      notes.push("API 키가 없어 질문 틀로 만들었습니다.");
    } else {
      const [row] = await db.select().from(settings).where(eq(settings.key, "suggest.instructions"));
      try {
        candidates.push(
          ...(await generateCandidates(cfg, row?.value || DEFAULT_INSTRUCTIONS, {
            companyName: req.companyName,
            industry: req.industry,
            site,
            competitors,
            count: 25,
          })),
        );
        usedPlatform = `${cfg.platform} · ${cfg.model}`;
      } catch (err) {
        notes.push(`${err instanceof Error ? err.message : String(err)}. 질문 틀로 만든 후보를 보여줍니다.`);
      }
    }
  }
  // 틀은 LLM 을 안 쓰거나 실패했을 때만 쓴다. 업종 이름에 따라 문장이 어색할 수 있어서다.
  if (candidates.length === 0) candidates.push(...templateCandidates(req.industry, competitors));

  const [allBrands, existing] = await Promise.all([
    db.select().from(brands).where(eq(brands.active, true)),
    db.select({ text: prompts.text }).from(prompts),
  ]);
  const { kept, dropped } = filterCandidates(candidates, {
    ownAliases: [req.companyName, ...allBrands.filter((b) => b.isOwn).flatMap((b) => [b.name, ...b.aliases])],
    competitorAliases: [...competitors, ...allBrands.filter((b) => !b.isOwn).flatMap((b) => [b.name, ...b.aliases])],
    existing: existing.map((e) => e.text),
  });
  return { site, usedPlatform, notes, candidates: kept, dropped };
}
