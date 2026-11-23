"use server";
// 화면에서 쓰는 쓰기 동작. v1 은 로그인이 없으니 이 화면을 공개망에 그대로 열지 않는다(DESIGN.md 9절).
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getDb } from "@/db/client";
import { brands, DOMAIN_TYPES, domainLabels, PLATFORMS, prompts, settings, type Platform } from "@/db/schema";
import { normalizeDomain } from "@/judge/domains";
import { enqueueRun } from "@/runner/queue";
import { saveSetting } from "@/settings";

export type ActionResult = { ok: boolean; message: string } | null;

const list = (v: FormDataEntryValue | null) =>
  String(v ?? "")
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

const text = (v: FormDataEntryValue | null) => String(v ?? "").trim();

function fail(message: string): ActionResult {
  return { ok: false, message };
}

async function guard(fn: () => Promise<string>, path: string): Promise<ActionResult> {
  try {
    const message = await fn();
    revalidatePath(path);
    return { ok: true, message };
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
}

// ---------- 질문 ----------

export async function addPrompt(_: ActionResult, form: FormData): Promise<ActionResult> {
  const t = text(form.get("text"));
  if (!t) return fail("질문을 입력하세요.");
  return guard(async () => {
    await getDb().db.insert(prompts).values({ text: t, tags: list(form.get("tags")) });
    return "질문을 추가했습니다.";
  }, "/prompts");
}

export async function updatePrompt(form: FormData): Promise<void> {
  const id = Number(form.get("id"));
  const set: Partial<typeof prompts.$inferInsert> = {};
  if (form.has("tags")) set.tags = list(form.get("tags"));
  if (form.has("active")) set.active = form.get("active") === "true";
  await getDb().db.update(prompts).set(set).where(eq(prompts.id, id));
  revalidatePath("/prompts");
}

// ---------- 브랜드 ----------

export async function saveBrand(_: ActionResult, form: FormData): Promise<ActionResult> {
  const id = form.get("id") ? Number(form.get("id")) : null;
  const name = text(form.get("name"));
  if (!name) return fail("브랜드 이름을 입력하세요.");
  const aliases = list(form.get("aliases"));
  // 이름은 늘 별칭에 포함한다.
  if (!aliases.includes(name)) aliases.unshift(name);
  const values = {
    name,
    isOwn: form.get("isOwn") === "on",
    aliases,
    domains: list(form.get("domains")).map(normalizeDomain),
  };
  return guard(async () => {
    const { db } = getDb();
    if (id) await db.update(brands).set(values).where(eq(brands.id, id));
    else await db.insert(brands).values(values);
    return id
      ? "저장했습니다. 지난 답변에도 반영하려면 pnpm cli rejudge 를 실행하세요."
      : "브랜드를 추가했습니다.";
  }, "/setup");
}

export async function setBrandActive(form: FormData): Promise<void> {
  await getDb()
    .db.update(brands)
    .set({ active: form.get("active") === "true" })
    .where(eq(brands.id, Number(form.get("id"))));
  revalidatePath("/setup");
}

// ---------- 도메인 유형 ----------

export async function saveDomainLabel(_: ActionResult, form: FormData): Promise<ActionResult> {
  const domain = normalizeDomain(text(form.get("domain")));
  const type = text(form.get("type"));
  if (!domain) return fail("도메인을 입력하세요.");
  if (!(DOMAIN_TYPES as readonly string[]).includes(type)) return fail("유형을 고르세요.");
  return guard(async () => {
    await getDb()
      .db.insert(domainLabels)
      .values({ domain, type })
      .onConflictDoUpdate({ target: domainLabels.domain, set: { type } });
    return `${domain} 저장`;
  }, "/setup");
}

export async function deleteDomainLabel(form: FormData): Promise<void> {
  await getDb().db.delete(domainLabels).where(eq(domainLabels.domain, text(form.get("domain"))));
  revalidatePath("/setup");
}

// ---------- 설정 ----------

export async function saveApiKey(_: ActionResult, form: FormData): Promise<ActionResult> {
  const platform = text(form.get("platform")) as Platform;
  if (!PLATFORMS.includes(platform)) return fail("플랫폼이 올바르지 않습니다.");
  const key = text(form.get("apiKey"));
  const model = text(form.get("model"));
  return guard(async () => {
    // 키는 APP_SECRET 으로 암호화한다. APP_SECRET 이 없으면 여기서 크게 실패한다.
    if (key) await saveSetting(`api_key.${platform}`, key, true);
    if (model) await saveSetting(`model.${platform}`, model, false);
    else await getDb().db.delete(settings).where(eq(settings.key, `model.${platform}`));
    return key ? "키를 암호화해 저장했습니다." : "저장했습니다.";
  }, "/setup");
}

export async function deleteApiKey(form: FormData): Promise<void> {
  const platform = text(form.get("platform"));
  await getDb().db.delete(settings).where(eq(settings.key, `api_key.${platform}`));
  revalidatePath("/setup");
}

export async function saveRunSettings(_: ActionResult, form: FormData): Promise<ActionResult> {
  const samples = Number(form.get("samples"));
  const interval = Number(form.get("interval"));
  if (!Number.isInteger(samples) || samples < 1 || samples > 20) return fail("표본 수는 1~20 입니다.");
  if (!Number.isInteger(interval) || interval < 0) return fail("주기는 0 이상의 시간입니다(0 = 끔).");
  return guard(async () => {
    await saveSetting("samples_per_prompt", String(samples), false);
    await saveSetting("schedule_interval_hours", String(interval), false);
    return "저장했습니다.";
  }, "/setup");
}

// ---------- 실행 ----------

export async function requestRun(): Promise<void> {
  await enqueueRun("manual");
  revalidatePath("/runs");
}
