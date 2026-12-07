// 개발용 가짜 AI API 서버. 키 없이 수집 흐름 전체를 돌려 볼 때 쓴다.
//   pnpm tsx scripts/fake-ai-server.ts  (기본 포트 4010)
// 그리고 OPENAI_BASE_URL / GEMINI_BASE_URL / PERPLEXITY_BASE_URL 을 이 주소로 준다.
// 질문에 "FAIL" 이 들어 있으면 500 을 돌려 실패 처리를 확인할 수 있다.
import { createServer } from "node:http";

const PORT = Number(process.env.FAKE_AI_PORT) || 4010;

const ANSWER = "추천 순서는 볼트폰, 에이크미 순입니다. ACME 는 온라인 매장이 강합니다.";

function openai(prompt: string) {
  return {
    output: [
      { type: "web_search_call", action: { type: "search" } },
      {
        type: "message",
        content: [
          {
            type: "output_text",
            text: `[chatgpt] ${prompt} → ${ANSWER}`,
            annotations: [
              { type: "url_citation", url: "https://www.acme.test/guide?utm=x", title: "에이크미 가이드" },
              { type: "url_citation", url: "https://news.example/article", title: "기사" },
            ],
          },
        ],
      },
    ],
  };
}

function gemini(prompt: string) {
  return {
    candidates: [
      {
        content: { parts: [{ text: `[gemini] ${prompt} → ` }, { text: "볼트폰만 언급합니다." }] },
        groundingMetadata: { groundingChunks: [{ web: { uri: "https://bolt.test/price", title: "bolt.test" } }] },
      },
    ],
  };
}

function perplexity(prompt: string) {
  return {
    output: [
      {
        type: "search_results",
        results: [
          { id: 1, title: "블로그", url: "https://m.blog.example/post/1" },
          { id: 2, title: "안 쓴 결과", url: "https://unused.example" },
        ],
      },
      { type: "message", content: [{ type: "output_text", text: `[perplexity] ${prompt} → 에이크미[1]`, annotations: [] }] },
    ],
  };
}

// Claude: 검색 전 말, 검색 호출과 결과, 인용이 붙은 본문 순서(공식 문서의 응답 모양).
function claude(prompt: string) {
  return {
    content: [
      { type: "text", text: "찾아볼게요." },
      { type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: { query: "휴대폰" } },
      {
        type: "web_search_tool_result",
        tool_use_id: "srvtoolu_1",
        content: [
          { type: "web_search_result", url: "https://www.acme.test/plan", title: "에이크미 요금제", encrypted_content: "x" },
          { type: "web_search_result", url: "https://unused.example/", title: "안 쓴 결과", encrypted_content: "y" },
        ],
      },
      { type: "text", text: `[claude] ${prompt} → ` },
      {
        type: "text",
        text: "에이크미 요금제가 무난합니다.",
        citations: [{ type: "web_search_result_location", url: "https://www.acme.test/plan", title: "에이크미 요금제", cited_text: "요금제" }],
      },
    ],
    stop_reason: "end_turn",
    usage: { input_tokens: 10, output_tokens: 10, server_tool_use: { web_search_requests: 1 } },
  };
}

createServer((req, res) => {
  let body = "";
  req.on("data", (c: Buffer) => (body += c.toString()));
  req.on("end", () => {
    const json = JSON.parse(body || "{}") as Record<string, unknown>;
    const prompt = JSON.stringify(json.input ?? json.contents ?? json.messages ?? "");
    const url = req.url ?? "";
    const send = (status: number, payload: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(payload));
    };
    if (prompt.includes("FAIL")) return send(500, { error: { message: "fake failure" } });
    if (url.endsWith("/v1/responses")) return send(200, openai(prompt));
    if (url.includes(":generateContent")) return send(200, gemini(prompt));
    if (url.endsWith("/v1/agent")) return send(200, perplexity(prompt));
    // 수집용(검색 도구 있음) Claude 요청은 검색을 강제해야 인용이 나온다. 빠지면 통합 테스트가 깨지게 한다.
    if (url.endsWith("/v1/messages") && json.tools && !json.tool_choice) return send(400, { error: { message: "tool_choice 없음" } });
    if (url.endsWith("/v1/messages")) return send(200, claude(prompt));
    send(404, { error: "unknown path" });
  });
}).listen(PORT, () => console.log(`fake AI server :${PORT}`));
