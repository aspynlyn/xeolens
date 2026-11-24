# 이미지 하나, 역할 둘(web, worker). 역할은 compose 의 command 로 고른다.
FROM node:24-alpine AS base
RUN corepack enable
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
RUN pnpm build

FROM base AS prod-deps
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --prod

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY package.json next.config.ts tsconfig.json ./
COPY drizzle ./drizzle
COPY src ./src
COPY packages/types/index.ts ./packages/types/index.ts
USER node
EXPOSE 3000
# 시작할 때마다 마이그레이션을 먼저 적용한다(advisory lock 으로 web·worker 동시 실행 안전).
CMD ["sh", "-c", "node_modules/.bin/tsx src/db/migrate.ts && exec node_modules/.bin/next start -p ${PORT:-3000}"]
