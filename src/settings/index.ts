// 설정 읽기. 환경 변수가 있으면 그쪽이 우선이고, 없으면 settings 표를 본다.
import { eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { settings } from "../db/schema";
import type { Platform } from "../db/schema";
import type { Schedule } from "../runner/schedule";
import { decrypt, encrypt } from "./crypto";

export const API_KEY_ENV: Record<Platform, string> = {
  chatgpt: "OPENAI_API_KEY",
  gemini: "GEMINI_API_KEY",
  perplexity: "PERPLEXITY_API_KEY",
};

// 모델 기본값. 공식 문서 기준 가장 싼 축(2026-11-23 확인). 설정·환경 변수로 바꿀 수 있다.
// Perplexity 는 Agent API 라 모델 대신 effort 값을 쓴다(fast = 예전 Sonar).
export const DEFAULT_MODELS: Record<Platform, string> = {
  chatgpt: "gpt-6-luna",
  gemini: "gemini-3.5-flash-lite",
  perplexity: "fast",
};

export const MODEL_ENV: Record<Platform, string> = {
  chatgpt: "OPENAI_MODEL",
  gemini: "GEMINI_MODEL",
  perplexity: "PERPLEXITY_MODEL",
};

// 프록시나 테스트용 가짜 서버로 돌릴 때만 바꾼다.
export const BASE_URL_ENV: Record<Platform, string> = {
  chatgpt: "OPENAI_BASE_URL",
  gemini: "GEMINI_BASE_URL",
  perplexity: "PERPLEXITY_BASE_URL",
};

export const DEFAULT_SAMPLES = 3;
export const DEFAULT_INTERVAL_HOURS = 24 * 7;

type Row = { key: string; value: string; encrypted: boolean };

export async function loadSettingRows(): Promise<Map<string, Row>> {
  const { db } = getDb();
  const rows = await db.select().from(settings);
  return new Map(rows.map((r) => [r.key, r]));
}

function rowValue(rows: Map<string, Row>, key: string): string | undefined {
  const row = rows.get(key);
  if (!row) return undefined;
  return row.encrypted ? decrypt(row.value) : row.value;
}

function positiveInt(raw: string | undefined, fallback: number, name: string, allowZero = false): number {
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < (allowZero ? 0 : 1)) throw new Error(`설정 ${name} 값이 올바르지 않습니다: ${raw}`);
  return n;
}

export type PlatformConfig = { platform: Platform; apiKey: string; model: string; baseUrl?: string };

export type RunConfig = {
  platforms: PlatformConfig[];
  /** 키가 없어 빠진 플랫폼. 실행 기록에 남긴다. */
  skipped: Platform[];
  samples: number;
};

export async function loadRunConfig(env = process.env): Promise<RunConfig> {
  const rows = await loadSettingRows();
  const platforms: PlatformConfig[] = [];
  const skipped: Platform[] = [];
  for (const platform of Object.keys(API_KEY_ENV) as Platform[]) {
    const apiKey = env[API_KEY_ENV[platform]] || rowValue(rows, `api_key.${platform}`);
    if (!apiKey) {
      skipped.push(platform);
      continue;
    }
    platforms.push({
      platform,
      apiKey,
      model: env[MODEL_ENV[platform]] || rowValue(rows, `model.${platform}`) || DEFAULT_MODELS[platform],
      baseUrl: env[BASE_URL_ENV[platform]] || undefined,
    });
  }
  const samples = positiveInt(env.SAMPLES_PER_PROMPT ?? rowValue(rows, "samples_per_prompt"), DEFAULT_SAMPLES, "samples_per_prompt");
  return { platforms, skipped, samples };
}

function intervalHours(rows: Map<string, Row>, env: NodeJS.ProcessEnv): number {
  return positiveInt(
    env.SCHEDULE_INTERVAL_HOURS ?? rowValue(rows, "schedule_interval_hours"),
    DEFAULT_INTERVAL_HOURS,
    "schedule_interval_hours",
    true,
  );
}

/** 정기 실행 시각(0~23). 비어 있으면 null(시각을 따지지 않음) */
function scheduleHour(rows: Map<string, Row>, env: NodeJS.ProcessEnv): number | null {
  const raw = env.SCHEDULE_HOUR ?? rowValue(rows, "schedule_hour");
  if (raw === undefined || raw === "") return null;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 23) throw new Error(`설정 schedule_hour 는 0~23 정수여야 합니다: ${raw}`);
  return n;
}

/** 시각을 셀 때 쓰는 시간대. TZ 환경 변수를 따른다 */
export function scheduleTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** 정기 실행 간격(0 이면 끈다. 외부 cron 이 실행을 넣는 경우)과 시각 */
export async function loadSchedule(env = process.env): Promise<Schedule> {
  const rows = await loadSettingRows();
  return { intervalHours: intervalHours(rows, env), hour: scheduleHour(rows, env) };
}

export async function saveSetting(key: string, value: string, secret: boolean): Promise<void> {
  const { db } = getDb();
  const stored = secret ? encrypt(value) : value;
  await db
    .insert(settings)
    .values({ key, value: stored, encrypted: secret })
    .onConflictDoUpdate({ target: settings.key, set: { value: stored, encrypted: secret } });
}

export type SettingsView = {
  appSecretOk: boolean;
  platforms: {
    platform: Platform;
    /** 키를 어디서 읽는지. 키 값은 화면에 내보내지 않는다 */
    keySource: "env" | "saved" | "none";
    model: string;
    modelSource: "env" | "saved" | "default";
  }[];
  samples: number;
  intervalHours: number;
  /** 0~23. null 이면 시각을 따지지 않는다 */
  scheduleHour: number | null;
  timeZone: string;
  envOverrides: { samples: boolean; interval: boolean; hour: boolean };
  /** 질문 제안 지시문. 저장값이 없으면 null(기본값 사용) */
  instructions: string | null;
};

export async function loadSettingsView(env = process.env): Promise<SettingsView> {
  const rows = await loadSettingRows();
  const platforms = (Object.keys(API_KEY_ENV) as Platform[]).map((platform) => {
    const envModel = env[MODEL_ENV[platform]];
    const savedModel = rows.get(`model.${platform}`)?.value;
    return {
      platform,
      keySource: env[API_KEY_ENV[platform]] ? ("env" as const) : rows.has(`api_key.${platform}`) ? ("saved" as const) : ("none" as const),
      model: envModel || savedModel || DEFAULT_MODELS[platform],
      modelSource: envModel ? ("env" as const) : savedModel ? ("saved" as const) : ("default" as const),
    };
  });
  return {
    appSecretOk: (env.APP_SECRET?.length ?? 0) >= 32,
    platforms,
    samples: positiveInt(env.SAMPLES_PER_PROMPT ?? rowValue(rows, "samples_per_prompt"), DEFAULT_SAMPLES, "samples_per_prompt"),
    intervalHours: intervalHours(rows, env),
    scheduleHour: scheduleHour(rows, env),
    timeZone: scheduleTimeZone(),
    envOverrides: { samples: !!env.SAMPLES_PER_PROMPT, interval: !!env.SCHEDULE_INTERVAL_HOURS, hour: !!env.SCHEDULE_HOUR },
    instructions: rows.get("suggest.instructions")?.value ?? null,
  };
}

export type SettingsPatch = {
  /** null 이면 저장값을 지워 기본값으로 */
  samplesPerPrompt?: number | null;
  scheduleIntervalHours?: number | null;
  /** null 이면 저장값을 지워 시각을 따지지 않게 */
  scheduleHour?: number | null;
  /** null 이면 저장값을 지워 기본값으로 */
  models?: Partial<Record<Platform, string | null>>;
  suggestInstructions?: string | null;
};

async function deleteSetting(key: string): Promise<void> {
  const { db } = getDb();
  await db.delete(settings).where(eq(settings.key, key));
}

export async function updateSettings(patch: SettingsPatch): Promise<void> {
  if (patch.samplesPerPrompt === null) await deleteSetting("samples_per_prompt");
  else if (patch.samplesPerPrompt !== undefined) await saveSetting("samples_per_prompt", String(patch.samplesPerPrompt), false);
  if (patch.scheduleIntervalHours === null) await deleteSetting("schedule_interval_hours");
  else if (patch.scheduleIntervalHours !== undefined) {
    await saveSetting("schedule_interval_hours", String(patch.scheduleIntervalHours), false);
  }
  if (patch.scheduleHour === null) await deleteSetting("schedule_hour");
  else if (patch.scheduleHour !== undefined) await saveSetting("schedule_hour", String(patch.scheduleHour), false);
  for (const [platform, model] of Object.entries(patch.models ?? {})) {
    if (model === null || model === "") await deleteSetting(`model.${platform}`);
    else if (model !== undefined) await saveSetting(`model.${platform}`, model, false);
  }
  if (patch.suggestInstructions === null || patch.suggestInstructions === "") await deleteSetting("suggest.instructions");
  else if (patch.suggestInstructions !== undefined) await saveSetting("suggest.instructions", patch.suggestInstructions, false);
}

export async function deleteApiKeySetting(platform: Platform): Promise<void> {
  await deleteSetting(`api_key.${platform}`);
}
