// 경로를 틀로 묶는다. /guide/a, /guide/b 처럼 형제가 많으면 /guide/* 하나로 본다.
const FOLD_THRESHOLD = 8;

type Node = { children: Map<string, Node> };
const node = (): Node => ({ children: new Map() });
const segmentsOf = (path: string) => path.split("?")[0]!.split("/").filter(Boolean);

export function buildTemplateIndex(paths: readonly string[]): (path: string) => string {
  const root = node();
  // 겹치는 가지는 먼저 온 쪽이 남으므로, 입력 순서에 결과가 흔들리지 않게 정렬한다.
  for (const p of [...paths].sort()) {
    let n = root;
    for (const s of segmentsOf(p)) {
      let next = n.children.get(s);
      if (!next) n.children.set(s, (next = node()));
      n = next;
    }
  }

  // 첫 조각(/guide, /faq)은 접지 않는다. 그 아래부터 본다.
  const queue = [...root.children.values()];
  for (const n of queue) {
    const entries = [...n.children].filter(([name]) => name !== "*");
    const leaf = entries.filter(([, c]) => c.children.size === 0);
    const inner = entries.filter(([, c]) => c.children.size > 0);
    for (const group of [leaf, inner]) {
      if (group.length < FOLD_THRESHOLD) continue;
      const star = n.children.get("*") ?? node();
      n.children.set("*", star);
      for (const [name, child] of group) {
        n.children.delete(name);
        for (const [key, grand] of child.children) {
          const same = star.children.get(key);
          if (!same) star.children.set(key, grand);
          else for (const [k, v] of grand.children) if (!same.children.has(k)) same.children.set(k, v);
        }
      }
    }
    queue.push(...n.children.values());
  }

  return (path) => {
    let n: Node | undefined = root;
    const out: string[] = [];
    for (const s of segmentsOf(path)) {
      const exact: Node | undefined = n?.children.get(s);
      const star: Node | undefined = exact ? undefined : n?.children.get("*");
      out.push(star ? "*" : s);
      n = exact ?? star;
    }
    return "/" + out.join("/");
  };
}
