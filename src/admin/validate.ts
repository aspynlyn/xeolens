// 쓰기 API 입력 검사. 틀리면 어느 필드가 왜 틀렸는지 400 으로 알려 준다.
import { BadRequest } from "../metrics/filter";

export type Obj = Record<string, unknown>;

export function asObject(v: unknown, field = "본문"): Obj {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new BadRequest(`${field} 은 JSON 객체여야 합니다.`);
  return v as Obj;
}

export function optString(o: Obj, field: string, max = 500): string | undefined {
  const v = o[field];
  if (v === undefined) return undefined;
  if (typeof v !== "string") throw new BadRequest(`${field} 은 문자열이어야 합니다.`);
  const s = v.trim();
  if (s.length > max) throw new BadRequest(`${field} 은 ${max}자 이하입니다.`);
  return s;
}

export function reqString(o: Obj, field: string, max = 500): string {
  const s = optString(o, field, max);
  if (!s) throw new BadRequest(`${field} 가 필요합니다.`);
  return s;
}

export function optStringArray(o: Obj, field: string, maxItems = 50): string[] | undefined {
  const v = o[field];
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) throw new BadRequest(`${field} 는 문자열 배열이어야 합니다.`);
  const out = [...new Set((v as string[]).map((x) => x.trim()).filter(Boolean))];
  if (out.length > maxItems) throw new BadRequest(`${field} 는 ${maxItems}개 이하입니다.`);
  return out;
}

export function optBool(o: Obj, field: string): boolean | undefined {
  const v = o[field];
  if (v === undefined) return undefined;
  if (typeof v !== "boolean") throw new BadRequest(`${field} 는 true/false 여야 합니다.`);
  return v;
}

export function optInt(o: Obj, field: string, min: number, max: number): number | undefined {
  const v = o[field];
  if (v === undefined) return undefined;
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
    throw new BadRequest(`${field} 는 ${min}~${max} 정수여야 합니다.`);
  }
  return v;
}

export function optOneOf<T extends string>(o: Obj, field: string, values: readonly T[]): T | undefined {
  const v = o[field];
  if (v === undefined) return undefined;
  if (typeof v !== "string" || !(values as readonly string[]).includes(v)) {
    throw new BadRequest(`${field} 는 ${values.join(", ")} 중 하나입니다.`);
  }
  return v as T;
}

export function idParam(raw: string | undefined): number {
  const id = Number(raw);
  // id 칸은 int4 라 더 큰 값은 쿼리가 실패한다.
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) throw new BadRequest("id 가 올바르지 않습니다.");
  return id;
}
