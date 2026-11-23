import type { PlatformConfig } from "../settings";

export type CollectedCitation = { url: string; title: string | null };

export type Collected = {
  text: string;
  citations: CollectedCitation[];
  /** 응답 JSON 원본. answers.raw 에 그대로 넣는다(로그에는 찍지 않는다). */
  raw: unknown;
};

export type Collector = (cfg: PlatformConfig, prompt: string, signal: AbortSignal) => Promise<Collected>;

export class CollectError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly raw?: unknown,
  ) {
    super(message);
    this.name = "CollectError";
  }
}

/** 오류 메시지에 키가 섞여 나오는 경우가 있어 지운다. */
export function redact(message: string, secrets: readonly string[]): string {
  let out = message;
  for (const s of secrets) if (s.length >= 8) out = out.split(s).join("***");
  // 앞부분만 찍어 주는 형식(sk-abc...xyz)까지 지운다.
  return out.replace(/\b(sk|pplx|AIza)[-_A-Za-z0-9*.]{6,}/g, "***").slice(0, 500);
}

/** JSON POST. 429·5xx·네트워크 오류는 다시 시도할 수 있는 실패로 던진다. */
export async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal: AbortSignal,
): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new CollectError(`요청 실패: ${msg}`, !signal.aborted || /timeout/i.test(msg));
  }
  const textBody = await res.text();
  let json: unknown;
  try {
    json = JSON.parse(textBody);
  } catch {
    json = undefined;
  }
  if (!res.ok) {
    const detail = errorMessageOf(json) ?? textBody.slice(0, 200);
    throw new CollectError(`HTTP ${res.status}: ${detail}`, res.status === 429 || res.status >= 500, json);
  }
  if (json === undefined) throw new CollectError("응답이 JSON 이 아닙니다.", false);
  return json;
}

function errorMessageOf(json: unknown): string | undefined {
  if (!isObj(json)) return undefined;
  const e = json.error;
  if (typeof e === "string") return e;
  if (isObj(e) && typeof e.message === "string") return e.message;
  return undefined;
}

export function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

export function str(v: unknown): string | null {
  return typeof v === "string" && v !== "" ? v : null;
}
