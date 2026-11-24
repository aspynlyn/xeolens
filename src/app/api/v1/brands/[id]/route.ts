import { listBrands, updateBrand } from "@/admin/brands";
import { asObject, idParam, optBool, optString, optStringArray } from "@/admin/validate";
import { BadRequest } from "@/metrics/filter";
import { api, jsonBody } from "@/metrics/http";

export const dynamic = "force-dynamic";

export const GET = api(async (_req, ctx) => {
  const id = idParam((await ctx.params).id);
  return (await listBrands()).find((b) => b.id === id) ?? null;
});

// { name?, isOwn?, aliases?, domains?, active? }. 지우지 않고 active=false 로 끈다.
export const PATCH = api(
  async (req, ctx) => {
    const id = idParam((await ctx.params).id);
    const o = asObject(await jsonBody(req));
    const name = optString(o, "name", 100);
    if (name === "") throw new BadRequest("name 은 비울 수 없습니다.");
    return updateBrand(id, {
      name,
      isOwn: optBool(o, "isOwn"),
      aliases: optStringArray(o, "aliases", 30),
      domains: optStringArray(o, "domains", 30),
      active: optBool(o, "active"),
    });
  },
  { write: true },
);
