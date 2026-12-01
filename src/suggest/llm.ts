// 질문 후보를 LLM 으로 만든다. 웹 검색은 쓰지 않는다(설정 단계 한 번, 비용 최소).
import { ANTHROPIC_VERSION, parseClaude, parseGemini, parseOpenAI, parsePerplexity, parsePerplexityChat } from "../collectors";
import { authHeaders, CollectError, isObj, postJson, redact } from "../collectors/types";
import type { PlatformConfig } from "../settings";
import { CANDIDATE_KINDS, type Candidate, type CandidateKind, type SuggestInput } from "./types";

export function buildRequest(instructions: string, input: SuggestInput): string {
  const site = input.site
    ? [
        `주소: ${input.site.url}`,
        input.site.title && `제목: ${input.site.title}`,
        input.site.description && `설명: ${input.site.description}`,
        input.site.headings.length ? `대제목: ${input.site.headings.join(" / ")}` : null,
      ]
        .filter(Boolean)
        .join("\n")
    : "(웹사이트 정보 없음)";
  return `${instructions}

[회사]
이름: ${input.companyName}
업종: ${input.industry}
${site}

[경쟁사]
${input.competitors.length ? input.competitors.join(", ") : "(없음)"}

[지켜야 할 규칙]
- 질문에 회사 이름(${input.companyName})을 절대 넣지 않는다.
- 경쟁사 이름은 비교(compare) 질문에서만 쓴다.
- 태그는 질문마다 1~2개. 전체에서 주제 태그 5~8개만 정해 여러 질문이 같은 태그를 나눠 쓰게 한다.
- ${input.count}개를 만든다.

[출력]
JSON 배열만 출력한다. 다른 글은 쓰지 않는다.
[{"text": "질문", "kind": "recommend|compare|howto|price|other", "tags": ["태그"]}]`;
}

/** 응답 글에서 JSON 배열을 꺼내 후보로 바꾼다. 모양이 틀린 항목은 버린다. */
export function parseCandidates(text: string): Candidate[] {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end <= start) throw new Error("응답에서 JSON 배열을 찾지 못했습니다.");
  let data: unknown;
  try {
    data = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new Error("응답의 JSON 을 읽지 못했습니다.");
  }
  if (!Array.isArray(data)) throw new Error("응답이 배열이 아닙니다.");
  const out: Candidate[] = [];
  for (const item of data) {
    if (!isObj(item) || typeof item.text !== "string") continue;
    const kind = (CANDIDATE_KINDS as readonly string[]).includes(String(item.kind)) ? (item.kind as CandidateKind) : "other";
    const tags = Array.isArray(item.tags) ? item.tags.filter((t): t is string => typeof t === "string") : [];
    out.push({ text: item.text, kind, tags, source: "generated" });
  }
  return out;
}

async function askText(cfg: PlatformConfig, prompt: string, signal: AbortSignal): Promise<string> {
  const auth = authHeaders(cfg, { authorization: `Bearer ${cfg.apiKey}` });
  switch (cfg.platform) {
    case "chatgpt":
      return parseOpenAI(
        await postJson(`${cfg.baseUrl ?? "https://api.openai.com"}/v1/responses`, auth, { model: cfg.model, input: prompt }, signal),
      ).text;
    case "gemini":
      return parseGemini(
        await postJson(
          `${cfg.baseUrl ?? "https://generativelanguage.googleapis.com"}/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`,
          authHeaders(cfg, { "x-goog-api-key": cfg.apiKey }),
          {
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: "application/json" },
          },
          signal,
        ),
      ).text;
    case "perplexity":
      if (cfg.perplexityApi === "chat") {
        const base = cfg.baseUrl ?? "https://api.perplexity.ai";
        return parsePerplexityChat(
          await postJson(`${base}/chat/completions`, auth, { model: cfg.model, messages: [{ role: "user", content: prompt }] }, signal),
        ).text;
      }
      return parsePerplexity(
        await postJson(`${cfg.baseUrl ?? "https://api.perplexity.ai"}/v1/agent`, auth, { effort: cfg.model, input: prompt }, signal),
      ).text;
    case "claude": {
      const raw = await postJson(
        `${cfg.baseUrl ?? "https://api.anthropic.com"}/v1/messages`,
        { ...authHeaders(cfg, { "x-api-key": cfg.apiKey }), "anthropic-version": ANTHROPIC_VERSION },
        { model: cfg.model, max_tokens: 8000, output_config: { effort: "low" }, messages: [{ role: "user", content: prompt }] },
        signal,
      );
      return parseClaude(isObj(raw) ? raw.content : undefined).text;
    }
  }
}

export async function generateCandidates(cfg: PlatformConfig, instructions: string, input: SuggestInput): Promise<Candidate[]> {
  try {
    const text = await askText(cfg, buildRequest(instructions, input), AbortSignal.timeout(90_000));
    return parseCandidates(text);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`AI 질문 추천 실패(${cfg.platform}): ${redact(msg, [cfg.apiKey])}`, { cause: err instanceof CollectError ? undefined : err });
  }
}
