# @xeolens/types

[xeolens](../../README.md) `/api/v1` 의 응답 타입. 타입만 들어 있고 실행 코드는 없다.

```ts
import type { Overview } from "@xeolens/types";

const res = await fetch(`${XEOLENS_URL}/api/v1/overview`, {
  headers: { authorization: `Bearer ${process.env.XEOLENS_API_TOKEN}` },
});
const overview = (await res.json()) as Overview;
```

API 버전(`/api/v1`) 안에서는 필드 추가만 한다. 빼거나 뜻을 바꿀 때는 v2 를 연다.
