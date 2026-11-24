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
      <h1>처음 설정</h1>
      <p className="muted">
        회사 정보를 넣으면 추적할 질문 후보를 만들어 드립니다. 질문에는 우리 회사 이름을 넣지 않습니다. 이름을 넣고 물으면
        당연히 나오니까요.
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
