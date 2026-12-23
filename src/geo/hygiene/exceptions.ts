// 위생 감사 예외. 규칙과 경로 글롭으로 알고 있는 문제를 숨긴다.
import type { HygieneRule } from "../../metrics/types";
import { HYGIENE_SEVERITY } from "./rules";
import { keyOf, toPath } from "./url";

const ANY_SITE = "https://glob.invalid";

export function normalizeRule(raw: string): HygieneRule | "*" | null {
  const id = raw.trim().toLowerCase().replace(/-/g, "_");
  return id === "*" || Object.hasOwn(HYGIENE_SEVERITY, id) ? (id as HygieneRule | "*") : null;
}

/**
 * 저장할 모양으로 다듬는다. 페이지 주소를 그대로 붙여 넣어도 맞도록 감사 범위와 같은 규칙(toPath, keyOf)을 거친다.
 * null 이면 잘못된 입력이다(faq 처럼 / 가 없으면 사이트 전체를 숨기게 될 수 있어 받지 않는다)
 */
export function normalizeGlob(raw: string): string | null {
  const glob = raw.trim();
  if (glob === "@site") return glob;
  if (glob === "*" || glob === "**") return "**";
  const path = glob.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i, "");
  if (path === "" && glob !== "") return "/";
  if (!path.isWellFormed() || path.includes("\0")) return null;
  const [, body = "", query = ""] = /^([^?#]*)(\?[^#]*)?/.exec(path)!;
  const pages = /^\?(page=[\d*]+|\*+)$/.test(query);
  // 범위에는 ?page=N 말고 다른 쿼리가 없다. 와일드카드가 든 쿼리를 떼면 뜻하지 않은 페이지를 숨기므로 받지 않는다.
  if (!pages && query.includes("*")) return null;
  const slash = body.startsWith("/") ? "" : "/";
  const key = keyOf(toPath(ANY_SITE + slash + body, ANY_SITE, ANY_SITE)!).slice(slash.length);
  return /^(\/|\*\*)/.test(key) ? key + (pages ? query : "") : null;
}

/** ** 는 / 를 넘고 * 는 한 칸 안에서만 맞는다. 나머지는 글자 그대로 */
export function matcher(glob: string): (scope: string) => boolean {
  const body = glob
    .split("**")
    .map((part) => part.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*"))
    .join(".*");
  const re = new RegExp(`^${body}$`);
  return (scope) => re.test(scope);
}

/** 사이트 전체(@site) 범위로만 나오는 규칙. 나머지 규칙은 페이지 경로로만 나온다 */
export const SITE_RULES: ReadonlySet<HygieneRule> = new Set(["sitemap_size_drop", "robots_txt_no_sitemap"]);

/** 이 규칙의 문제가 이 경로(normalizeGlob 를 거친 것)에 걸릴 수 있는지. 걸릴 수 없는 예외는 저장해도 숨기는 것이 없다 */
export function canMatch(rule: HygieneRule | "*", glob: string): boolean {
  if (rule === "*") return true;
  return SITE_RULES.has(rule) ? matcher(glob)("@site") : glob !== "@site";
}
