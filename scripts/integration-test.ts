// 실제 Postgres 로 수집 흐름 전체를 한 번 돌려 본다. CI 와 로컬에서 같이 쓴다.
//   DATABASE_URL=<빈 DB> pnpm build && pnpm test:integration
// 하는 일: 마이그레이션 → 가짜 AI 서버·web·worker 띄우기 → 쓰기 API 로 브랜드·질문 넣기
//         → 실행 요청 → worker 가 끝낼 때까지 기다리기 → 읽기 API 응답 확인.
// 키는 필요 없다. 가짜 AI 서버가 정해진 답을 준다(scripts/fake-ai-server.ts).
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import type { Overview, RunRow, CitationsReport, SettingsOut } from "../packages/types/index";

const WEB_PORT = Number(process.env.IT_WEB_PORT) || 3517;
const AI_PORT = Number(process.env.IT_AI_PORT) || 4517;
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
  OPENAI_BASE_URL: AI,
  GEMINI_BASE_URL: AI,
  PERPLEXITY_BASE_URL: AI,
  SAMPLES_PER_PROMPT: "1",
  // 정기 실행은 끄고 이 테스트가 넣은 실행만 돌린다
  SCHEDULE_INTERVAL_HOURS: "0",
  WORKER_POLL_SECONDS: "1",
  FAKE_AI_PORT: String(AI_PORT),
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

async function main() {
  await run("pnpm", ["db:migrate"]);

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
  // 질문 2개 x 플랫폼 3곳 x 표본 1. FAIL 질문 3건이 실패해 partial 이어야 한다(실패를 숨기지 않는다).
  assert.equal(done.status, "partial", `실행 상태: ${done.status} ${done.error ?? ""}`);
  assert.equal(done.plannedCalls, 6);
  assert.equal(done.doneCalls, 6);
  console.log(`✓ 실행 ${done.id} partial (6건 중 3건 실패)`);

  const ov = await call<Overview>("GET", "/api/v1/overview", READ);
  assert.equal(ov.status, 200);
  assert.deepEqual(ov.json.sample, { answers: 3, failed: 3 });
  // 에이크미는 chatgpt(ACME·에이크미)와 perplexity 답에 나오고 gemini 답에는 없다.
  assert.ok(close(ov.json.metrics.exposure, 2 / 3), `노출률 ${ov.json.metrics.exposure}`);
  assert.ok(ov.json.metrics.ownCitationShare !== null && ov.json.metrics.ownCitationShare > 0);
  assert.equal(ov.json.byPlatform.length, 3);
  console.log("✓ /api/v1/overview");

  const cites = await call<CitationsReport>("GET", "/api/v1/citations", READ);
  assert.equal(cites.status, 200);
  const domains = cites.json.domains.map((d) => d.domain);
  assert.ok(domains.includes("acme.test") && domains.includes("bolt.test"), `인용 도메인: ${domains.join(", ")}`);
  console.log("✓ /api/v1/citations");

  for (const path of ["/api/v1/prompts", "/api/v1/tags", "/api/v1/brands", "/api/v1/domain-labels"]) {
    assert.equal((await call("GET", path, READ)).status, 200, path);
  }
  console.log("✓ 나머지 읽기 API");
  console.log("통합 테스트 통과");
}

main()
  .catch((err: unknown) => {
    console.error("통합 테스트 실패:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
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
