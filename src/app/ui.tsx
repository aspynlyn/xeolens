"use client";
// 결과 메시지를 보여주는 폼. 서버 동작이 실패하면 그 이유를 그대로 띄운다.
import { useActionState } from "react";
import type { ActionResult } from "./actions";

export function ActionForm({
  action,
  children,
  className,
}: {
  action: (prev: ActionResult, form: FormData) => Promise<ActionResult>;
  children: React.ReactNode;
  className?: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <form action={formAction} className={className}>
      <fieldset disabled={pending}>{children}</fieldset>
      {state && <p className={state.ok ? "note ok" : "note err"} role="status">{state.message}</p>}
    </form>
  );
}
