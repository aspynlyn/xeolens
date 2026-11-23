// 응답 파싱 테스트. 모양은 각 공식 문서의 응답 형식을 따르고, 내용은 지어낸 값이다.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseGemini, parseOpenAI, parsePerplexity } from "./index";
import { dedupeCitations } from "./types";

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
