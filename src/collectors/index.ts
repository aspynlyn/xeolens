// 플랫폼별 수집기. 공식 API 만 쓰고, 웹 검색(그라운딩)을 켠 상태로 묻는다. DESIGN.md 3절.
import type { Platform } from "../db/schema";
import { arr, CollectError, isObj, postJson, str, type CollectedCitation, type Collector } from "./types";

// ---------- ChatGPT: OpenAI Responses API + web_search ----------

export function parseOpenAI(json: unknown): { text: string; citations: CollectedCitation[] } {
  const texts: string[] = [];
  const citations: CollectedCitation[] = [];
  for (const item of arr(isObj(json) ? json.output : undefined)) {
    if (!isObj(item) || item.type !== "message") continue;
    for (const part of arr(item.content)) {
      if (!isObj(part) || part.type !== "output_text") continue;
      if (typeof part.text === "string") texts.push(part.text);
      for (const a of arr(part.annotations)) {
        if (!isObj(a) || a.type !== "url_citation") continue;
        const url = str(a.url);
        if (url) citations.push({ url, title: str(a.title) });
      }
    }
  }
  return { text: texts.join("\n"), citations };
}

const chatgpt: Collector = async (cfg, prompt, signal) => {
  const base = cfg.baseUrl ?? "https://api.openai.com";
  const raw = await postJson(
    `${base}/v1/responses`,
    { authorization: `Bearer ${cfg.apiKey}` },
    { model: cfg.model, input: prompt, tools: [{ type: "web_search" }] },
    signal,
  );
  const parsed = parseOpenAI(raw);
  if (!parsed.text) throw new CollectError("응답에 답변 텍스트가 없습니다.", false, raw);
  return { ...parsed, raw };
};

// ---------- Gemini: generateContent + Google Search grounding ----------

export function parseGemini(json: unknown): { text: string; citations: CollectedCitation[] } {
  const cand = arr(isObj(json) ? json.candidates : undefined)[0];
  if (!isObj(cand)) return { text: "", citations: [] };
  const parts = arr(isObj(cand.content) ? cand.content.parts : undefined);
  const text = parts
    .map((p) => (isObj(p) && typeof p.text === "string" ? p.text : ""))
    .join("");
  const meta = isObj(cand.groundingMetadata) ? cand.groundingMetadata : {};
  const citations: CollectedCitation[] = [];
  for (const chunk of arr(meta.groundingChunks)) {
    const web = isObj(chunk) && isObj(chunk.web) ? chunk.web : undefined;
    const url = web ? str(web.uri) : null;
    if (url && web) citations.push({ url, title: str(web.title) });
  }
  return { text, citations };
}

const GROUNDING_REDIRECT_HOST = "vertexaisearch.cloud.google.com";

/**
 * Gemini 출처 주소는 구글 리다이렉트 주소라 실제 주소로 푼다.
 * 못 풀면 리다이렉트 주소를 그대로 두고(도메인이 그 호스트로 잡혀 화면에서 드러난다) 넘어간다.
 */
export async function resolveRedirect(url: string, signal: AbortSignal): Promise<string> {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return url;
  }
  if (host !== GROUNDING_REDIRECT_HOST) return url;
  try {
    const res = await fetch(url, { method: "HEAD", redirect: "manual", signal });
    const location = res.headers.get("location");
    return location ? new URL(location, url).toString() : url;
  } catch {
    return url;
  }
}

const gemini: Collector = async (cfg, prompt, signal) => {
  const base = cfg.baseUrl ?? "https://generativelanguage.googleapis.com";
  const raw = await postJson(
    `${base}/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`,
    { "x-goog-api-key": cfg.apiKey },
    { contents: [{ role: "user", parts: [{ text: prompt }] }], tools: [{ google_search: {} }] },
    signal,
  );
  const parsed = parseGemini(raw);
  if (!parsed.text) throw new CollectError("응답에 답변 텍스트가 없습니다.", false, raw);
  const citations = await Promise.all(
    parsed.citations.map(async (c) => ({ ...c, url: await resolveRedirect(c.url, signal) })),
  );
  return { text: parsed.text, citations, raw };
};

// ---------- Perplexity: Agent API + web_search ----------
// Sonar Chat Completions 는 2026-09-27 지원 종료. /v1/agent 에 effort 로 묻는다.
// 인용은 본문 안 표시([1] 또는 [web:1])가 search_results 의 id 를 가리킨다.

export function parsePerplexity(json: unknown): { text: string; citations: CollectedCitation[] } {
  const texts: string[] = [];
  const annotated: CollectedCitation[] = [];
  const results = new Map<string, CollectedCitation>();

  for (const item of arr(isObj(json) ? json.output : undefined)) {
    if (!isObj(item)) continue;
    if (item.type === "search_results") {
      for (const r of arr(item.results)) {
        if (!isObj(r)) continue;
        const url = str(r.url);
        const id = typeof r.id === "number" || typeof r.id === "string" ? String(r.id) : null;
        if (url && id) results.set(id, { url, title: str(r.title) });
      }
    } else if (item.type === "message") {
      for (const part of arr(item.content)) {
        if (!isObj(part) || part.type !== "output_text") continue;
        if (typeof part.text === "string") texts.push(part.text);
        for (const a of arr(part.annotations)) {
          const url = isObj(a) ? str(a.url) : null;
          if (url && isObj(a)) annotated.push({ url, title: str(a.title) });
        }
      }
    }
  }
  const text = texts.join("\n");
  if (annotated.length) return { text, citations: annotated };

  // 주석이 비어 있으면 본문 표시를 순서대로 읽어 실제로 인용된 결과만 남긴다.
  // 검색만 하고 인용하지 않은 결과는 넣지 않는다(다른 플랫폼과 기준을 맞춘다).
  const citations: CollectedCitation[] = [];
  const seen = new Set<string>();
  for (const m of text.matchAll(/\[(?:web:)?(\d+)\]/g)) {
    const id = m[1] ?? "";
    const hit = results.get(id);
    if (hit && !seen.has(id)) {
      seen.add(id);
      citations.push(hit);
    }
  }
  return { text, citations };
}

const perplexity: Collector = async (cfg, prompt, signal) => {
  const base = cfg.baseUrl ?? "https://api.perplexity.ai";
  const raw = await postJson(
    `${base}/v1/agent`,
    { authorization: `Bearer ${cfg.apiKey}` },
    { effort: cfg.model, input: prompt, tools: [{ type: "web_search" }] },
    signal,
  );
  const parsed = parsePerplexity(raw);
  if (!parsed.text) throw new CollectError("응답에 답변 텍스트가 없습니다.", false, raw);
  return { ...parsed, raw };
};

export const COLLECTORS: Record<Platform, Collector> = { chatgpt, gemini, perplexity };
