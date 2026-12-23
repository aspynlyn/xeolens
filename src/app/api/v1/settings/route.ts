import { getSettingsOut } from "@/admin/settings";
import { asObject, optInt } from "@/admin/validate";
import { PLATFORMS, type Platform } from "@/db/schema";
import { BadRequest } from "@/metrics/filter";
import { api, jsonBody } from "@/metrics/http";
import { updateSettings, type SettingsPatch } from "@/settings";

export const dynamic = "force-dynamic";

export const GET = api(async () => getSettingsOut());

// { samplesPerPrompt?, scheduleIntervalHours?, scheduleHour?: 0~23 | null, models?: { 플랫폼: 모델 | null }, suggestInstructions?: 문자열 | null }
// API 키와 웹훅 주소는 받지 않는다(DESIGN.md 7절).
export const PATCH = api(
  async (req) => {
    const o = asObject(await jsonBody(req));
    for (const k of Object.keys(o)) {
      if (/key/i.test(k)) throw new BadRequest("API 키는 API 로 받지 않습니다. 환경 변수나 자체 화면에서 넣으세요.");
      // 모르는 필드는 무시되므로, 막지 않으면 알림이 켜진 줄 안다.
      if (/webhook/i.test(k)) throw new BadRequest("웹훅 주소는 API 로 받지 않습니다. 환경 변수 AUDIT_WEBHOOK_URL 로 넣으세요.");
    }
    // null 은 기본값으로 되돌린다.
    const patch: SettingsPatch = {
      samplesPerPrompt: o.samplesPerPrompt === null ? null : optInt(o, "samplesPerPrompt", 1, 20),
      scheduleIntervalHours: o.scheduleIntervalHours === null ? null : optInt(o, "scheduleIntervalHours", 0, 24 * 365),
      scheduleHour: o.scheduleHour === null ? null : optInt(o, "scheduleHour", 0, 23),
    };
    if (o.models !== undefined) {
      const m = asObject(o.models, "models");
      const models: Partial<Record<Platform, string | null>> = {};
      for (const [k, v] of Object.entries(m)) {
        if (!PLATFORMS.includes(k as Platform)) throw new BadRequest(`models 의 플랫폼은 ${PLATFORMS.join(", ")} 입니다.`);
        if (v !== null && (typeof v !== "string" || v.length > 100)) throw new BadRequest(`models.${k} 는 문자열 또는 null 입니다.`);
        models[k as Platform] = v === null ? null : v.trim();
      }
      patch.models = models;
    }
    if (o.suggestInstructions !== undefined) {
      const v = o.suggestInstructions;
      if (v !== null && (typeof v !== "string" || v.length > 4000)) {
        throw new BadRequest("suggestInstructions 는 4000자 이하 문자열 또는 null 입니다.");
      }
      patch.suggestInstructions = v === null ? null : v.trim();
    }
    await updateSettings(patch);
    return getSettingsOut();
  },
  { write: true },
);
