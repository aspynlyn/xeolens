// 개발 모드로 web 과 worker 를 함께 띄운다.
//   pnpm dev:direct   플랫폼 API 키로 직접 부른다(.env 의 *_API_KEY 또는 설정 화면)
//   pnpm dev:gateway  AI 게이트웨이를 거쳐 부른다(.env 의 AI_GATEWAY_URL, AI_GATEWAY_TOKEN)
// DATABASE_URL 이 없으면 compose 의 db 를 띄워 거기 붙는다. 마이그레이션을 먼저 돌린다.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";

const mode = process.argv[2];
if (mode !== "direct" && mode !== "gateway") {
  console.error("사용법: tsx scripts/dev.ts <direct|gateway>");
  process.exit(2);
}

if (existsSync(".env")) process.loadEnvFile(".env");
const env: NodeJS.ProcessEnv = { ...process.env };

if (mode === "gateway") {
  const missing = ["AI_GATEWAY_URL", "AI_GATEWAY_TOKEN"].filter((k) => !env[k]);
  if (missing.length) {
    console.error(`[dev] gateway 모드에는 ${missing.join(", ")} 가 필요합니다. .env 에 넣으세요.`);
    process.exit(1);
  }
} else {
  // .env 에 게이트웨이 설정이 같이 있어도 direct 는 직접 부른다.
  for (const k of ["AI_GATEWAY_URL", "AI_GATEWAY_TOKEN", "AI_GATEWAY_PLATFORMS"]) delete env[k];
}

function run(cmd: string, args: string[]): void {
  const r = spawnSync(cmd, args, { stdio: "inherit", env });
  if (r.status !== 0) {
    console.error(`[dev] 실패: ${cmd} ${args.join(" ")}`);
    process.exit(r.status ?? 1);
  }
}

if (!env.DATABASE_URL) {
  const port = env.DEV_DB_PORT || "5433";
  console.log(`[dev] DATABASE_URL 이 없어 내장 db 를 127.0.0.1:${port} 에 띄웁니다.`);
  run("docker", ["compose", "-f", "compose.yaml", "-f", "compose.dev.yaml", "up", "-d", "--wait", "db"]);
  env.DATABASE_URL = `postgres://xeolens:xeolens@127.0.0.1:${port}/xeolens`;
}

run("pnpm", ["-s", "db:migrate"]);
console.log(`[dev] ${mode} 모드로 web(http://localhost:${env.PORT || 3000})과 worker 를 띄웁니다. 끝내려면 Ctrl+C.`);

const children: ChildProcess[] = [];
let stopping = false;

function start(name: string, cmd: string, args: string[]): void {
  const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], env });
  const prefix = (chunk: Buffer) =>
    chunk
      .toString()
      .split("\n")
      .filter((l) => l.length > 0)
      .map((l) => `[${name}] ${l}\n`)
      .join("");
  child.stdout?.on("data", (c: Buffer) => process.stdout.write(prefix(c)));
  child.stderr?.on("data", (c: Buffer) => process.stderr.write(prefix(c)));
  // 하나가 죽으면 다른 쪽도 내린다. 반쯤 뜬 상태로 두지 않는다.
  child.on("exit", (code) => {
    if (stopping) return;
    console.error(`[dev] ${name} 가 끝났습니다(코드 ${code}). 나머지도 내립니다.`);
    stop(code ?? 1);
  });
  children.push(child);
}

function stop(code: number): void {
  stopping = true;
  for (const c of children) if (c.exitCode === null) c.kill("SIGTERM");
  process.exitCode = code;
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

start("web", "pnpm", ["-s", "dev"]);
start("worker", "pnpm", ["-s", "worker"]);
