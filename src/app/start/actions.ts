"use server";
// 처음 설정: 회사 정보 저장 → 질문 생성 → 고른 것만 저장. DESIGN.md 4-1절.
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { addPrompts } from "@/admin/prompts";
import { updateSite } from "@/admin/sites";
import { buildSuggestions } from "@/admin/suggest";
import { getDb } from "@/db/client";
import { brands } from "@/db/schema";
import { normalizeDomain } from "@/judge/domains";
import { normalizeText } from "@/judge/mentions";
import { saveSetting, updateSettings } from "@/settings";
import { siteFromForm } from "../site-context";
import type { Dropped } from "@/suggest/filter";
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

/** 사이트의 우리 브랜드를 만들거나 이름·도메인을 보탠다. 경쟁사는 그 사이트에 없는 이름만 새로 넣는다. */
async function saveCompany(siteId: number, companyName: string, website: string, competitors: string[]) {
  const { db } = getDb();
  const all = await db.select().from(brands).where(eq(brands.siteId, siteId));
  const domain = website ? normalizeDomain(website) : null;

  const own = all.find((b) => b.isOwn);
  if (own) {
    const aliases = own.aliases.includes(companyName) ? own.aliases : [companyName, ...own.aliases];
    const domains = domain && !own.domains.includes(domain) ? [...own.domains, domain] : own.domains;
    await db.update(brands).set({ name: companyName, aliases, domains, active: true }).where(eq(brands.id, own.id));
  } else {
    await db.insert(brands).values({ siteId, name: companyName, isOwn: true, aliases: [companyName], domains: domain ? [domain] : [] });
  }

  const known = new Set(all.flatMap((b) => [b.name, ...b.aliases]).map((n) => normalizeText(n)));
  for (const name of competitors) {
    if (known.has(normalizeText(name))) continue;
    known.add(normalizeText(name));
    await db.insert(brands).values({ siteId, name, isOwn: false, aliases: [name], domains: [] });
  }
}

export async function suggestPrompts(_: SuggestState, form: FormData): Promise<SuggestState> {
  const companyName = t(form.get("companyName"));
  const website = t(form.get("website"));
  const industry = t(form.get("industry"));
  const competitors = names(form.get("competitors"));
  const empty = { notes: [], site: null, candidates: [], dropped: [], usedPlatform: null };

  if (!companyName || !industry) return { ...empty, error: "회사 이름과 업종은 꼭 넣어 주세요." };

  try {
    const siteId = await siteFromForm(form);
    await saveCompany(siteId, companyName, website, competitors);
    // 업종은 사이트마다 다르다(소비자용·창업 문의 등). 웹사이트는 사이트의 대표 주소로 둔다.
    await saveSetting(`profile.industry.${siteId}`, industry, false);
    if (website) await updateSite(siteId, { url: website });
  } catch (err) {
    return { ...empty, error: `회사 정보 저장 실패: ${err instanceof Error ? err.message : String(err)}` };
  }
  revalidatePath("/setup");

  const r = await buildSuggestions({
    companyName,
    industry,
    website: website || undefined,
    competitors,
    method: form.get("method") === "llm" ? "llm" : "template",
  });
  return { error: null, ...r, candidates: r.candidates as Candidate[] };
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
    const { created, skipped } = await addPrompts(await siteFromForm(form), rows);
    revalidatePath("/prompts");
    const extra = skipped.length ? ` 이미 있는 ${skipped.length}개는 건너뛰었습니다.` : "";
    return { ok: true, message: `질문 ${created.length}개를 저장했습니다.${extra} 실행 기록에서 지금 실행을 누르면 바로 수집합니다.` };
  } catch (err) {
    return { ok: false, message: `저장 실패: ${err instanceof Error ? err.message : String(err)}` };
  }
}

export async function saveInstructions(form: FormData): Promise<void> {
  const value = t(form.get("instructions"));
  await updateSettings({ suggestInstructions: form.get("reset") === "1" ? null : value || null });
  revalidatePath("/setup");
}
