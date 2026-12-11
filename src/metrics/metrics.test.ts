import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BadRequest, filterQuery, parseFilter, previousPeriod } from "./filter";
import { exposureChanges, toBrandRows, urlShifts, type BrandCell } from "./compare";
import { quadrantOf } from "./queries";
import { isLowSample, MIN_SAMPLE } from "./sample";

describe("parseFilter", () => {
  const now = new Date("2026-11-23T12:00:00");

  it("기본은 지금부터 7일 전까지", () => {
    const f = parseFilter({}, 1, now);
    assert.equal(f.to.getTime(), now.getTime());
    assert.equal(now.getTime() - f.from.getTime(), 7 * 86_400_000);
    assert.equal(f.platform, null);
  });

  it("to 는 그날을 포함한다", () => {
    const f = parseFilter({ from: "2026-11-01", to: "2026-11-07" }, 1, now);
    assert.equal(f.to.getTime() - f.from.getTime(), 7 * 86_400_000);
    assert.equal(filterQuery(f), "site=1&from=2026-11-01&to=2026-11-07");
  });

  it("직전 기간은 같은 길이", () => {
    const f = parseFilter({ from: "2026-11-08", to: "2026-11-14" }, 1, now);
    const p = previousPeriod(f);
    assert.equal(p.to.getTime(), f.from.getTime());
    assert.equal(p.to.getTime() - p.from.getTime(), f.to.getTime() - f.from.getTime());
  });

  it("잘못된 값은 400 용 오류", () => {
    assert.throws(() => parseFilter({ from: "2026/11/01" }, 1, now), BadRequest);
    assert.throws(() => parseFilter({ from: "2026-11-10", to: "2026-11-01" }, 1, now), BadRequest);
    assert.throws(() => parseFilter({ platform: "naver" }, 1, now), BadRequest);
  });
});

describe("quadrantOf", () => {
  const base = { exposure: 0.3, ownCitationShare: 0.1 };
  it("기준선 대비 네 칸", () => {
    assert.equal(quadrantOf(0.5, 0.2, base), "strong");
    assert.equal(quadrantOf(0.5, 0.05, base), "mentioned_not_cited");
    assert.equal(quadrantOf(0.1, 0.2, base), "cited_not_mentioned");
    assert.equal(quadrantOf(0.1, 0.05, base), "weak");
  });
  it("값이 없으면 칸도 없다", () => {
    assert.equal(quadrantOf(null, 0.2, base), null);
    assert.equal(quadrantOf(0.5, 0.2, { exposure: null, ownCitationShare: 0.1 }), null);
  });
});

describe("isLowSample", () => {
  it("기준 미만만 경고", () => {
    assert.equal(isLowSample(MIN_SAMPLE - 1), true);
    assert.equal(isLowSample(MIN_SAMPLE), false);
    assert.equal(isLowSample(0), true);
  });
});

describe("toBrandRows", () => {
  const cells: BrandCell[] = [
    { id: 1, name: "에이크미", is_own: true, platform: "chatgpt", mentions: 3, rank_sum: 3 },
    { id: 1, name: "에이크미", is_own: true, platform: "gemini", mentions: 1, rank_sum: 2 },
    { id: 2, name: "볼트폰", is_own: false, platform: "chatgpt", mentions: 6, rank_sum: 12 },
    { id: 3, name: "조용한회사", is_own: false, platform: null, mentions: 0, rank_sum: 0 },
  ];
  const platforms = [
    { platform: "chatgpt" as const, answers: 10 },
    { platform: "gemini" as const, answers: 0 },
  ];
  const rows = toBrandRows(cells, { answers: 10, allMentions: 10 }, platforms);

  it("노출률 높은 순, 언급 없는 브랜드는 0", () => {
    assert.deepEqual(
      rows.map((r) => [r.name, r.exposure]),
      [["볼트폰", 0.6], ["에이크미", 0.4], ["조용한회사", 0]],
    );
  });
  it("점유율·평균 순위는 플랫폼을 합쳐 계산", () => {
    const own = rows.find((r) => r.isOwn)!;
    assert.equal(own.mentions, 4);
    assert.equal(own.mentionShare, 0.4);
    assert.equal(own.avgRank, 5 / 4);
    assert.equal(rows.find((r) => r.id === 3)!.avgRank, null);
  });
  it("플랫폼 칸은 그 플랫폼 답변이 분모, 답변이 없으면 null", () => {
    assert.deepEqual(rows.find((r) => r.isOwn)!.byPlatform, [
      { platform: "chatgpt", answers: 10, exposure: 0.3 },
      { platform: "gemini", answers: 0, exposure: null },
    ]);
  });
  it("답변이 없으면 비율은 null", () => {
    const empty = toBrandRows(cells, { answers: 0, allMentions: 0 }, []);
    assert.ok(empty.every((r) => r.exposure === null && r.mentionShare === null && r.byPlatform.length === 0));
  });
});

describe("exposureChanges", () => {
  const cur = [
    { id: "1", label: "질문 가", answers: 40, exposed: 20 },
    { id: "2", label: "질문 나", answers: 40, exposed: 4 },
    { id: "3", label: "새 질문", answers: 10, exposed: 5 },
  ];
  const prev = [
    { id: "1", label: "질문 가", answers: 40, exposed: 16 },
    { id: "2", label: "질문 나", answers: 40, exposed: 20 },
    { id: "4", label: "빠진 질문", answers: 0, exposed: 0 },
  ];
  const rows = exposureChanges(cur, prev);

  it("변화 폭(절댓값) 큰 순, 비교 못 하는 줄은 뒤", () => {
    assert.deepEqual(
      rows.map((r) => r.id),
      ["2", "1", "3", "4"],
    );
  });
  it("값과 차이", () => {
    const r = rows[0]!;
    assert.equal(r.exposure, 0.1);
    assert.equal(r.previousExposure, 0.5);
    assert.ok(Math.abs(r.delta! + 0.4) < 1e-9);
    assert.equal(r.lowSample, false);
  });
  it("한쪽 기간에 없거나 답변이 0 이면 null, 표본 경고", () => {
    const fresh = rows.find((r) => r.id === "3")!;
    assert.equal(fresh.previousExposure, null);
    assert.equal(fresh.delta, null);
    assert.equal(fresh.previousAnswers, 0);
    assert.equal(fresh.lowSample, true);
    assert.equal(rows.find((r) => r.id === "4")!.exposure, null);
  });
});

describe("urlShifts", () => {
  const u = (url: string, citations: number) => ({ url, domain: "a.example", type: "other", citations });
  const r = urlShifts(
    [u("https://a.example/1", 2), u("https://a.example/2", 5), u("https://a.example/3", 1), u("https://a.example/5", 4)],
    [u("https://a.example/1", 9), u("https://a.example/4", 3), u("https://a.example/5", 4)],
  );
  it("수가 바뀐 URL 만, 변화 폭 큰 순", () => {
    assert.deepEqual(
      r.rows.map((x) => [x.url.slice(-1), x.previousCitations, x.citations]),
      [["1", 9, 2], ["2", 0, 5], ["4", 3, 0], ["3", 0, 1]],
    );
    assert.equal(r.total, 4);
  });
  it("limit 은 줄만 자르고 전체 수는 남긴다", () => {
    const x = urlShifts([u("https://a.example/1", 1), u("https://a.example/2", 1)], [], 1);
    assert.equal(x.rows.length, 1);
    assert.equal(x.total, 2);
  });
});
