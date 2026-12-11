import { createBrand, listBrands } from "@/admin/brands";
import { resolveSiteId } from "@/admin/sites";
import { asObject, optBool, optStringArray, reqString } from "@/admin/validate";
import { api, Created, jsonBody, searchParams } from "@/metrics/http";

export const dynamic = "force-dynamic";

// ?site= 를 주면 그 사이트 브랜드만, 안 주면 전체.
export const GET = api(async (req) => {
  const site = searchParams(req).get("site");
  return { brands: await listBrands(site ? await resolveSiteId(site) : undefined) };
});

// { site?, name, isOwn?, aliases?, domains? }. site 는 켜진 사이트가 하나면 생략할 수 있다.
export const POST = api(
  async (req) => {
    const o = asObject(await jsonBody(req));
    return new Created(
      await createBrand({
        siteId: await resolveSiteId(o.site),
        name: reqString(o, "name", 100),
        isOwn: optBool(o, "isOwn"),
        aliases: optStringArray(o, "aliases", 30),
        domains: optStringArray(o, "domains", 30),
      }),
    );
  },
  { write: true },
);
