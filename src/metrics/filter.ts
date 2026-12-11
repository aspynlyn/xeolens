// 공통 조회 조건: site, from, to, platform. DESIGN.md 7절. 지표는 늘 한 사이트 안에서만 센다.
import { PLATFORMS, type Platform } from "../db/schema";

export type Filter = {
  siteId: number;
  /** 포함 */
  from: Date;
  /** 미포함 */
  to: Date;
  platform: Platform | null;
};

const DAY = 86_400_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export class BadRequest extends Error {}

/** YYYY-MM-DD 는 서버 시간대(TZ)의 그날 0시로 읽는다. to 는 그날을 포함한다. */
function parseDay(s: string, name: string): Date {
  if (!DATE_RE.test(s)) throw new BadRequest(`${name} 는 YYYY-MM-DD 형식이어야 합니다.`);
  const d = new Date(`${s}T00:00:00`);
  if (Number.isNaN(d.getTime())) throw new BadRequest(`${name} 날짜가 올바르지 않습니다.`);
  return d;
}

/** 사이트는 밖에서 골라 넘긴다(admin/sites 의 resolveSiteId, 화면은 currentSite). */
export function parseFilter(params: URLSearchParams | Record<string, string | undefined>, siteId: number, now = new Date()): Filter {
  const get = (k: string) => (params instanceof URLSearchParams ? params.get(k) : params[k]) || undefined;

  const toRaw = get("to");
  const fromRaw = get("from");
  const to = toRaw ? new Date(parseDay(toRaw, "to").getTime() + DAY) : now;
  const from = fromRaw ? parseDay(fromRaw, "from") : new Date(to.getTime() - 7 * DAY);
  if (from >= to) throw new BadRequest("from 이 to 보다 앞이어야 합니다.");

  const p = get("platform");
  if (p && !PLATFORMS.includes(p as Platform)) {
    throw new BadRequest(`platform 은 ${PLATFORMS.join(", ")} 중 하나입니다.`);
  }
  return { siteId, from, to, platform: (p as Platform | undefined) ?? null };
}

/** 같은 길이의 직전 기간. */
export function previousPeriod(f: Filter): Filter {
  const len = f.to.getTime() - f.from.getTime();
  return { ...f, from: new Date(f.from.getTime() - len), to: f.from };
}

export function toDay(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** 화면 링크용: 필터를 쿼리 문자열로. to 는 포함 날짜로 되돌린다. */
export function filterQuery(f: Filter): string {
  const q = new URLSearchParams({ site: String(f.siteId), from: toDay(f.from), to: toDay(new Date(f.to.getTime() - 1)) });
  if (f.platform) q.set("platform", f.platform);
  return q.toString();
}
