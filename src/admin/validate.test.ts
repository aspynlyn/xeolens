import assert from "node:assert/strict";
import { it } from "node:test";
import { BadRequest } from "../metrics/filter";
import { asObject, idParam, optBool, optInt, optOneOf, optStringArray, reqString } from "./validate";

it("틀린 필드를 짚어 400 을 낸다", () => {
  assert.throws(() => asObject([]), BadRequest);
  assert.throws(() => reqString({ name: "  " }, "name"), /name 가 필요/);
  assert.throws(() => optStringArray({ tags: ["a", 1] }, "tags"), /문자열 배열/);
  assert.throws(() => optBool({ active: "true" }, "active"), /true\/false/);
  assert.throws(() => optInt({ n: 1.5 }, "n", 1, 20), /정수/);
  assert.throws(() => optOneOf({ t: "x" }, "t", ["a", "b"] as const), /a, b/);
  assert.throws(() => idParam("abc"), /id/);
  assert.throws(() => idParam("99999999999"), /id/);
});

it("정상 값은 다듬어 돌려준다", () => {
  assert.equal(reqString({ name: " 에이크미 " }, "name"), "에이크미");
  assert.deepEqual(optStringArray({ tags: [" a", "a", "", "b"] }, "tags"), ["a", "b"]);
  assert.equal(optInt({}, "n", 1, 2), undefined);
  assert.equal(idParam("7"), 7);
});
