"use server";
// 처음 설정: 회사 정보 저장 → 질문 후보 만들기 → 고른 것만 저장. DESIGN.md 4-1절.
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getDb } from "@/db/client";
import { brands, prompts, settings } from "@/db/schema";
import { normalizeDomain } from "@/judge/domains";
import { normalizeText } from "@/judge/mentions";
import { loadRunConfig, saveSetting } from "@/settings";
import { filterCandidates, type Dropped } from "@/suggest/filter";
import { DEFAULT_INSTRUCTIONS } from "@/suggest/instructions";
import { generateCandidates } from "@/suggest/llm";
import { readSite } from "@/suggest/site";
import { templateCandidates } from "@/suggest/templates";
import type { Candidate, SiteInfo } from "@/suggest/types";

export type SuggestState = {
  error: string | null;
  notes: string[];
  site: SiteInfo | null;
  candidates: Candidate[];
  dropped: Dropped[];
  usedPlatform: string | null;
} | null;

const t = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const names = (v: FormDataEntryValue | null) =>
  String(v ?? "")
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

/** 우리 브랜드를 만들거나 이름·도메인을 보탠다. 경쟁사는 없는 이름만 새로 넣는다. */
async function saveCompany(companyName: string, website: string, competitors: string[]) {
  const { db } = getDb();
  const all = await db.select().from(brands);
  const domain = website ? normalizeDomain(website) : null;

  const own = all.find((b) => b.isOwn);
  if (own) {
    const aliases = own.aliases.includes(companyName) ? own.aliases : [companyName, ...own.aliases];
    const domains = domain && !own.domains.includes(domain) ? [...own.domains, domain] : own.domains;
    await db.update(brands).set({ name: companyName, aliases, domains, active: true }).where(eq(brands.id, own.id));
  } else {
    await db.insert(brands).values({ name: companyName, isOwn: true, aliases: [companyName], domains: domain ? [domain] : [] });
  }

  const known = new Set(all.flatMap((b) => [b.name, ...b.aliases]).map((n) => normalizeText(n)));
  for (const name of competitors) {
    if (known.has(normalizeText(name))) continue;
    known.add(normalizeText(name));
    await db.insert(brands).values({ name, isOwn: false, aliases: [name], domains: [] });
  }
}

export async function suggestPrompts(_: SuggestState, form: FormData): Promise<SuggestState> {
  const companyName = t(form.get("companyName"));
  const website = t(form.get("website"));
  const industry = t(form.get("industry"));
  const competitors = names(form.get("competitors"));
  const useLlm = form.get("method") === "llm";
  const empty = { notes: [], site: null, candidates: [], dropped: [], usedPlatform: null };

  if (!companyName || !industry) return { ...empty, error: "회사 이름과 업종은 꼭 넣어 주세요." };

  try {
    await saveCompany(companyName, website, competitors);
    await saveSetting("profile.industry", industry, false);
    if (website) await saveSetting("profile.website", website, false);
  } catch (err) {
    return { ...empty, error: `회사 정보 저장 실패: ${err instanceof Error ? err.message : String(err)}` };
  }
  revalidatePath("/setup");

  const notes: string[] = [];
  let site: SiteInfo | null = null;
  if (website) {
    try {
      site = await readSite(website);
    } catch (err) {
      notes.push(`웹사이트를 읽지 못해 근거 없이 만듭니다: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const candidates: Candidate[] = [];
  let usedPlatform: string | null = null;
  if (useLlm) {
    const config = await loadRunConfig();
    const cfg = config.platforms[0];
    if (!cfg) {
      notes.push("API 키가 없어 틀로만 만들었습니다.");
    } else {
      const { db } = getDb();
      const [row] = await db.select().from(settings).where(eq(settings.key, "suggest.instructions"));
      try {
        candidates.push(
          ...(await generateCandidates(cfg, row?.value || DEFAULT_INSTRUCTIONS, {
            companyName,
            industry,
            site,
            competitors,
            count: 25,
          })),
        );
        usedPlatform = `${cfg.platform} · ${cfg.model}`;
      } catch (err) {
        notes.push(`${err instanceof Error ? err.message : String(err)}. 틀로 만든 후보만 보여줍니다.`);
      }
    }
  }
  // 틀은 LLM 을 안 쓰거나 실패했을 때만 쓴다. 업종 이름에 따라 문장이 어색할 수 있어서다.
  if (candidates.length === 0) candidates.push(...templateCandidates(industry, competitors));

  const { db } = getDb();
  const [allBrands, existing] = await Promise.all([
    db.select().from(brands).where(eq(brands.active, true)),
    db.select({ text: prompts.text }).from(prompts),
  ]);
  const { kept, dropped } = filterCandidates(candidates, {
    ownAliases: allBrands.filter((b) => b.isOwn).flatMap((b) => [b.name, ...b.aliases]),
    competitorAliases: allBrands.filter((b) => !b.isOwn).flatMap((b) => [b.name, ...b.aliases]),
    existing: existing.map((e) => e.text),
  });

  return { error: null, notes, site, candidates: kept, dropped, usedPlatform };
}

export type SaveState = { ok: boolean; message: string } | null;

export async function savePickedPrompts(_: SaveState, form: FormData): Promise<SaveState> {
  const picked = form.getAll("pick").map(String);
  const rows = picked
    .map((i) => ({
      text: t(form.get(`text-${i}`)),
      tags: names(form.get(`tags-${i}`)),
      source: t(form.get(`source-${i}`)) === "generated" ? ("generated" as const) : ("template" as const),
    }))
    .filter((r) => r.text);
  if (rows.length === 0) return { ok: false, message: "고른 질문이 없습니다." };
  try {
    await getDb().db.insert(prompts).values(rows);
  } catch (err) {
    return { ok: false, message: `저장 실패: ${err instanceof Error ? err.message : String(err)}` };
  }
  revalidatePath("/prompts");
  return { ok: true, message: `질문 ${rows.length}개를 저장했습니다. 실행 이력에서 지금 실행을 누르면 바로 수집합니다.` };
}

export async function saveInstructions(form: FormData): Promise<void> {
  const value = t(form.get("instructions"));
  const { db } = getDb();
  if (!value || form.get("reset") === "1") await db.delete(settings).where(eq(settings.key, "suggest.instructions"));
  else await saveSetting("suggest.instructions", value, false);
  revalidatePath("/setup");
}
