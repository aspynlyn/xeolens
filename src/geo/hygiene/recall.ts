// 이번에 내용을 못 봤지만 아직 있는 페이지를 마지막으로 읽었을 때의 내용으로 떠올린다. 그 페이지가 가리고 있는 문제를 해소로 세지 않으려고 쓴다.
import { isAllowed, type RobotsFetch } from "../robots";
import { linksRead, unread } from "./rules";
import type { HygienePage } from "./types";
import { keyOf } from "./url";

/** robots.txt 가 모두에게(*) 허용한 경로인지. 경로마다 여러 번 묻고, 한 번 물을 때마다 robots.txt 를 다시 해석하므로 기억해 둔다 */
export function allowedBy(robots: RobotsFetch): (path: string) => boolean {
  const memo = new Map<string, boolean>();
  return (path) => {
    const p = path.split("?")[0]!;
    let ok = memo.get(p);
    if (ok === undefined) memo.set(p, (ok = isAllowed(robots, "*", p)));
    return ok;
  };
}

/** 있는 줄은 알지만 이번에 따라가지 않은 링크: 2차 페이지의 링크와, 이번에 링크를 못 본 페이지가 마지막으로 읽혔을 때의 링크 */
export function linksElsewhere(pages: readonly HygienePage[], recalled: Iterable<HygienePage>): string[] {
  const now = new Set(pages.filter(linksRead).map((p) => p.path));
  const known = [...pages.filter((p) => now.has(p.path) && p.pass === 2), ...[...recalled].filter((p) => !now.has(p.path))];
  return known.flatMap((p) => [...(p.pass === 1 ? (p.facts?.links ?? []) : []), ...(p.facts?.unfollowed ?? [])].filter((to) => keyOf(to) !== p.path));
}

/**
 * 다음으로 지난 기록에서 찾아볼 경로. 찾은 페이지의 링크가 또 다른 페이지를 가리키므로 빈 배열이 나올 때까지 되풀이한다.
 * recalled 에는 찾아본 경로를 모두 넣는다. 기록이 없으면 null 이다.
 */
export function toRecall(pages: readonly HygienePage[], allowed: (path: string) => boolean, recalled: ReadonlyMap<string, HygienePage | null>): string[] {
  const here = new Set(pages.map((p) => p.path));
  const links = [
    ...pages.flatMap((p) => (p.pass === 1 && p.facts?.links) || []),
    ...linksElsewhere(pages, [...recalled.values()].filter((p) => p !== null)),
  ];
  // robots.txt 가 계속 막아 둔 페이지는 지난 문제를 붙잡지 않는다.
  const lost = pages.filter((p) => unread(p) && !p.skippedByRobots).map((p) => p.path);
  const unasked = links.filter((to) => !here.has(keyOf(to)) && allowed(to)).map(keyOf);
  return [...new Set([...lost, ...unasked])].filter((path) => !recalled.has(path));
}
