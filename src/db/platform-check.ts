// DB 의 플랫폼 목록과 @xeolens/types 의 Platform 이 어긋나면 타입 검사에서 깨지게 한다.
import type { Platform as ApiPlatform } from "../../packages/types/index";
import type { Platform as DbPlatform } from "./schema";

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
export const platformsMatch: Same<ApiPlatform, DbPlatform> = true;
