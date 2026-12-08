"use client";
// 좁은 화면에서 필터를 칩 하나로 접는다. 넓은 화면에서는 칩이 숨고 필터가 그대로 보인다(CSS).
// 적용을 누르거나 기간 바로가기를 고르면 다시 접힌다.
import { useState } from "react";

export function FilterShell({ summary, defaultOpen, children }: { summary: string; defaultOpen?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(!!defaultOpen);
  return (
    <div
      className="filter-shell"
      data-open={open || undefined}
      onSubmit={() => setOpen(false)}
      onClick={(e) => (e.target as HTMLElement).closest("a") && setOpen(false)}
    >
      <button type="button" className="filter-chip" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
          <path d="M2.5 4h11M4.5 8h7M6.5 12h3" />
        </svg>
        {summary}
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M4 6l4 4 4-4" />
        </svg>
      </button>
      {children}
    </div>
  );
}
