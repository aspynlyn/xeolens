// 플랫폼별 수집기. 공식 API 만 쓰고, 웹 검색(그라운딩)을 켠 상태로 묻는다. DESIGN.md 3절.
import type { Platform } from "../db/schema";
import { arr, authHeaders, CollectError, isObj, postJson, str, type CollectedCitation, type Collector } from "./types";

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
    authHeaders(cfg, { authorization: `Bearer ${cfg.apiKey}` }),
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
    authHeaders(cfg, { "x-goog-api-key": cfg.apiKey }),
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

/**
 * Sonar 채팅 응답(/chat/completions). 본문 표시 [n] 이 search_results 의 n 번째(없으면 citations 의 n 번째)를 가리킨다.
 * 본문에 표시된 것만 인용으로 남긴다(검색만 하고 인용하지 않은 결과는 넣지 않는다, Agent API 와 같은 기준).
 */
export function parsePerplexityChat(json: unknown): { text: string; citations: CollectedCitation[] } {
  const choice = isObj(json) ? arr(json.choices)[0] : undefined;
  const message = isObj(choice) ? choice.message : undefined;
  const text = isObj(message) && typeof message.content === "string" ? message.content : "";
  const results = arr(isObj(json) ? json.search_results : undefined);
  const urls = arr(isObj(json) ? json.citations : undefined);
  const citations: CollectedCitation[] = [];
  const seen = new Set<number>();
  for (const m of text.matchAll(/\[(\d+)\]/g)) {
    const n = Number(m[1]);
    if (seen.has(n)) continue;
    const r = results[n - 1];
    const url = isObj(r) ? str(r.url) : str(urls[n - 1]);
    if (!url) continue;
    seen.add(n);
    citations.push({ url, title: isObj(r) ? str(r.title) : null });
  }
  return { text, citations };
}

const perplexity: Collector = async (cfg, prompt, signal) => {
  const base = cfg.baseUrl ?? "https://api.perplexity.ai";
  if (cfg.perplexityApi === "chat") {
    const raw = await postJson(
      `${base}/chat/completions`,
      authHeaders(cfg, { authorization: `Bearer ${cfg.apiKey}` }),
      { model: cfg.model, messages: [{ role: "user", content: prompt }] },
      signal,
    );
    const parsed = parsePerplexityChat(raw);
    if (!parsed.text) throw new CollectError("응답에 답변 텍스트가 없습니다.", false, raw);
    return { ...parsed, raw };
  }
  const raw = await postJson(
    `${base}/v1/agent`,
    authHeaders(cfg, { authorization: `Bearer ${cfg.apiKey}` }),
    { effort: cfg.model, input: prompt, tools: [{ type: "web_search" }] },
    signal,
  );
  const parsed = parsePerplexity(raw);
  if (!parsed.text) throw new CollectError("응답에 답변 텍스트가 없습니다.", false, raw);
  return { ...parsed, raw };
};

// ---------- Claude: Anthropic Messages API + web_search ----------
// 기본 웹 검색 도구(web_search_20250305)를 직접 부른다. 모든 모델·플랫폼에서 되고, 동적 필터링(코드 실행)을 쓰지 않는다.

export const ANTHROPIC_VERSION = "2026-10-21";
const CLAUDE_MAX_PAUSES = 3;

/**
 * 답변 본문과 인용. 본문은 마지막 검색 결과 뒤의 text 블록만 잇는다(검색 전 "찾아볼게요" 같은 말은 뺀다).
 * 인용은 본문 text 블록의 web_search_result_location 만 쓴다. 검색만 하고 인용하지 않은 결과는 넣지 않는다.
 */
export function parseClaude(content: unknown): { text: string; citations: CollectedCitation[] } {
  const blocks = arr(content).filter(isObj);
  let start = 0;
  blocks.forEach((b, i) => {
    if (b.type === "server_tool_use" || b.type === "web_search_tool_result") start = i + 1;
  });
  const texts: string[] = [];
  const citations: CollectedCitation[] = [];
  for (const b of blocks.slice(start)) {
    if (b.type !== "text") continue;
    if (typeof b.text === "string") texts.push(b.text);
    for (const c of arr(b.citations)) {
      if (!isObj(c) || c.type !== "web_search_result_location") continue;
      const url = str(c.url);
      if (url) citations.push({ url, title: str(c.title) });
    }
  }
  return { text: texts.join("").trim(), citations };
}

const claude: Collector = async (cfg, prompt, signal) => {
  const base = cfg.baseUrl ?? "https://api.anthropic.com";
  const headers = { ...authHeaders(cfg, { "x-api-key": cfg.apiKey }), "anthropic-version": ANTHROPIC_VERSION };
  const messages: unknown[] = [{ role: "user", content: prompt }];
  const content: unknown[] = [];
  let raw: unknown;
  // 검색이 길어지면 pause_turn 으로 멈춘다. 받은 내용을 그대로 돌려보내 이어서 받는다.
  for (let i = 0; i <= CLAUDE_MAX_PAUSES; i++) {
    raw = await postJson(
      `${base}/v1/messages`,
      headers,
      {
        model: cfg.model,
        max_tokens: 8000,
        output_config: { effort: "low" },
        messages,
        tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 5 }],
        // 자동에 맡기면 effort low 의 Haiku 가 검색 없이 답해 인용이 비므로(2026-12-07 확인) 첫 요청은 검색을 한 번 시킨다.
        // 이어 받기(pause_turn)에서는 강제하지 않는다. 같은 검색을 되풀이하지 않게.
        ...(i === 0 ? { tool_choice: { type: "tool", name: "web_search" } } : {}),
      },
      signal,
    );
    const part = arr(isObj(raw) ? raw.content : undefined);
    content.push(...part);
    const stop = isObj(raw) ? raw.stop_reason : undefined;
    if (stop === "refusal") throw new CollectError("Claude 가 답변을 거절했습니다.", false, raw);
    if (stop !== "pause_turn") break;
    messages.push({ role: "assistant", content: part });
  }
  const parsed = parseClaude(content);
  if (!parsed.text) throw new CollectError("응답에 답변 텍스트가 없습니다.", false, raw);
  return { ...parsed, raw };
};

export const COLLECTORS: Record<Platform, Collector> = { chatgpt, gemini, perplexity, claude };
