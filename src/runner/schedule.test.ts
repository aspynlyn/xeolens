import assert from "node:assert/strict";
import { test } from "node:test";
import { isScheduleDue } from "./schedule";

const SEOUL = "Asia/Seoul";
// 서울 시각을 그대로 적기 위한 도우미(서울은 UTC+9, 서머타임 없음)
const kst = (s: string) => new Date(`${s}+09:00`);

test("시각을 안 정하면 간격만 본다", () => {
  const s = { intervalHours: 24, hour: null };
  assert.equal(isScheduleDue(s, null, kst("2026-11-24T15:00:00")), true);
  assert.equal(isScheduleDue(s, kst("2026-11-23T15:30:00"), kst("2026-11-24T15:00:00")), false);
  assert.equal(isScheduleDue(s, kst("2026-11-23T15:00:00"), kst("2026-11-24T15:00:00")), true);
});

test("간격 0 이면 끈다", () => {
  assert.equal(isScheduleDue({ intervalHours: 0, hour: 3 }, null, kst("2026-11-24T04:00:00"), SEOUL), false);
});

test("시각을 정하면 그 시각 전에는 넣지 않는다", () => {
  const s = { intervalHours: 168, hour: 3 };
  assert.equal(isScheduleDue(s, null, kst("2026-11-24T02:59:00"), SEOUL), false);
  assert.equal(isScheduleDue(s, null, kst("2026-11-24T03:00:00"), SEOUL), true);
});

test("주 1회 + 새벽 3시: 7일째 3시에 넣는다", () => {
  const s = { intervalHours: 168, hour: 3 };
  const last = kst("2026-11-17T03:40:00");
  assert.equal(isScheduleDue(s, last, kst("2026-11-23T03:00:00"), SEOUL), false);
  // 지난번이 3시 40분이었어도 7일째 3시 정각에 넣는다(시간 단위로 세면 한 시간 놓쳐 하루가 밀린다)
  assert.equal(isScheduleDue(s, last, kst("2026-11-24T03:00:00"), SEOUL), true);
});

test("그 시각에 꺼져 있었으면 켜진 뒤 넣고, 다음은 다시 3시로 돌아온다", () => {
  const s = { intervalHours: 24, hour: 3 };
  assert.equal(isScheduleDue(s, kst("2026-11-23T03:00:00"), kst("2026-11-24T14:00:00"), SEOUL), true);
  const late = kst("2026-11-24T14:00:00");
  assert.equal(isScheduleDue(s, late, kst("2026-11-24T23:00:00"), SEOUL), false);
  assert.equal(isScheduleDue(s, late, kst("2026-11-25T03:00:00"), SEOUL), true);
});

test("하루보다 짧은 간격에 시각을 정하면 하루 한 번", () => {
  const s = { intervalHours: 6, hour: 3 };
  assert.equal(isScheduleDue(s, kst("2026-11-24T03:00:00"), kst("2026-11-24T09:00:00"), SEOUL), false);
  assert.equal(isScheduleDue(s, kst("2026-11-24T03:00:00"), kst("2026-11-25T03:00:00"), SEOUL), true);
});

test("날짜는 정한 시간대 기준으로 센다", () => {
  const s = { intervalHours: 24, hour: 3 };
  // 서울로는 11-23 10:00 → 11-24 03:00 이라 날짜가 바뀌었지만,
  // UTC 로는 11-23 01:00 → 11-23 18:00 이라 같은 날이다.
  const last = kst("2026-11-23T10:00:00");
  const now = kst("2026-11-24T03:00:00");
  assert.equal(isScheduleDue(s, last, now, SEOUL), true);
  assert.equal(isScheduleDue(s, last, now, "UTC"), false);
});
