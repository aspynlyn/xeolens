// 주소를 비교용 경로로 바꾼다. 쿼리는 ?page=N 만 남기고, 다른 사이트면 null. 요청할 주소가 아니다(crawl.ts 의 asWritten).
export function toPath(raw: string, pageUrl: string, base: string): string | null {
  let u: URL;
  try { u = new URL(raw, pageUrl); } catch { return null; }
  if (u.origin !== base) return null;
  const path = u.pathname.replace(/%[0-9a-f]{2}/gi, (m) => m.toUpperCase());
  return path + (/^\?page=\d+$/.test(u.search) ? u.search : "");
}

/** 끝 슬래시를 뗀 비교 키. 요청은 원래 경로로 한다 */
export function keyOf(path: string): string {
  const [p = "", q] = path.split("?");
  return (p.replace(/\/+$/, "") || "/") + (q ? `?${q}` : "");
}

export const isPaginated = (path: string) => path.includes("?page=");

/** 화면·알림용. 퍼센트 인코딩된 한글을 읽을 수 있게 푼다 */
export const showPath = (path: string) =>
  path.replace(/(?:%[89A-F][0-9A-F])+/g, (m) => { try { return decodeURIComponent(m); } catch { return m; } });
