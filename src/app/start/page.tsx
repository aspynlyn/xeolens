import { getDb } from "@/db/client";
import { brands } from "@/db/schema";
import { loadRunConfig, loadSettingRows } from "@/settings";
import { StartWizard } from "./wizard";

export const dynamic = "force-dynamic";

export default async function StartPage() {
  const { db } = getDb();
  const [all, rows, config] = await Promise.all([db.select().from(brands), loadSettingRows(), loadRunConfig()]);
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
          companyName: own?.name ?? "",
          website: rows.get("profile.website")?.value ?? own?.domains[0] ?? "",
          industry: rows.get("profile.industry")?.value ?? "",
          competitors: competitors.join(", "),
          hasKey: config.platforms.length > 0,
        }}
      />
    </>
  );
}
