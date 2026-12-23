// 위생 감사용 태그 읽기. 정규식으로 태그를 자르면 따옴표 안의 >, <svg-icon>, 스크립트 속 "<!--" 에서 페이지 내용을 잃어 앞에서부터 차례로 읽는다.
import { decode } from "../../suggest/site";

export type Tag = {
  name: string;
  /** 이름은 소문자, 값은 엔티티를 푼 것. 같은 이름이 겹치면 앞의 것 */
  attrs: Map<string, string>;
  /** title 과 script 만 채운다 */
  text: string;
  /** noscript·svg 안. 제목·메타로는 세지 않지만 링크는 페이지가 보낸 HTML 에 있는 것이라 센다 */
  veiled?: true;
};

/** 속의 태그를 아예 읽지 않는 요소 */
const OPAQUE = new Set(["script", "style", "template", "title"]);
/** 속의 태그를 veiled 로 표시하는 요소 */
const VEILS = new Set(["noscript", "svg"]);

export function tagsOf(html: string): Tag[] {
  const tags: Tag[] = [];
  const open = /<(?:!--|([a-z][^\s/>]*))/gi;
  const attr = /[\s/]*([^\s/>][^\s/>=]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"'][^\s>]*)|))?/y;
  const absent = new Set<string>();
  /** 이 위치 앞까지는 noscript·svg 안이다 */
  let veilEnd = -1;
  /** 한번 못 찾은 것은 뒤에도 없으니 다시 훑지 않는다 */
  const find = (what: string, from: number) => {
    if (absent.has(what)) return null;
    const re = new RegExp(what, "gi");
    re.lastIndex = from;
    const m = re.exec(html);
    if (!m) absent.add(what);
    return m;
  };

  for (let m = open.exec(html); m; m = open.exec(html)) {
    if (!m[1]) {
      // <!--> 도 닫힌 주석이라 여는 표시의 -- 부터 찾는다. <!--!> 는 닫힌 것이 아니다.
      const end = find("--!?>", m.index + (html[m.index + 4] === "!" ? 4 : 2));
      if (end) open.lastIndex = end.index + end[0].length;
      continue;
    }
    const name = m[1].toLowerCase();
    const attrs = new Map<string, string>();
    let at = open.lastIndex;
    attr.lastIndex = at;
    for (let a = attr.exec(html); a; a = attr.exec(html)) {
      at = attr.lastIndex;
      const key = a[1]!.toLowerCase();
      if (!attrs.has(key)) attrs.set(key, decode(a[2] ?? a[3] ?? a[4] ?? ""));
    }
    const end = html.indexOf(">", at);
    if (end < 0) break;
    open.lastIndex = end + 1;
    let text = "";
    const veiled = m.index < veilEnd;
    if (VEILS.has(name) && !veiled && !(name === "svg" && html[end - 1] === "/")) {
      veilEnd = find(`</${name}(?=[\\s/>])`, end + 1)?.index ?? -1;
    }
    if (OPAQUE.has(name)) {
      const close = find(`</${name}(?=[\\s/>])`, end + 1);
      if (close) {
        if (name === "title" || name === "script") text = html.slice(end + 1, close.index);
        open.lastIndex = close.index;
      }
    }
    tags.push({ name, attrs, text, ...(veiled && { veiled: true as const }) });
  }
  return tags;
}
