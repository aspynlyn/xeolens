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
      "*위생 감사 2026-12-21(월) 완료* · 에이크미",
      "사이트맵 740 · 읽음 812 · 새로 생김 2 · 해소 5",
      "오류 3 · 경고 12 · 참고 40",
      "<https://lens.acme.test/hygiene?site=1&id=12|리포트 열기>",
      "",
      "*공유 미리보기*",
      "카드 24장 · 이미지 없음 2장",
      "<https://lens.acme.test/preview?site=1&id=12|미리보기 열기>",
    ].join("\n"),
  );
});

test("알림: 판정하지 못한 것이 있으면 한 줄 더 적는다", () => {
  const s: HygieneSummary = { ...summary, unjudged: 2, carried: 4, skippedRules: [{ rule: "orphan_no_inbound", reason: "" }] };
  const text = buildNotice({ ...run, status: "partial", summary: s }, "에이크미", preview, null);
  assert.match(text, /\n판정 못 함: 페이지 2 · 건너뛴 규칙 1 · 보류 4\n/);
  const cut = buildNotice({ ...run, status: "partial", summary: { ...summary, uncrawledLinks: 7 } }, "에이크미", preview, null);
  assert.match(cut, /\n판정 못 함: 페이지 0 · 건너뛴 규칙 0 · 보류 0 · 읽지 않은 링크 7\n/);
});

test("알림: 견줄 감사가 없으면 새로 생김을 0 으로 적지 않는다", () => {
  const text = buildNotice({ ...run, baselineAuditId: null }, "에이크미", preview, null);
  assert.match(text, /읽음 812 · 비교할 지난 감사 없음\n/);
  assert.doesNotMatch(text, /새로 생김/);
});

test("알림: 실패한 감사는 이유를 적고 미리보기는 그대로 둔다", () => {
  const failed: HygieneRunOut = { ...run, status: "failed", summary: null, error: "사이트맵 <index> & 오류" };
  assert.equal(
    buildNotice(failed, "A&B <볼트폰>", null, "https://lens.acme.test"),
    [
      "*위생 감사 2026-12-21(월) 실패* · A&amp;B &lt;볼트폰&gt;",
      "이유: 사이트맵 &lt;index&gt; &amp; 오류",
      "<https://lens.acme.test/hygiene?site=1&id=12|리포트 열기>",
      "",
      "*공유 미리보기*",
      "이번 감사가 실패해 갱신하지 않음",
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
