import assert from "node:assert/strict";
import { it } from "node:test";
import { BadRequest } from "../metrics/filter";
import { cleanUntil } from "./hygiene";

it("예외 기한: 지난 날은 받지 않고 오늘부터 받는다", () => {
  assert.equal(cleanUntil("", "2026-12-22"), null);
  assert.equal(cleanUntil("2026-12-22", "2026-12-22"), "2026-12-22");
  assert.equal(cleanUntil("2027-01-01", "2026-12-22"), "2027-01-01");
  assert.throws(() => cleanUntil("2026-12-21", "2026-12-22"), BadRequest);
  assert.throws(() => cleanUntil("2026-02-30", "2026-01-01"), /YYYY-MM-DD/);
});
