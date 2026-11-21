# ── Build stage ──────────────────────────────────────
FROM node:22-alpine AS builder
WORKDIR /app

# 의존성 먼저 (레이어 캐시)
COPY package*.json ./
RUN npm ci

# 소스 복사 후 빌드
#   vite build → dist/public   (클라이언트 번들 + public/ 정적 자산)
#   tsc        → dist/server, dist/shared
COPY . .
RUN npm run build

# ── Production stage ─────────────────────────────────
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
# 컨테이너는 v1과 같은 3000번에서 듣는다. 운영의 리버스 프록시(Caddy)가 v1 시절
# 설정 그대로 이 포트를 가리키므로, 이미지만 바꿔 끼워도 붙는다.
# (개발 기본값 2567은 scripts/dev.mjs·server/index.ts 쪽이고 여기와 무관하다.
#  PORT를 따로 주면 그 값이 이긴다.)
ENV PORT=3000

# 클라이언트 라이브러리는 번들에 인라인되므로 런타임에 필요 없다
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist

# root로 돌릴 이유가 없다. node 이미지에 들어 있는 비특권 사용자를 쓴다
# (3000번은 특권 포트가 아니고, 앱은 파일을 쓰지 않는다).
USER node

# 프로세스는 떠 있는데 응답하지 않는 상태를 Docker가 알 수 있게 한다
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/healthz" >/dev/null || exit 1

EXPOSE 3000
CMD ["node", "dist/server/index.js"]
