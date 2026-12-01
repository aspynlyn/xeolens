// robots.txt 해석(RFC 9309). 네트워크 없이 계산만 한다.
// - 크롤러 이름과 맞는 그룹을 모두 합치고, 없으면 * 그룹을 쓴다.
// - 경로는 *, $ 를 지원하고 가장 긴 규칙이 이긴다. 길이가 같으면 allow 가 이긴다.
// - robots.txt 가 4xx 면 전부 허용, 5xx·연결 실패면 전부 막힌 것으로 본다.

export type RobotsFetch =
  | { kind: "ok"; body: string }
  | { kind: "missing"; status: number } // 4xx
  | { kind: "unreachable"; status: number | null; error?: string }; // 5xx, 연결 실패

type Rule = { allow: boolean; pattern: string };
type Group = { agents: string[]; rules: Rule[] };

export type ParsedRobots = { groups: Group[]; sitemaps: string[] };

export function parseRobots(body: string): ParsedRobots {
  const groups: Group[] = [];
  const sitemaps: string[] = [];
  let current: Group | null = null;
  let lastWasAgent = false;

  for (const raw of body.split(/\r\n|\r|\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    const value = m[2]!.trim();

    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (key === "sitemap") {
      if (value) sitemaps.push(value);
      continue;
    }
    if ((key === "allow" || key === "disallow") && current) {
      // 빈 disallow 는 아무것도 막지 않는다.
      if (key === "disallow" && value === "") continue;
      current.rules.push({ allow: key === "allow", pattern: value });
    }
  }
  return { groups, sitemaps };
}

/** 크롤러 이름에 맞는 규칙들. 이름이 맞는 그룹이 없으면 * 그룹 */
function rulesFor(robots: ParsedRobots, agent: string): Rule[] {
  const name = agent.toLowerCase();
  const exact = robots.groups.filter((g) => g.agents.includes(name));
  const chosen = exact.length ? exact : robots.groups.filter((g) => g.agents.includes("*"));
  return chosen.flatMap((g) => g.rules);
}

function patternMatches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const re = body
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${re}${anchored ? "$" : ""}`).test(path);
}

/** 경로(쿼리 포함)를 이 크롤러가 읽어도 되는지 */
export function isAllowed(fetched: RobotsFetch, agent: string, pathAndQuery: string): boolean {
  if (fetched.kind === "missing") return true;
  if (fetched.kind === "unreachable") return false;
  if (pathAndQuery === "/robots.txt") return true;
  let best: Rule | null = null;
  for (const rule of rulesFor(parseRobots(fetched.body), agent)) {
    if (!patternMatches(rule.pattern, pathAndQuery)) continue;
    if (!best || rule.pattern.length > best.pattern.length || (rule.pattern.length === best.pattern.length && rule.allow)) {
      best = rule;
    }
  }
  return best ? best.allow : true;
}

/**
 * 답변 플랫폼의 크롤러. role 에 따라 판정 무게가 다르다.
 * - search: 답변에 인용할 검색 색인을 만든다. 막히면 인용될 수 없다.
 * - user: 사용자가 물었을 때 그 자리에서 페이지를 읽는다.
 * - training: 모델 학습용. 막는 것도 정당한 선택이라 판정하지 않고 보여만 준다.
 * 이름은 각 회사 공식 크롤러 문서 기준(2026-11-24 확인, Claude 는 2026-12-01 추가).
 */
export const AI_CRAWLERS = [
  { agent: "OAI-SearchBot", platform: "chatgpt", role: "search" },
  { agent: "ChatGPT-User", platform: "chatgpt", role: "user" },
  { agent: "GPTBot", platform: "chatgpt", role: "training" },
  { agent: "Googlebot", platform: "gemini", role: "search" },
  { agent: "Google-Extended", platform: "gemini", role: "training" },
  { agent: "PerplexityBot", platform: "perplexity", role: "search" },
  { agent: "Perplexity-User", platform: "perplexity", role: "user" },
  { agent: "Claude-SearchBot", platform: "claude", role: "search" },
  { agent: "Claude-User", platform: "claude", role: "user" },
  { agent: "ClaudeBot", platform: "claude", role: "training" },
] as const;

export type CrawlerRole = (typeof AI_CRAWLERS)[number]["role"];

/** 이 도구 자신. 사이트가 막으면 그 페이지는 읽지 않는다 */
export const SELF_AGENT = "xeolens";
