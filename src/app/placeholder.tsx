import { SCREENS, type ScreenHref } from "./nav";

export function Placeholder({ href }: { href: ScreenHref }) {
  const screen = SCREENS.find((s) => s.href === href);
  if (!screen) throw new Error(`알 수 없는 화면: ${href}`);
  return (
    <section>
      <h1>{screen.label}</h1>
      <p className="muted">{screen.note}</p>
      <p className="empty">아직 비어 있습니다.</p>
    </section>
  );
}
