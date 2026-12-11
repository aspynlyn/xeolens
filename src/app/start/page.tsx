import { listBrands } from "@/admin/brands";
import { loadRunConfig, loadSettingRows } from "@/settings";
import type { SearchParams } from "../filters";
import { currentSite } from "../site-context";
import { StartWizard } from "./wizard";

export const dynamic = "force-dynamic";

export default async function StartPage({ searchParams }: { searchParams: SearchParams }) {
  const { site } = await currentSite(await searchParams);
  const [all, rows, config] = await Promise.all([listBrands(site.id), loadSettingRows(), loadRunConfig()]);
  const own = all.find((b) => b.isOwn);
  const competitors = all.filter((b) => !b.isOwn && b.active).map((b) => b.name);

  return (
    <>
      <h1>질문 추천</h1>
      <p className="muted">
        회사 정보를 넣으면 추적할 만한 질문을 추천합니다. 마음에 드는 것만 골라 저장하세요. 이름을 넣고 물으면 답에 나오는 게 당연하니, 질문에는 회사 이름을
        넣지 않습니다.
      </p>
      <StartWizard
        defaults={{
          siteId: site.id,
          companyName: own?.name ?? "",
          website: site.url ?? own?.domains[0] ?? "",
          // 사이트 칸 전에 저장한 업종(profile.industry)은 첫 사이트에서만 이어 쓴다.
          industry: rows.get(`profile.industry.${site.id}`)?.value ?? (site.id === 1 ? rows.get("profile.industry")?.value : undefined) ?? "",
          competitors: competitors.join(", "),
          hasKey: config.platforms.length > 0,
        }}
      />
    </>
  );
}
