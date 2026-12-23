"use server";
import { revalidatePath } from "next/cache";
import { createException, updateException } from "@/admin/hygiene";
import type { ActionResult } from "../actions";
import { siteFromForm } from "../site-context";

const text = (v: FormDataEntryValue | null) => String(v ?? "").trim();

export async function addException(_: ActionResult, form: FormData): Promise<ActionResult> {
  try {
    await createException({ siteId: await siteFromForm(form), rule: text(form.get("rule")), path: text(form.get("path")), reason: text(form.get("reason")), until: text(form.get("until")) });
    revalidatePath("/hygiene");
    return { ok: true, message: "예외를 추가했습니다. 다음 감사부터 적용됩니다" };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

export async function setExceptionActive(form: FormData): Promise<void> {
  await updateException(Number(form.get("id")), { active: form.get("active") === "true" });
  revalidatePath("/hygiene");
}
