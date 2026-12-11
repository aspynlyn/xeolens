import Link from "next/link";
import { listPromptsRaw } from "@/admin/prompts";
import { addPrompt, updatePrompt } from "../actions";
import type { SearchParams } from "../filters";
import { currentSite } from "../site-context";
import { ActionForm } from "../ui";

export const dynamic = "force-dynamic";

const SOURCE_LABEL: Record<string, string> = { manual: "직접", template: "기본 질문", generated: "AI 추천" };

export default async function PromptsPage({ searchParams }: { searchParams: SearchParams }) {
  const { site } = await currentSite(await searchParams);
  // 켜진 질문 먼저, 그 안에서는 만든 순서
  const rows = (await listPromptsRaw(site.id)).sort((a, b) => Number(b.active) - Number(a.active) || a.id - b.id);
  const active = rows.filter((r) => r.active).length;

  return (
    <>
      <h1>질문 관리</h1>
      <p className="muted">{site.name} 사이트의 켜진 질문 {active}개를 실행마다 묻습니다. 지난 지표가 바뀌지 않도록 질문은 지우지 않고 끕니다.</p>
      <p>
        <Link href={`/start?site=${site.id}`}>회사 정보로 질문 추천받기</Link>
      </p>

      <section className="block">
        <h2>질문 추가</h2>
        <ActionForm action={addPrompt} className="inline wide">
          <input type="hidden" name="site" value={site.id} />
          <input name="text" placeholder="사람들이 AI 에게 물을 법한 질문" aria-label="질문" />
          <input name="tags" placeholder="태그1, 태그2" aria-label="태그" />
          <button type="submit">추가</button>
        </ActionForm>
      </section>

      <section className="block">
        <h2>질문 {rows.length}개</h2>
        <table>
          <thead>
            <tr>
              <th>질문</th>
              <th>태그</th>
              <th>출처</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id} className={p.active ? "" : "off"}>
                <td>{p.text}</td>
                <td>
                  <form action={updatePrompt} className="inline">
                    <input type="hidden" name="id" value={p.id} />
                    <input name="tags" defaultValue={p.tags.join(", ")} aria-label="태그" />
                    <button className="link">저장</button>
                  </form>
                </td>
                <td className="small muted">{SOURCE_LABEL[p.source] ?? p.source}</td>
                <td>
                  <form action={updatePrompt}>
                    <input type="hidden" name="id" value={p.id} />
                    <input type="hidden" name="active" value={String(!p.active)} />
                    <button className="link">{p.active ? "끄기" : "켜기"}</button>
                  </form>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={4} className="muted">
                  아직 질문이 없습니다
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
    </>
  );
}
