import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { classifyDomain, domainOf, normalizeDomain } from "./domains";
import { findMentions, normalizeText } from "./mentions";

// 테스트용 가상 브랜드. 실제 업체 이름을 쓰지 않는다.
const ACME = { brandId: 1, aliases: ["에이크미", "Acme"] };
const BOLT = { brandId: 2, aliases: ["볼트폰", "BOLT"] };
const BOLT_PLUS = { brandId: 3, aliases: ["볼트폰플러스"] };

describe("normalizeText", () => {
  it("전각·대소문자·공백을 맞춘다", () => {
    assert.equal(normalizeText("ＡＣＭＥ  폰\n\t가게"), "acme 폰 가게");
  });
});

describe("findMentions", () => {
  it("첫 등장 위치 순으로 순위를 매긴다", () => {
    const m = findMentions("볼트폰이 싸고, 에이크미도 괜찮고, 볼트폰 또 언급", [ACME, BOLT]);
    assert.deepEqual(
      m.map((x) => [x.brandId, x.rank]),
      [
        [2, 1],
        [1, 2],
      ],
    );
    assert.equal(m[0]?.firstOffset, 0);
  });

  it("한글 별칭은 조사가 붙어도 잡는다", () => {
    assert.equal(findMentions("에이크미에서 샀다", [ACME]).length, 1);
  });

  it("영문 별칭은 단어 안에 묻히면 안 잡는다", () => {
    assert.equal(findMentions("acmeshop 과 boltz 이야기", [ACME, BOLT]).length, 0);
    assert.equal(findMentions("ACME, bolt.", [ACME, BOLT]).length, 2);
  });

  it("전각으로 써도 잡는다", () => {
    assert.equal(findMentions("ＡＣＭＥ 추천", [ACME])[0]?.brandId, 1);
  });

  it("겹치는 별칭은 긴 쪽이 가져간다", () => {
    const m = findMentions("볼트폰플러스가 1위", [BOLT, BOLT_PLUS]);
    assert.deepEqual(m.map((x) => x.brandId), [3]);
  });

  it("긴 별칭 뒤에 짧은 별칭이 따로 나오면 둘 다 잡는다", () => {
    const m = findMentions("볼트폰플러스와 볼트폰은 다르다", [BOLT, BOLT_PLUS]);
    assert.deepEqual(m.map((x) => [x.brandId, x.rank]), [
      [3, 1],
      [2, 2],
    ]);
  });

  it("빈 별칭과 언급 없는 답변", () => {
    assert.deepEqual(findMentions("아무 말", [{ brandId: 9, aliases: ["", "  "] }]), []);
  });

  it("같은 입력이면 결과가 같다", () => {
    const text = "acme, 볼트폰, 볼트폰플러스, 에이크미";
    const brands = [BOLT_PLUS, ACME, BOLT];
    assert.deepEqual(findMentions(text, brands), findMentions(text, [...brands].reverse()));
  });
});

describe("domains", () => {
  it("호스트를 뽑고 www 를 뗀다", () => {
    assert.equal(domainOf("https://WWW.Example.com./a?b=1"), "example.com");
    assert.equal(domainOf("not a url"), null);
    assert.equal(normalizeDomain("www.Example.com/"), "example.com");
  });

  it("브랜드 도메인이 라벨보다 우선하고, 하위 도메인도 묶는다", () => {
    const brands = [
      { brandId: 1, isOwn: true, domains: ["acme.test"] },
      { brandId: 2, isOwn: false, domains: ["https://bolt.test"] },
    ];
    const labels = new Map([
      ["acme.test", "media" as const],
      ["blog.example", "social" as const],
    ]);
    assert.deepEqual(classifyDomain("shop.acme.test", brands, labels), { type: "own", brandId: 1 });
    assert.deepEqual(classifyDomain("bolt.test", brands, labels), { type: "competitor", brandId: 2 });
    assert.deepEqual(classifyDomain("m.blog.example", brands, labels), { type: "social", brandId: null });
    assert.deepEqual(classifyDomain("notacme.test", brands, labels), { type: "other", brandId: null });
  });
});
