import assert from "node:assert/strict";
import { it } from "node:test";
import { dbOptions } from "./options";

it("기본은 연결 10개, prepared statement 켬", () => {
  assert.deepEqual(dbOptions({}), { max: 10, prepare: true, pgbouncer: false });
});

it("연결 수를 줄이고 pgbouncer 모드를 켠다", () => {
  assert.deepEqual(dbOptions({ DB_POOL_MAX: "3", DB_PGBOUNCER: "true" }), { max: 3, prepare: false, pgbouncer: true });
});

it("잘못된 값은 시작할 때 오류", () => {
  assert.throws(() => dbOptions({ DB_POOL_MAX: "0" }), /DB_POOL_MAX/);
  assert.throws(() => dbOptions({ DB_PGBOUNCER: "yes" }), /DB_PGBOUNCER/);
});
