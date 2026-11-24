import { createBrand, listBrands } from "@/admin/brands";
import { asObject, optBool, optStringArray, reqString } from "@/admin/validate";
import { api, Created, jsonBody } from "@/metrics/http";

export const dynamic = "force-dynamic";

export const GET = api(async () => ({ brands: await listBrands() }));

// { name, isOwn?, aliases?, domains? }
export const POST = api(
  async (req) => {
    const o = asObject(await jsonBody(req));
    return new Created(
      await createBrand({
        name: reqString(o, "name", 100),
        isOwn: optBool(o, "isOwn"),
        aliases: optStringArray(o, "aliases", 30),
        domains: optStringArray(o, "domains", 30),
      }),
    );
  },
  { write: true },
);
