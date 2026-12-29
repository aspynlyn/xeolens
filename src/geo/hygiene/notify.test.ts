import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import type { HygieneRunOut, HygieneSummary } from "../../metrics/types";
import { buildNotice, errorText, postNotice } from "./notify";

const summary: HygieneSummary = {
  sitemap: 740, sitemapTop: {}, crawled: 812,
  error: 3, warn: 12, info: 40,
  new: 2, open: 53, resolved: 5, carried: 0, suppressed: 0, newlySuppressed: 0,
  unjudged: 0, unjudgedPages: [], lostPages: [], lostSources: [], uncrawledLinks: 0, skippedRules: [], notes: [], exceptionHits: [],
};
const run: HygieneRunOut = {
  auditId: 12, siteId: 1, trigger: "schedule", status: "ok",
  // 시간대 표시가 없어 어느 TZ 에서 돌려도 같은 날이다
  startedAt: new Date("2026-12-21T12:00:00").toISOString(),
  finishedAt: null, error: null, base: "https://acme.test", baselineAuditId: 11, rulesVersion: 1,
  summary, notifiedAt: null, notifyError: null,
};
const preview = { cards: 24, missingImages: 2 };

test("알림: 끝난 감사", () => {
  assert.equal(
    buildNotice(run, "에이크미", preview, "https://lens.acme.test/"),
    [
      "*✅ 에이크미 위생 감사 완료*",
      "2026-12-21(월), 812쪽 확인",
      "",
      "*새로 생긴 문제 2개*, 해소 5개",
      "지금 있는 문제",
      "🔴 오류 3개",
      "🟡 경고 12개",
      "🔵 참고 40개",
      "",
      "🖼️ 공유 이미지 없는 카드 2장",
      "",
      "<https://lens.acme.test/hygiene?site=1&id=12|리포트 열기>",
      "<https://lens.acme.test/preview?site=1&id=12|공유 미리보기 열기>",
    ].join("\n"),
  );
});

test("알림: 0 인 항목은 빼고, 문제가 없으면 없다고 적는다", () => {
  const quiet = { ...summary, new: 0, resolved: 0, error: 0, info: 0 };
  const text = buildNotice({ ...run, summary: quiet }, "에이크미", { cards: 4, missingImages: 0 }, null);
  assert.equal(text, "*✅ 에이크미 위생 감사 완료*\n2026-12-21(월), 812쪽 확인\n\n*새로 생긴 문제 없음*\n지금 있는 문제\n🟡 경고 12개");
  assert.match(buildNotice({ ...run, summary: { ...quiet, warn: 0 } }, "에이크미", preview, null), /\n지금 있는 문제 없음\n/);
});

test("알림: 판정하지 못한 것이 있으면 한 줄 더 적는다", () => {
  const s: HygieneSummary = { ...summary, unjudged: 2, carried: 4, skippedRules: [{ rule: "orphan_no_inbound", reason: "" }] };
  const text = buildNotice({ ...run, status: "partial", summary: s }, "에이크미", preview, null);
  assert.match(text, /^\*⚠️ 에이크미 위생 감사 일부만 확인\*\n/);
  assert.match(text, /\n⚪ 판정 못 함: 페이지 2쪽, 규칙 1개, 보류한 문제 4개\n/);
  const cut = buildNotice({ ...run, status: "partial", summary: { ...summary, crawled: 4069, uncrawledLinks: 1234 } }, "에이크미", preview, null);
  assert.match(cut, /\n⚪ 판정 못 함: 읽지 않은 링크 1,234개\n/);
  assert.match(cut, /, 4,069쪽 확인\n/);
});

test("알림: 견줄 감사가 없으면 새로 생김을 0 으로 적지 않는다", () => {
  const text = buildNotice({ ...run, baselineAuditId: null }, "에이크미", preview, null);
  assert.match(text, /\n비교할 지난 감사 없음\n/);
  assert.doesNotMatch(text, /새로 생긴/);
});

test("알림: 실패한 감사는 이유를 적고 미리보기는 그대로 둔다", () => {
  const failed: HygieneRunOut = { ...run, status: "failed", summary: null, error: "사이트맵 <index> & 오류" };
  assert.equal(
    buildNotice(failed, "A&B <볼트폰>", null, "https://lens.acme.test"),
    [
      "*❌ A&amp;B &lt;볼트폰&gt; 위생 감사 실패*",
      "2026-12-21(월)",
      "",
      "이유: 사이트맵 &lt;index&gt; &amp; 오류",
      "",
      "공유 미리보기는 갱신하지 않음",
      "",
      "<https://lens.acme.test/hygiene?site=1&id=12|리포트 열기>",
    ].join("\n"),
  );
});

test("알림: PUBLIC_URL 이 없으면 링크를 뺀다", () => {
  assert.doesNotMatch(buildNotice(run, "에이크미", preview, null), /[<>]/);
});

test("웹훅: 2xx 만 보낸 것으로 치고, 이유에 주소를 남기지 않는다", async () => {
  const bodies: string[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c)).on("end", () => {
      bodies.push(body);
      const status = Number(req.url!.split("/")[1]);
      res.writeHead(status, status === 302 ? { location: "/200/secret" } : {}).end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const hook = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    assert.equal(await postNotice(`${hook}/204/secret`, "안녕"), null);
    assert.deepEqual(JSON.parse(bodies[0]!), { text: "안녕" });
    assert.equal(await postNotice(`${hook}/500/secret`, "x"), "HTTP 500");
    assert.equal(await postNotice(`${hook}/302/secret`, "x"), "연결 실패");
    assert.equal(bodies.length, 3); // 넘겨진 주소로는 보내지 않는다
  } finally {
    await new Promise((r) => server.close(r));
  }
  assert.equal(await postNotice(`${hook}/200/secret`, "x"), "연결 실패");
  assert.equal(await postNotice("주소아님/secret", "x"), "연결 실패");
});

test("오류 문구: 원인이 있으면 쿼리 인자가 든 바깥 문구를 쓰지 않는다", () => {
  assert.equal(errorText(new Error("Failed query ... params: 비밀", { cause: new Error("연결 끊김") })), "연결 끊김");
  assert.equal(errorText(new Error("그냥 오류")), "그냥 오류");
});
