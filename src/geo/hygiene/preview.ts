// 공유 미리보기에 보일 카드를 고른다. 틀마다 한 장씩.
import type { HygienePreview, PreviewCard } from "../../metrics/types";
import { imageState, is200, isContent } from "./rules";
import { buildTemplateIndex } from "./template";
import type { HygienePage, ImageProbe } from "./types";
import { keyOf } from "./url";

const MAX_CARDS = 40;
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const segments = (t: string) => t.split("/").filter(Boolean).length;

export function buildPreview(
  auditId: number,
  base: string,
  homePath: string,
  pages: readonly HygienePage[],
  images: Record<string, ImageProbe>,
): HygienePreview {
  const sorted = [...pages].sort((a, b) => cmp(a.path, b.path));
  const templateOf = buildTemplateIndex(sorted.map((p) => p.path));
  const groups = Map.groupBy(sorted, (p) => templateOf(p.path));
  const probes = new Map(Object.entries(images));

  const card = (p: HygienePage): PreviewCard => {
    const f = p.facts!;
    const template = templateOf(p.path);
    return {
      path: p.path, url: p.url, template, members: groups.get(template)!.length,
      title: f.title, description: f.description,
      ogTitle: f.ogTitle, ogDescription: f.ogDescription, ogImage: f.ogImage,
      image: f.ogImage ? imageState(probes.get(f.ogImage)) : "missing",
    };
  };

  let picked = [...groups.keys()]
    .sort((a, b) => segments(a) - segments(b) || cmp(a, b))
    .flatMap((t) => groups.get(t)!.find(isContent) ?? []);
  const skippedTemplates = groups.size - picked.length;

  const home = sorted.find((p) => p.path === keyOf(homePath));
  // 첫 페이지는 상한에 잘리지 않게 맨 앞에 넣는다.
  if (home && isContent(home)) picked = [home, ...picked.filter((p) => p !== home)];

  const h = home && is200(home) ? home.facts : null;
  const same = h?.ogTitle && h.ogImage
    ? sorted.filter((p) => p !== home && is200(p) && p.facts?.ogTitle === h.ogTitle && p.facts.ogImage === h.ogImage)
    : [];

  return {
    auditId, base,
    cards: picked.slice(0, MAX_CARDS).map(card),
    truncated: Math.max(0, picked.length - MAX_CARDS),
    skippedTemplates,
    sameAsHome: same.slice(0, MAX_CARDS).map(card),
    sameAsHomeTotal: same.length,
  };
}
