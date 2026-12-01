// 응답 파싱 테스트. 모양은 각 공식 문서의 응답 형식을 따르고, 내용은 지어낸 값이다.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseClaude, parseGemini, parseOpenAI, parsePerplexity, parsePerplexityChat } from "./index";
import { authHeaders, dedupeCitations } from "./types";

describe("parseOpenAI", () => {
  it("message 의 output_text 와 url_citation 을 모은다", () => {
    const json = {
      output: [
        { type: "web_search_call", action: { type: "search" } },
        {
          type: "message",
          content: [
            {
              type: "output_text",
              text: "에이크미가 좋습니다.",
              annotations: [
                { type: "url_citation", start_index: 0, end_index: 4, url: "https://a.test/x", title: "A" },
                { type: "file_citation", file_id: "f" },
              ],
            },
          ],
        },
      ],
    };
    assert.deepEqual(parseOpenAI(json), {
      text: "에이크미가 좋습니다.",
      citations: [{ url: "https://a.test/x", title: "A" }],
    });
  });

  it("모양이 달라도 터지지 않고 빈 값", () => {
    assert.deepEqual(parseOpenAI({ output: "x" }), { text: "", citations: [] });
    assert.deepEqual(parseOpenAI(null), { text: "", citations: [] });
  });
});

describe("parseGemini", () => {
  it("parts 텍스트와 groundingChunks 를 모은다", () => {
    const json = {
      candidates: [
        {
          content: { parts: [{ text: "첫 문장. " }, { text: "둘째 문장." }] },
          groundingMetadata: {
            groundingChunks: [
              { web: { uri: "https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc", title: "a.test" } },
              { retrievedContext: {} },
            ],
          },
        },
      ],
    };
    const r = parseGemini(json);
    assert.equal(r.text, "첫 문장. 둘째 문장.");
    assert.equal(r.citations.length, 1);
    assert.equal(r.citations[0]?.title, "a.test");
  });
});

describe("parsePerplexity", () => {
  const results = {
    type: "search_results",
    results: [
      { id: 1, title: "A", url: "https://a.test" },
      { id: 2, title: "B", url: "https://b.test" },
      { id: 3, title: "C", url: "https://c.test" },
    ],
  };

  it("본문 표시로 인용된 결과만 순서대로 남긴다", () => {
    const json = {
      output: [
        results,
        { type: "message", content: [{ type: "output_text", text: "가[3] 나[1][web:3] 다", annotations: [] }] },
      ],
    };
    const r = parsePerplexity(json);
    assert.equal(r.text, "가[3] 나[1][web:3] 다");
    assert.deepEqual(r.citations.map((c) => c.url), ["https://c.test", "https://a.test"]);
  });

  it("annotations 가 있으면 그걸 쓴다", () => {
    const json = {
      output: [
        results,
        {
          type: "message",
          content: [{ type: "output_text", text: "가", annotations: [{ type: "url_citation", url: "https://z.test", title: "Z" }] }],
        },
      ],
    };
    assert.deepEqual(parsePerplexity(json).citations, [{ url: "https://z.test", title: "Z" }]);
  });
});

describe("dedupeCitations", () => {
  it("같은 URL 은 처음 자리 하나만, 빈 제목은 뒤 제목으로 채운다", () => {
    const r = dedupeCitations([
      { url: "https://a.test/1", title: null },
      { url: "https://b.test", title: "B" },
      { url: "https://a.test/1", title: "A" },
      { url: "https://a.test/2", title: "A2" },
    ]);
    assert.deepEqual(r, [
      { url: "https://a.test/1", title: "A" },
      { url: "https://b.test", title: "B" },
      { url: "https://a.test/2", title: "A2" },
    ]);
  });
});

it("authHeaders: 게이트웨이 헤더가 정해지면 그 헤더 하나만 보낸다", () => {
  assert.deepEqual(authHeaders({ apiKey: "k" }, { authorization: "Bearer k" }), { authorization: "Bearer k" });
  assert.deepEqual(authHeaders({ apiKey: "vk", authHeader: "x-bf-vk" }, { "x-goog-api-key": "vk" }), { "x-bf-vk": "vk" });
});

describe("parseClaude", () => {
  const content = [
    { type: "text", text: "찾아볼게요." },
    { type: "server_tool_use", id: "s1", name: "web_search", input: { query: "q" } },
    {
      type: "web_search_tool_result",
      tool_use_id: "s1",
      content: [
        { type: "web_search_result", url: "https://a.test/1", title: "A" },
        { type: "web_search_result", url: "https://b.test/2", title: "B" },
      ],
    },
    { type: "text", text: "검색 결과로는 " },
    {
      type: "text",
      text: "에이크미가 낫습니다.",
      citations: [{ type: "web_search_result_location", url: "https://a.test/1", title: "A", cited_text: "..." }],
    },
  ];

  it("마지막 검색 뒤의 본문만 잇고, 본문에 인용된 출처만 남긴다", () => {
    assert.deepEqual(parseClaude(content), {
      text: "검색 결과로는 에이크미가 낫습니다.",
      citations: [{ url: "https://a.test/1", title: "A" }],
    });
  });

  it("검색하지 않은 답은 본문 전체를 쓰고 인용은 없다", () => {
    assert.deepEqual(parseClaude([{ type: "text", text: "그냥 답" }]), { text: "그냥 답", citations: [] });
  });

  it("검색이 실패해도(오류 객체) 본문은 읽는다", () => {
    const r = parseClaude([
      { type: "server_tool_use", id: "s1", name: "web_search", input: {} },
      { type: "web_search_tool_result", tool_use_id: "s1", content: { type: "web_search_tool_result_error", error_code: "unavailable" } },
      { type: "text", text: "검색 없이 답합니다." },
    ]);
    assert.deepEqual(r, { text: "검색 없이 답합니다.", citations: [] });
  });
});

describe("parsePerplexityChat", () => {
  it("본문 [n] 이 가리키는 search_results 만 순서대로 남긴다", () => {
    const r = parsePerplexityChat({
      choices: [{ message: { role: "assistant", content: "에이크미가 낫습니다[2]. 볼트폰도 있습니다[1][2]." } }],
      search_results: [
        { title: "볼트폰", url: "https://bolt.test/a" },
        { title: "에이크미", url: "https://acme.test/b" },
        { title: "안 씀", url: "https://unused.test/" },
      ],
      citations: ["https://bolt.test/a", "https://acme.test/b", "https://unused.test/"],
    });
    assert.equal(r.text, "에이크미가 낫습니다[2]. 볼트폰도 있습니다[1][2].");
    assert.deepEqual(r.citations, [
      { url: "https://acme.test/b", title: "에이크미" },
      { url: "https://bolt.test/a", title: "볼트폰" },
    ]);
  });

  it("search_results 가 없으면 citations 주소를 쓰고, 범위 밖 번호는 버린다", () => {
    const r = parsePerplexityChat({ choices: [{ message: { content: "답[1][9]" } }], citations: ["https://a.test/"] });
    assert.deepEqual(r.citations, [{ url: "https://a.test/", title: null }]);
  });
});
