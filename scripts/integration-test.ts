// 실제 Postgres 로 수집 흐름 전체를 한 번 돌려 본다. CI 와 로컬에서 같이 쓴다.
//   DATABASE_URL=<빈 DB> pnpm build && pnpm test:integration
// 하는 일: 마이그레이션 → 가짜 AI 서버·가짜 자사 사이트·web·worker 띄우기 → 쓰기 API 로 브랜드·질문 넣기
//         → 실행 요청 → worker 가 끝낼 때까지 기다리기 → 읽기 API 응답 확인 → 사이트 진단 요청과 결과 확인.
// 키는 필요 없다. 가짜 AI 서버가 정해진 답을 준다(scripts/fake-ai-server.ts).
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import type { AuditReport, AuditRow, BrandOut, Overview, RunRow, CitationsReport, SettingsOut, SiteOut } from "../packages/types/index";

const WEB_PORT = Number(process.env.IT_WEB_PORT) || 3517;
const AI_PORT = Number(process.env.IT_AI_PORT) || 4517;
const SITE_PORT = Number(process.env.IT_SITE_PORT) || 4518;
const SITE = `http://127.0.0.1:${SITE_PORT}`;
const BASE = `http://127.0.0.1:${WEB_PORT}`;
const READ = "it-read-token";
const WRITE = "it-write-token";

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL 이 필요합니다(비어 있는 테스트용 DB).");
  process.exit(1);
}

const AI = `http://127.0.0.1:${AI_PORT}`;
const env = {
  ...process.env,
  API_TOKEN: READ,
  API_WRITE_TOKEN: WRITE,
  APP_SECRET: "integration-test-secret-0123456789abcdef",
  OPENAI_API_KEY: "fake",
  GEMINI_API_KEY: "fake",
  PERPLEXITY_API_KEY: "fake",
  ANTHROPIC_API_KEY: "fake",
  OPENAI_BASE_URL: AI,
  GEMINI_BASE_URL: AI,
  PERPLEXITY_BASE_URL: AI,
  ANTHROPIC_BASE_URL: AI,
  SAMPLES_PER_PROMPT: "1",
  // 정기 실행은 끄고 이 테스트가 넣은 실행만 돌린다
  SCHEDULE_INTERVAL_HOURS: "0",
  WORKER_POLL_SECONDS: "1",
  FAKE_AI_PORT: String(AI_PORT),
  // 사이트 진단은 아래 가짜 자사 사이트에서 시작한다
  AUDIT_START_URLS: `${SITE}/`,
  AUDIT_DELAY_MS: "0",
  AUDIT_MAX_PAGES: "10",
  PORT: String(WEB_PORT),
};

const children: ChildProcess[] = [];

function start(name: string, cmd: string, args: string[]): ChildProcess {
  // pnpm 밑에 next·tsx 가 또 뜨므로 프로세스 묶음으로 띄워 끝날 때 묶음째 끈다.
  const child = spawn(cmd, args, { env, stdio: ["ignore", "pipe", "pipe"], detached: true });
  for (const stream of [child.stdout, child.stderr]) {
    if (stream) createInterface({ input: stream }).on("line", (line) => console.log(`  [${name}] ${line}`));
  }
  children.push(child);
  return child;
}

function run(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env, stdio: "inherit" });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} ${args.join(" ")} 가 ${code} 로 끝남`))));
  });
}

async function call<T>(method: string, path: string, token: string | null, body?: unknown): Promise<{ status: number; json: T }> {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as T };
}

async function waitFor<T>(what: string, fn: () => Promise<T | undefined>, seconds = 60): Promise<T> {
  for (let i = 0; i < seconds * 2; i++) {
    try {
      const v = await fn();
      if (v !== undefined) return v;
    } catch {
      // 아직 안 떴다
    }
    await sleep(500);
  }
  throw new Error(`${what} 을(를) ${seconds}초 안에 확인하지 못했습니다.`);
}

const close = (a: number | null, b: number) => a !== null && Math.abs(a - b) < 1e-9;

// 가짜 자사 사이트. 검색 크롤러를 막은 경로, 인용 차단 지시어, 빈 앱 껍데기를 하나씩 둔다.
const LONG = "에이크미 요금제 안내 ".repeat(120);
const SITE_PAGES: Record<string, [string, string]> = {
  "/robots.txt": ["text/plain", `User-agent: *\nDisallow:\n\nUser-agent: PerplexityBot\nDisallow: /private\n\nSitemap: ${SITE}/sitemap.xml\n`],
  "/sitemap.xml": ["application/xml", `<urlset><url><loc>${SITE}/guide</loc></url><url><loc>${SITE}/private/plan</loc></url></urlset>`],
  "/": ["text/html", `<html lang="ko"><body><p>${LONG}</p><h2>안내</h2><a href="/app">앱</a><a href="/gone">없는 페이지</a></body></html>`],
  "/guide": [
    "text/html",
    `<html><head><title>에이크미 개통 안내</title><meta name="description" content="에이크미 개통 절차"><link rel="canonical" href="/guide"><script type="application/ld+json">{"@type":"Article","dateModified":"2026-11-20"}</script></head><body><h1>개통 안내</h1><h2>개통</h2><p>${LONG}</p></body></html>`,
  ],
  "/private/plan": ["text/html", `<html><head><meta name="robots" content="nosnippet"></head><body><p>${LONG}</p></body></html>`],
  "/app": ["text/html", `<html><body><div id="root"></div></body></html>`],
};
const site = createServer((req, res) => {
  const page = SITE_PAGES[(req.url ?? "/").split("?")[0]!];
  if (!page) return void res.writeHead(404).end();
  res.writeHead(200, { "content-type": `${page[0]}; charset=utf-8` }).end(page[1]);
});

async function main() {
  await run("pnpm", ["db:migrate"]);
  await new Promise<void>((resolve) => site.listen(SITE_PORT, "127.0.0.1", resolve));

  start("fake-ai", "pnpm", ["exec", "tsx", "scripts/fake-ai-server.ts"]);
  start("web", "pnpm", ["exec", "next", "start", "-p", String(WEB_PORT)]);
  start("worker", "pnpm", ["worker"]);

  await waitFor("web 상태 확인", async () => {
    const r = await call<{ ok: boolean }>("GET", "/api/health", null);
    return r.status === 200 && r.json.ok ? true : undefined;
  });
  console.log("✓ /api/health");

  // 권한: 토큰 없음 401, 읽기 토큰으로 쓰기 403
  assert.equal((await call("GET", "/api/v1/overview", null)).status, 401);
  assert.equal((await call("POST", "/api/v1/runs", READ)).status, 403);
  console.log("✓ 토큰 권한");

  // 브랜드와 질문(가짜 답은 fake-ai-server.ts 참고)
  const own = await call("POST", "/api/v1/brands", WRITE, {
    name: "에이크미",
    isOwn: true,
    aliases: ["ACME"],
    domains: ["acme.test"],
  });
  assert.equal(own.status, 201);
  assert.equal((await call("POST", "/api/v1/brands", WRITE, { name: "볼트폰", domains: ["bolt.test"] })).status, 201);
  assert.equal(
    (
      await call("POST", "/api/v1/prompts", WRITE, {
        prompts: [{ text: "휴대폰 어디서 사요?", tags: ["구매처"] }, { text: "FAIL 나는 질문", tags: ["구매처"] }],
      })
    ).status,
    201,
  );
  console.log("✓ 쓰기 API 로 브랜드·질문 등록");

  const settings = await call<SettingsOut>("PATCH", "/api/v1/settings", WRITE, { scheduleHour: 3 });
  assert.equal(settings.status, 200);
  assert.equal(settings.json.scheduleHour, 3);
  assert.equal((await call("PATCH", "/api/v1/settings", WRITE, { scheduleHour: 24 })).status, 400);
  console.log("✓ 설정 API");

  const queued = await call<{ id: number }>("POST", "/api/v1/runs", WRITE);
  assert.equal(queued.status, 200);
  const done = await waitFor("실행 완료", async () => {
    const r = await call<{ runs: RunRow[] }>("GET", "/api/v1/runs", READ);
    const row = r.json.runs.find((x) => x.id === queued.json.id);
    return row && row.status !== "queued" && row.status !== "running" ? row : undefined;
  });
  // 질문 2개 x 플랫폼 4곳 x 표본 1. FAIL 질문 4건이 실패해 partial 이어야 한다(실패를 숨기지 않는다).
  assert.equal(done.status, "partial", `실행 상태: ${done.status} ${done.error ?? ""}`);
  assert.equal(done.plannedCalls, 8);
  assert.equal(done.doneCalls, 8);
  console.log(`✓ 실행 ${done.id} partial (8건 중 4건 실패)`);

  const ov = await call<Overview>("GET", "/api/v1/overview", READ);
  assert.equal(ov.status, 200);
  assert.deepEqual(ov.json.sample, { answers: 4, failed: 4, lowSample: true });
  // 에이크미는 chatgpt(ACME·에이크미), perplexity, claude 답에 나오고 gemini 답에는 없다.
  assert.ok(close(ov.json.metrics.exposure, 3 / 4), `노출률 ${ov.json.metrics.exposure}`);
  assert.ok(ov.json.metrics.ownCitationShare !== null && ov.json.metrics.ownCitationShare > 0);
  assert.equal(ov.json.byPlatform.length, 4);
  const acme = ov.json.brands.find((b) => b.isOwn);
  assert.ok(acme && close(acme.exposure, 3 / 4), `브랜드 순위의 자사 노출률 ${acme?.exposure}`);
  assert.equal(acme.byPlatform.length, 4);
  // 직전 기간에는 답변이 없어 비교할 수 없다(null, 0 이 아니다).
  assert.equal(ov.json.changes.platforms.length, 4);
  assert.ok(ov.json.changes.platforms.every((c) => c.previousExposure === null && c.delta === null && c.lowSample));
  console.log("✓ /api/v1/overview");

  const cites = await call<CitationsReport>("GET", "/api/v1/citations", READ);
  assert.equal(cites.status, 200);
  const domains = cites.json.domains.map((d) => d.domain);
  assert.ok(domains.includes("acme.test") && domains.includes("bolt.test"), `인용 도메인: ${domains.join(", ")}`);
  assert.ok(cites.json.urlShifts.total > 0 && cites.json.urlShifts.rows.every((x) => x.previousCitations === 0), "직전 기간이 비어 모든 URL 이 처음 인용");
  console.log("✓ /api/v1/citations");

  // 사이트 진단: 가짜 자사 사이트를 자사 도메인에 넣고 진단을 돌린다.
  // 가짜 AI 답이 인용한 www.acme.test 페이지는 실제로 없는 주소라 연결 실패로 partial 이어야 한다.
  const ownId = (own.json as { id: number }).id;
  assert.equal((await call("PATCH", `/api/v1/brands/${ownId}`, WRITE, { domains: ["acme.test", "127.0.0.1"] })).status, 200);
  assert.equal((await call("GET", "/api/v1/site-audits/latest", READ)).status, 404);
  assert.equal((await call("POST", "/api/v1/site-audits", READ)).status, 403);
  const audit = await call<{ id: number }>("POST", "/api/v1/site-audits", WRITE);
  assert.equal(audit.status, 200);
  const auditDone = await waitFor("사이트 진단 완료", async () => {
    const r = await call<{ audits: AuditRow[] }>("GET", "/api/v1/site-audits", READ);
    const row = r.json.audits.find((x) => x.id === audit.json.id);
    return row && row.status !== "queued" && row.status !== "running" ? row : undefined;
  });
  assert.equal(auditDone.status, "partial", `진단 상태: ${auditDone.status} ${auditDone.error ?? ""}`);
  const report = await call<AuditReport>("GET", "/api/v1/site-audits/latest", READ);
  assert.equal(report.status, 200);
  const findingOf = (path: string, check: string) =>
    report.json.pages.find((p) => p.url === `${SITE}${path}`)?.findings.find((f) => f.check === check)?.result;
  assert.equal(findingOf("/private/plan", "ai_crawler_access"), "fail");
  assert.equal(findingOf("/private/plan", "snippet_controls"), "fail");
  assert.equal(findingOf("/app", "server_text"), "fail");
  assert.equal(findingOf("/guide", "structured_data"), "pass");
  assert.equal(findingOf("/", "seo_title"), "fail");
  assert.equal(findingOf("/guide", "seo_canonical"), "pass");
  assert.equal(findingOf("/", "seo_internal_links"), "fail");
  assert.ok(report.json.seo.passRate !== null && report.json.seo.counts.fail > 0, "SEO 통과율은 따로 나와야 한다");
  assert.ok(report.json.pages.some((p) => p.cited && p.error), "인용된 자사 페이지를 먼저 읽고 실패를 남겨야 한다");
  assert.ok(report.json.passRate !== null && report.json.passRate > 0 && report.json.passRate < 1, `통과율 ${report.json.passRate}`);
  console.log(`✓ 사이트 진단 ${auditDone.id} partial, 통과율 ${(report.json.passRate! * 100).toFixed(1)}%`);

  for (const path of ["/api/v1/prompts", "/api/v1/tags", "/api/v1/brands", "/api/v1/domain-labels"]) {
    assert.equal((await call("GET", path, READ)).status, 200, path);
  }
  console.log("✓ 나머지 읽기 API");

  // 사이트 두 개: 같은 이름의 자사 브랜드를 도메인만 다르게 두고, 숫자가 사이트별로 갈리는지 본다.
  const before = await call<Overview>("GET", "/api/v1/overview", READ);
  const s2 = await call<SiteOut>("POST", "/api/v1/sites", WRITE, { name: "창업", url: "start.acme.test" });
  assert.equal(s2.status, 201);
  assert.equal(s2.json.url, "https://start.acme.test");
  const site2 = s2.json.id;
  const site1 = before.json.period.siteId;
  // 켜진 사이트가 둘이면 site 없이 묻지 못한다(엉뚱한 사이트 숫자가 나가지 않게).
  assert.equal((await call("GET", "/api/v1/overview", READ)).status, 400);
  assert.equal((await call("POST", "/api/v1/prompts", WRITE, { prompts: [{ text: "x" }] })).status, 400);
  // 경쟁사 볼트폰은 첫 사이트에만 있다. 같은 문장의 질문도 사이트가 다르면 따로 넣는다.
  assert.equal((await call("POST", "/api/v1/brands", WRITE, { site: site2, name: "에이크미", isOwn: true, domains: ["start.acme.test"] })).status, 201);
  assert.equal((await call("POST", "/api/v1/prompts", WRITE, { site: site2, prompts: [{ text: "휴대폰 어디서 사요?" }] })).status, 201);

  const run2 = await call<{ id: number }>("POST", `/api/v1/runs?site=${site2}`, WRITE);
  const done2 = await waitFor("두 번째 사이트 실행 완료", async () => {
    const r = await call<{ runs: RunRow[] }>("GET", `/api/v1/runs?site=${site2}`, READ);
    const row = r.json.runs.find((x) => x.id === run2.json.id);
    return row && row.status !== "queued" && row.status !== "running" ? row : undefined;
  });
  assert.equal(done2.siteId, site2);
  assert.equal(done2.plannedCalls, 4, "두 번째 사이트 질문 1개 x 플랫폼 4곳만 묻는다");
  assert.equal(done2.status, "ok");

  const ov1 = await call<Overview>("GET", `/api/v1/overview?site=${site1}`, READ);
  const ov2 = await call<Overview>("GET", `/api/v1/overview?site=${site2}`, READ);
  assert.deepEqual(ov1.json.sample, before.json.sample, "첫 사이트 숫자는 그대로");
  assert.deepEqual(ov1.json.metrics, before.json.metrics);
  assert.equal(ov2.json.period.siteId, site2);
  assert.equal(ov2.json.sample.answers, 4);
  assert.ok(close(ov2.json.metrics.exposure, 3 / 4), `두 번째 사이트 노출률 ${ov2.json.metrics.exposure}`);
  assert.deepEqual(
    ov2.json.brands.map((b) => b.name),
    ["에이크미"],
    "두 번째 사이트에는 그 사이트 브랜드만",
  );
  const brands2 = await call<{ brands: BrandOut[] }>("GET", `/api/v1/brands?site=${site2}`, READ);
  assert.deepEqual(brands2.json.brands.map((b) => b.siteId), [site2]);

  // acme.test 는 첫 사이트의 자사 도메인이지만 두 번째 사이트(start.acme.test)에는 아니다.
  const c1 = await call<CitationsReport>("GET", `/api/v1/citations?site=${site1}`, READ);
  const c2 = await call<CitationsReport>("GET", `/api/v1/citations?site=${site2}`, READ);
  const typeOf = (r: CitationsReport, d: string) => r.domains.find((x) => x.domain === d || x.domain.endsWith(`.${d}`))?.type;
  assert.equal(typeOf(c1.json, "acme.test"), "own");
  assert.equal(typeOf(c1.json, "bolt.test"), "competitor");
  assert.equal(typeOf(c2.json, "acme.test"), "other");
  assert.equal(typeOf(c2.json, "bolt.test"), "other");
  assert.equal(ov2.json.metrics.ownCitationShare, 0);
  console.log("✓ 사이트 두 개: 실행·지표·인용이 사이트별로 갈림");
  console.log("통합 테스트 통과");
}

main()
  .catch((err: unknown) => {
    console.error("통합 테스트 실패:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    site.close();
    for (const c of children) {
      try {
        if (c.pid) process.kill(-c.pid, "SIGTERM");
      } catch {
        // 이미 끝났다
      }
    }
    // 남은 자식이 있어도 기다리지 않는다(CI 가 멈추지 않게).
    await sleep(1000);
    process.exit(process.exitCode ?? 0);
  });
