import assert from "node:assert/strict";
import { it } from "node:test";
import { decrypt, encrypt } from "./crypto";

const SECRET = "a".repeat(32);

it("암호화한 값을 되돌린다", () => {
  const stored = encrypt("test-key-123", SECRET);
  assert.notEqual(stored, "test-key-123");
  assert.equal(decrypt(stored, SECRET), "test-key-123");
});

it("같은 값도 매번 다른 암호문", () => {
  assert.notEqual(encrypt("x", SECRET), encrypt("x", SECRET));
});

it("APP_SECRET 이 다르거나 짧으면 크게 실패한다", () => {
  const stored = encrypt("x", SECRET);
  assert.throws(() => decrypt(stored, "b".repeat(32)), /APP_SECRET/);
  assert.throws(() => encrypt("x", "short"), /APP_SECRET/);
});
