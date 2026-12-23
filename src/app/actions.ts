"use server";
// 화면에서 쓰는 쓰기 동작. v1 은 로그인이 없으니 이 화면을 공개망에 그대로 열지 않는다(DESIGN.md 9절).
import { revalidatePath } from "next/cache";
import { createBrand, deleteDomainLabel as removeLabel, updateBrand, upsertDomainLabel } from "@/admin/brands";
import { addPrompts, updatePromptFields } from "@/admin/prompts";
import { createSite, updateSite } from "@/admin/sites";
import { DOMAIN_TYPES, PLATFORMS, type Platform } from "@/db/schema";
import { enqueueAudit } from "@/geo/queue";
import { enqueueRun } from "@/runner/queue";
import { deleteApiKeySetting, saveSetting, updateSettings } from "@/settings";
import { siteFromForm } from "./site-context";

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
    const { created } = await addPrompts(await siteFromForm(form), [{ text: t, tags: list(form.get("tags")) }]);
    return created.length ? "질문을 추가했습니다." : "이미 있는 질문입니다.";
  }, "/prompts");
}

export async function updatePrompt(form: FormData): Promise<void> {
  await updatePromptFields(Number(form.get("id")), {
    tags: form.has("tags") ? list(form.get("tags")) : undefined,
    active: form.has("active") ? form.get("active") === "true" : undefined,
  });
  revalidatePath("/prompts");
}

// ---------- 사이트 ----------

export async function saveSite(_: ActionResult, form: FormData): Promise<ActionResult> {
  const id = form.get("id") ? Number(form.get("id")) : null;
  const name = text(form.get("name"));
  if (!name) return fail("사이트 이름을 입력하세요.");
  const url = text(form.get("url"));
  const lang = text(form.get("lang"));
  return guard(async () => {
    if (id) await updateSite(id, { name, url: url || null, lang: lang || null });
    else await createSite({ name, url: url || null, lang: lang || null });
    // 사이드바 사이트 선택 상자도 새로 그린다.
    revalidatePath("/", "layout");
    return id ? "저장했습니다." : "사이트를 추가했습니다. 왼쪽 위에서 사이트를 고른 뒤 브랜드와 질문을 넣으세요.";
  }, "/setup");
}

export async function setSiteActive(form: FormData): Promise<void> {
  await updateSite(Number(form.get("id")), { active: form.get("active") === "true" });
  revalidatePath("/", "layout");
}

// ---------- 브랜드 ----------

export async function saveBrand(_: ActionResult, form: FormData): Promise<ActionResult> {
  const id = form.get("id") ? Number(form.get("id")) : null;
  const name = text(form.get("name"));
  if (!name) return fail("브랜드 이름을 입력하세요.");
  const values = {
    name,
    isOwn: form.get("isOwn") === "on",
    aliases: list(form.get("aliases")),
    domains: list(form.get("domains")),
  };
  return guard(async () => {
    if (id) await updateBrand(id, values);
    else await createBrand({ siteId: await siteFromForm(form), ...values });
    return id
      ? "저장했습니다. 지난 답변에도 반영하려면 pnpm cli rejudge 를 실행하세요."
      : "브랜드를 추가했습니다.";
  }, "/setup");
}

export async function setBrandActive(form: FormData): Promise<void> {
  await updateBrand(Number(form.get("id")), { active: form.get("active") === "true" });
  revalidatePath("/setup");
}

// ---------- 도메인 유형 ----------

export async function saveDomainLabel(_: ActionResult, form: FormData): Promise<ActionResult> {
  const domain = text(form.get("domain"));
  const type = text(form.get("type")) as (typeof DOMAIN_TYPES)[number];
  if (!domain) return fail("사이트 주소를 넣으세요");
  if (!DOMAIN_TYPES.includes(type)) return fail("분류를 고르세요");
  return guard(async () => `${(await upsertDomainLabel(domain, type)).domain} 추가함`, "/setup");
}

export async function deleteDomainLabel(form: FormData): Promise<void> {
  await removeLabel(text(form.get("domain")));
  revalidatePath("/setup");
}

// ---------- 설정 ----------

export async function saveApiKey(_: ActionResult, form: FormData): Promise<ActionResult> {
  const platform = text(form.get("platform")) as Platform;
  if (!PLATFORMS.includes(platform)) return fail("플랫폼이 올바르지 않습니다.");
  const key = text(form.get("apiKey"));
  const model = text(form.get("model"));
  return guard(async () => {
    // 키는 APP_SECRET 으로 암호화한다. APP_SECRET 이 없으면 여기서 오류가 난다.
    if (key) await saveSetting(`api_key.${platform}`, key, true);
    await updateSettings({ models: { [platform]: model || null } });
    return key ? "키를 암호화해 저장했습니다." : "저장했습니다.";
  }, "/setup");
}

export async function deleteApiKey(form: FormData): Promise<void> {
  const platform = text(form.get("platform")) as Platform;
  if (PLATFORMS.includes(platform)) await deleteApiKeySetting(platform);
  revalidatePath("/setup");
}

export async function saveRunSettings(_: ActionResult, form: FormData): Promise<ActionResult> {
  const samples = Number(form.get("samples"));
  const interval = Number(form.get("interval"));
  const hourRaw = text(form.get("hour"));
  const hour = hourRaw === "" ? null : Number(hourRaw);
  if (!Number.isInteger(samples) || samples < 1 || samples > 20) return fail("표본 수는 1~20 입니다.");
  if (!Number.isInteger(interval) || interval < 0) return fail("주기는 0 이상의 시간입니다(0 = 끔).");
  if (hour !== null && (!Number.isInteger(hour) || hour < 0 || hour > 23)) return fail("실행 시각은 0~23 입니다(비우면 시각 상관없음).");
  return guard(async () => {
    await updateSettings({ samplesPerPrompt: samples, scheduleIntervalHours: interval, scheduleHour: hour });
    return "저장했습니다.";
  }, "/setup");
}

// ---------- 실행 ----------

export async function requestAudit(form: FormData): Promise<void> {
  await enqueueAudit("manual", await siteFromForm(form));
  revalidatePath("/site");
  revalidatePath("/hygiene");
}

/** 폼의 scope 가 all 이면 켜진 사이트 전부, 아니면 보던 사이트만 묻는다. */
export async function requestRun(form: FormData): Promise<void> {
  await enqueueRun("manual", form.get("scope") === "all" ? null : await siteFromForm(form));
  revalidatePath("/runs");
}
