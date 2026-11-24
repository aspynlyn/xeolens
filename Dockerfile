# 이미지 하나, 역할 둘(web, worker). 역할은 compose 의 command 로 고른다.
FROM node:26-alpine AS base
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
COPY --chmod=755 scripts/entrypoint.sh ./scripts/entrypoint.sh
COPY packages/types/index.ts ./packages/types/index.ts
USER node
EXPOSE 3000
# 역할: web(기본), worker, migrate. 자세한 건 scripts/entrypoint.sh
ENTRYPOINT ["/app/scripts/entrypoint.sh"]
CMD ["web"]
