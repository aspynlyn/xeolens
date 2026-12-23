import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseBaseline } from "./run";

const DAY = 24 * 3_600_000;
const now = new Date("2026-12-21T03:00:00Z");
const ago = (id: number, days: number, trigger = "schedule") => ({ id, startedAt: new Date(now.getTime() - days * DAY), trigger });

test("비교 대상: 매일 도는 정기 감사는 바로 앞 정기 감사와 견준다", () => {
  // 몇 분 일찍 시작해 간격이 24시간이 조금 안 돼도 하루 전 감사다.
  const daily = [ago(3, 0.99), ago(2, 2), ago(1, 3)];
  assert.equal(chooseBaseline(daily, "schedule", now), 3);
  // 그 사이 수동 감사는 정기 감사의 비교 대상이 되지 않는다.
  assert.equal(chooseBaseline([ago(4, 0.1, "manual"), ...daily], "schedule", now), 3);
});

test("비교 대상: 수동 감사는 48시간 넘게 앞선 가장 최근 것, 없으면 가장 오래된 것과 견준다", () => {
  assert.equal(chooseBaseline([ago(3, 1), ago(2, 2.5), ago(1, 4)], "manual", now), 2);
  assert.equal(chooseBaseline([ago(3, 1), ago(2, 1.5)], "manual", now), 2);
  assert.equal(chooseBaseline([ago(3, 1, "manual"), ago(2, 3, "manual")], "schedule", now), 2);
  assert.equal(chooseBaseline([], "schedule", now), null);
});
