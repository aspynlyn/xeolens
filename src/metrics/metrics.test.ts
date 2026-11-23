import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BadRequest, filterQuery, parseFilter, previousPeriod } from "./filter";
import { quadrantOf } from "./queries";

describe("parseFilter", () => {
  const now = new Date("2026-11-23T12:00:00");

  it("기본은 지금부터 7일 전까지", () => {
    const f = parseFilter({}, now);
    assert.equal(f.to.getTime(), now.getTime());
    assert.equal(now.getTime() - f.from.getTime(), 7 * 86_400_000);
    assert.equal(f.platform, null);
  });

  it("to 는 그날을 포함한다", () => {
    const f = parseFilter({ from: "2026-11-01", to: "2026-11-07" }, now);
    assert.equal(f.to.getTime() - f.from.getTime(), 7 * 86_400_000);
    assert.equal(filterQuery(f), "from=2026-11-01&to=2026-11-07");
  });

  it("직전 기간은 같은 길이", () => {
    const f = parseFilter({ from: "2026-11-08", to: "2026-11-14" }, now);
    const p = previousPeriod(f);
    assert.equal(p.to.getTime(), f.from.getTime());
    assert.equal(p.to.getTime() - p.from.getTime(), f.to.getTime() - f.from.getTime());
  });

  it("잘못된 값은 400 용 오류", () => {
    assert.throws(() => parseFilter({ from: "2026/11/01" }, now), BadRequest);
    assert.throws(() => parseFilter({ from: "2026-11-10", to: "2026-11-01" }, now), BadRequest);
    assert.throws(() => parseFilter({ platform: "naver" }, now), BadRequest);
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
