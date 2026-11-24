"use client";
import { useActionState } from "react";
import { savePickedPrompts, suggestPrompts } from "./actions";

const KIND_LABEL: Record<string, string> = {
  recommend: "추천",
  compare: "비교",
  howto: "방법",
  price: "가격",
  other: "기타",
};

export type WizardDefaults = {
  companyName: string;
  website: string;
  industry: string;
  competitors: string;
  hasKey: boolean;
};

export function StartWizard({ defaults }: { defaults: WizardDefaults }) {
  const [state, suggest, suggesting] = useActionState(suggestPrompts, null);
  const [saved, save, saving] = useActionState(savePickedPrompts, null);

  return (
    <>
      <form action={suggest} className="block">
        <fieldset disabled={suggesting} className="stack-form">
          <label>
            회사 이름
            <input name="companyName" defaultValue={defaults.companyName} required />
          </label>
          <label>
            웹사이트
            <input name="website" defaultValue={defaults.website} placeholder="example.com" />
          </label>
          <label>
            업종 (사람들이 부르는 말로)
            <input name="industry" defaultValue={defaults.industry} placeholder="예: 중고차 매매, 치과, 영어 학원" required />
          </label>
          <label>
            경쟁사 이름 (쉼표로 구분, 도메인은 설정에서)
            <input name="competitors" defaultValue={defaults.competitors} />
          </label>
          <div className="radio">
            <label>
              <input type="radio" name="method" value="llm" defaultChecked={defaults.hasKey} disabled={!defaults.hasKey} /> LLM 으로 제안 (실패하면 틀)
            </label>
            <label>
              <input type="radio" name="method" value="template" defaultChecked={!defaults.hasKey} /> 틀만 (API 호출 없음)
            </label>
          </div>
          <button type="submit">{suggesting ? "만드는 중..." : "질문 후보 만들기"}</button>
        </fieldset>
        <p className="muted small">
          회사·경쟁사는 브랜드로 저장됩니다. 질문 후보는 아래에서 고르기 전에는 저장되지 않습니다.
        </p>
      </form>

      {state?.error && <p className="note err">{state.error}</p>}
      {state?.notes.map((n) => (
        <p key={n} className="note err">
          {n}
        </p>
      ))}

      {state && !state.error && (
        <section className="block">
          <h2>근거</h2>
          {state.site ? (
            <ul className="small">
              <li>읽은 주소: {state.site.url}</li>
              <li>제목: {state.site.title ?? "–"}</li>
              <li>설명: {state.site.description ?? "–"}</li>
              <li>대제목: {state.site.headings.join(" / ") || "–"}</li>
            </ul>
          ) : (
            <p className="muted small">웹사이트 정보 없이 만들었습니다.</p>
          )}
          <p className="muted small">LLM: {state.usedPlatform ?? "쓰지 않음"}</p>

          <h2>후보 {state.candidates.length}개</h2>
          <form action={save}>
            <fieldset disabled={saving}>
              <table>
                <thead>
                  <tr>
                    <th />
                    <th>질문</th>
                    <th>태그</th>
                    <th>종류</th>
                    <th>출처</th>
                  </tr>
                </thead>
                <tbody>
                  {state.candidates.map((c, i) => (
                    <tr key={`${c.text}-${i}`}>
                      <td>
                        <input type="checkbox" name="pick" value={i} defaultChecked aria-label="고르기" />
                        <input type="hidden" name={`source-${i}`} value={c.source} />
                      </td>
                      <td>
                        <input name={`text-${i}`} defaultValue={c.text} className="full" aria-label="질문" />
                      </td>
                      <td>
                        <input name={`tags-${i}`} defaultValue={c.tags.join(", ")} aria-label="태그" />
                      </td>
                      <td className="small">{KIND_LABEL[c.kind] ?? c.kind}</td>
                      <td className="small muted">{c.source === "generated" ? "LLM" : "틀"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p>
                <button type="submit">{saving ? "저장 중..." : "고른 질문 저장"}</button>
              </p>
            </fieldset>
            {saved && <p className={saved.ok ? "note ok" : "note err"}>{saved.message}</p>}
          </form>

          {state.dropped.length > 0 && (
            <details>
              <summary className="muted small">규칙으로 뺀 후보 {state.dropped.length}개</summary>
              <ul className="small">
                {state.dropped.map((d, i) => (
                  <li key={`${d.text}-${i}`}>
                    {d.text} <span className="muted">({d.reason})</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}
    </>
  );
}
