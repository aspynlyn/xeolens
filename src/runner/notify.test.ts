import assert from "node:assert/strict";
import { test } from "node:test";
import { buildRunNotice, type SiteResult } from "./notify";

const run = {
  status: "partial",
  // 시간대 표시가 없어 어느 TZ 에서 돌려도 같은 날이다
  startedAt: new Date("2026-12-25T04:00:00"),
  finishedAt: new Date("2026-12-25T04:05:00"),
  error: "실패 2/82회",
  plannedCalls: 82,
  doneCalls: 82,
};
const acme: SiteResult = {
  siteId: 1,
  name: "에이크미 <본점>",
  sample: { answers: 80, failed: 2, lowSample: false },
  metrics: { exposure: 0.25, mentionShare: 0.5, avgRank: 1.5, ownCitationShare: null },
  previous: { exposure: 0.3, mentionShare: 0.5, avgRank: 1.25, ownCitationShare: 0.1 },
};

test("실행 알림: 사이트별 지표와 지난 수집 대비 변화", () => {
  assert.equal(
    buildRunNotice(run, [acme], "https://lens.acme.test/"),
    [
      "*⚠️ AI 답변 수집 일부 실패*",
      "2026-12-25(금)",
      "메모: 실패 2/82회",
      "",
      "*에이크미 &lt;본점&gt;* (답변 80개)",
      "🔴 실패 2개, 불완전",
      "• 노출률: 25.0% (-5.0%p)",
      "• 언급 점유율: 50.0% (변화 없음)",
      "• 평균 언급 순위: 1.50 (지난번 1.25)",
      "• 자사 인용 비중: –",
      "<https://lens.acme.test/?site=1&amp;from=2026-12-25&amp;to=2026-12-25|개요 열기>",
    ].join("\n"),
  );
});

test("실행 알림: 견줄 수집이 없거나 표본이 적으면 그렇다고 적고, PUBLIC_URL 이 없으면 링크를 뺀다", () => {
  const first = { ...acme, name: "볼트폰", sample: { answers: 4, failed: 0, lowSample: true }, previous: null };
  const text = buildRunNotice({ ...run, status: "ok", error: null }, [first], null);
  assert.match(text, /완료\*\n2026-12-25\(금\)\n\n\*볼트폰\* \(답변 4개\)\n🟡 표본 적음\n⚪ 비교할 지난 수집 없음\n• 노출률: 25\.0%\n/);
  assert.doesNotMatch(text, /[<>]|메모|호출|%p/);
});

test("실행 알림: 호출을 다 못 했으면 몇 회에서 멈췄는지 적는다", () => {
  assert.match(buildRunNotice({ ...run, doneCalls: 40 }, [acme], null), /\n호출 82회 중 40회만 끝남\n/);
});

test("실행 알림: 답변을 하나도 못 받고 끝난 실행도 이유를 알린다", () => {
  assert.equal(
    buildRunNotice({ ...run, status: "failed", error: "API 키가 하나도 없습니다.", plannedCalls: 0, doneCalls: 0 }, [], null),
    "*❌ AI 답변 수집 실패*\n2026-12-25(금)\n메모: API 키가 하나도 없습니다.",
  );
});
