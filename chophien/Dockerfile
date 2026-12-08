# syntax=docker/dockerfile:1

#!=============================================
# Website Chợ Phiên (AOFP-394/395), cùng khuôn storefront/Dockerfile.
# BUILD CONTEXT = THƯ MỤC GỐC REPO (npm workspaces):
#
#   docker build -f chophien/Dockerfile -t optipackai-chophien:local \
#     --build-arg NEXT_PUBLIC_API_URL=http://localhost:3000 .
#
# NEXT_PUBLIC_* cũng được nhúng lúc build (giống VITE_*), đổi URL backend
# phải build lại image.
#!=============================================

ARG NODE_VERSION=22-alpine

FROM node:${NODE_VERSION} AS builder
WORKDIR /repo
ENV HUSKY=0
COPY package.json package-lock.json ./
COPY chophien/package.json ./chophien/package.json
COPY packages/storefront-core/package.json ./packages/storefront-core/package.json
RUN npm ci --workspace chophien --include-workspace-root --ignore-scripts
COPY packages/storefront-core ./packages/storefront-core
COPY chophien ./chophien
ARG NEXT_PUBLIC_API_URL=http://localhost:3000
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}
# Header x-store-code (AOFP-392): thiếu thì backend coi là AURELLE.
ENV NEXT_PUBLIC_STORE_CODE=chophien
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build --workspace chophien

FROM node:${NODE_VERSION} AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3002
ENV HOSTNAME=0.0.0.0

RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 nextjs

# output: 'standalone' + outputFileTracingRoot = gốc repo -> cây kết quả là
# .next/standalone/{node_modules,chophien/server.js}
COPY --from=builder --chown=nextjs:nodejs /repo/chophien/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /repo/chophien/.next/static ./chophien/.next/static

USER nextjs
EXPOSE 3002

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:' + (process.env.PORT || 3002) + '/healthz', r => process.exit(r.statusCode < 500 ? 0 : 1)).on('error', () => process.exit(1))"

CMD ["node", "chophien/server.js"]
