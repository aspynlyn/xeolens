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

/**
 * 한 답변 안에서 같은 URL 은 한 번만 남긴다. 자리는 처음 나온 곳, 제목이 비었으면 뒤에 나온 제목으로 채운다.
 * Gemini 처럼 같은 출처를 여러 번 돌려주는 경우 인용 수가 부풀지 않게 한다.
 * URL 문자열이 정확히 같을 때만 합친다.
 */
export function dedupeCitations(citations: readonly CollectedCitation[]): CollectedCitation[] {
  const seen = new Map<string, CollectedCitation>();
  for (const c of citations) {
    const prev = seen.get(c.url);
    if (!prev) seen.set(c.url, { ...c });
    else if (prev.title === null && c.title !== null) prev.title = c.title;
  }
  return [...seen.values()];
}

/**
 * 인증 헤더. 게이트웨이가 토큰을 받을 헤더를 정했으면(authHeader, 예: x-bf-vk) 그 헤더 하나로 보내고,
 * 아니면 플랫폼 기본 헤더(fallback)를 쓴다.
 */
export function authHeaders(cfg: { apiKey: string; authHeader?: string }, fallback: Record<string, string>): Record<string, string> {
  return cfg.authHeader ? { [cfg.authHeader]: cfg.apiKey } : fallback;
}
