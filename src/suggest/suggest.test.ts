import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { filterCandidates } from "./filter";
import { buildRequest, parseCandidates } from "./llm";
import { extractSiteInfo } from "./site";
import { templateCandidates } from "./templates";
import type { Candidate } from "./types";

const c = (text: string, kind: Candidate["kind"] = "recommend"): Candidate => ({ text, kind, tags: ["t"], source: "generated" });

describe("extractSiteInfo", () => {
  it("제목·설명·대제목을 읽는다", () => {
    const html = `<html><head><title> 에이크미 &amp; 친구들 </title>
      <meta content="가격 비교 서비스" name="description"></head>
      <body><h1>최저가 <b>비교</b></h1><h2>매장 찾기</h2><h2>매장 찾기</h2><h3>무시</h3></body></html>`;
    assert.deepEqual(extractSiteInfo("https://acme.test/", html), {
      url: "https://acme.test/",
      title: "에이크미 & 친구들",
      description: "가격 비교 서비스",
      headings: ["최저가 비교", "매장 찾기"],
    });
  });
  it("없으면 null", () => {
    const s = extractSiteInfo("https://x.test", "<p>hi</p>");
    assert.equal(s.title, null);
    assert.equal(s.description, null);
  });
});

describe("templateCandidates", () => {
  it("업종과 경쟁사를 끼운다", () => {
    const r = templateCandidates("중고차 매매", ["볼트카"]);
    assert.ok(r.some((x) => x.text === "중고차 매매 추천해줘"));
    assert.ok(r.some((x) => x.kind === "compare" && x.text.includes("볼트카")));
    assert.ok(r.every((x) => x.source === "template" && !x.text.includes("{")));
  });
  it("업종이 없으면 비운다", () => {
    assert.deepEqual(templateCandidates(" ", ["a"]), []);
  });
});

describe("filterCandidates", () => {
  const rules = { ownAliases: ["에이크미", "Acme"], competitorAliases: ["볼트폰"], existing: ["기존 질문이야?"] };

  it("우리 이름, 비교형이 아닌 경쟁사, 중복을 버린다", () => {
    const { kept, dropped } = filterCandidates(
      [
        c("ACME 어때?"),
        c("볼트폰 추천해줘"),
        c("볼트폰이랑 비슷한 곳 비교", "compare"),
        c("기존  질문이야"),
        c("휴대폰 싸게 사는 법", "howto"),
        c("휴대폰 싸게 사는 법?", "howto"),
      ],
      rules,
    );
    assert.deepEqual(kept.map((k) => k.text), ["볼트폰이랑 비슷한 곳 비교", "휴대폰 싸게 사는 법"]);
    assert.equal(dropped.length, 4);
    assert.match(dropped[0]?.reason ?? "", /우리 브랜드/);
  });

  it("개수 제한", () => {
    const many = Array.from({ length: 5 }, (_, i) => c(`질문 번호 ${i}`));
    assert.equal(filterCandidates(many, { ownAliases: [], competitorAliases: [], existing: [] }, 3).kept.length, 3);
  });
});

describe("LLM 요청·응답", () => {
  it("요청에 금지 규칙과 사이트 근거가 들어간다", () => {
    const req = buildRequest("지시", {
      companyName: "에이크미",
      industry: "중고차",
      competitors: ["볼트카"],
      count: 20,
      site: { url: "https://acme.test", title: "제목", description: null, headings: ["대제목"] },
    });
    assert.match(req, /회사 이름\(에이크미\)을 절대 넣지 않는다/);
    assert.match(req, /제목: 제목/);
    assert.match(req, /20개/);
  });

  it("코드 블록에 싸인 JSON 도 읽고, 이상한 항목은 버린다", () => {
    const r = parseCandidates('```json\n[{"text":"a 추천","kind":"recommend","tags":["x"]},{"kind":"price"},{"text":"b","kind":"weird"}]\n```');
    assert.deepEqual(r.map((x) => [x.text, x.kind]), [
      ["a 추천", "recommend"],
      ["b", "other"],
    ]);
  });

  it("JSON 이 없으면 크게 실패", () => {
    assert.throws(() => parseCandidates("죄송합니다"), /JSON/);
  });
});
