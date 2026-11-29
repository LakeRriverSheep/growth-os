# 微信云托管（CloudBase Run）部署用 Dockerfile
# 基于 Next.js standalone 输出，数据存 /data/i.db（挂持久卷）
# 注意：node:sqlite 需要 Node 22+（Node 20 需 --experimental-sqlite，别用）

# ── 构建阶段 ──────────────────────────────
FROM node:22-alpine AS builder
WORKDIR /app

# 先装依赖（利用 Docker 层缓存）
COPY package.json package-lock.json* ./
RUN npm ci

# 拷源码构建
COPY . .
RUN npm run build

# ── 运行阶段 ──────────────────────────────
FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

# standalone 产物：.next/standalone 已含最小 node_modules
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public

# 数据目录（云托管会把 /data 挂成持久卷，未挂时容器内临时）
RUN mkdir -p /data
ENV DB_PATH=/data/i.db
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

EXPOSE 3000

CMD ["node", "server.js"]
