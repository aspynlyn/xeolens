#!/bin/sh
# 컨테이너 진입점. 첫 인자로 역할을 고른다.
#   web      화면 + API (기본)
#   worker   정기 수집
#   migrate  마이그레이션만 적용하고 끝(배포 전 Job 등)
# web·worker 는 뜰 때 마이그레이션을 먼저 돌린다. MIGRATE_ON_START=false 면 건너뛴다.
set -eu

role="${1:-web}"
bin=/app/node_modules/.bin

migrate_on_start() {
  if [ "${MIGRATE_ON_START:-true}" = "false" ]; then
    echo "[entrypoint] MIGRATE_ON_START=false: 마이그레이션 건너뜀"
  else
    "$bin/tsx" src/db/migrate.ts
  fi
}

case "$role" in
  web)
    migrate_on_start
    exec "$bin/next" start -p "${PORT:-3000}"
    ;;
  worker)
    migrate_on_start
    exec "$bin/tsx" src/worker/index.ts
    ;;
  migrate)
    exec "$bin/tsx" src/db/migrate.ts
    ;;
  *)
    echo "[entrypoint] 알 수 없는 역할: $role (web, worker, migrate 중 하나)" >&2
    exit 2
    ;;
esac
