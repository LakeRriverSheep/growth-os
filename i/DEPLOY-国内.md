# 国内部署指南：微信云托管（CloudBase Run）

目标：把「I」从 Vercel + Turso 迁到国内，打开和加载都快很多，手机/电脑/平板共用一个库。

## 已就绪的代码改动

| 文件 | 作用 |
|---|---|
| `src/lib/db.ts` | 新增 `DB_PATH` 环境变量：指向持久卷上的 SQLite 文件 |
| `next.config.ts` | 开启 `output: "standalone"`（云托管部署必需） |
| `Dockerfile` | 多阶段构建，node:22，数据写 `/data/i.db` |
| `.dockerignore` | 排除 node_modules/.next/data 等 |
| `scripts/export-from-turso.mjs` | 从 Turso 导出数据到本地 SQLite |

## 你要在控制台做的（约 30 分钟）

### 第 1 步：开通微信云托管（5 分钟）

1. 打开 https://cloud.weixin.qq.com/cloudrun（或微信开发者工具里的「云开发」）
2. 注册/登录，开通「云托管」，选个地域（**广州**，离你最近）
3. 按提示实名（微信扫码即可，个人主体即可）

### 第 2 步：创建服务 + 部署（10 分钟）

1. 云托管 → 新建服务，名字随意（如 `i-app`）
2. 部署方式选 **「从代码仓库 / 本地代码」**，把本仓库 `i/` 目录推上去
   - 或者用 **Dockerfile** 方式：直接把 `i/` 目录上传，云托管识别到 Dockerfile 自动构建
3. 构建成功后，云托管给你一个默认访问域名（`xxx.wxcloudrun.com` 之类）
4. 打开这个域名 → 首页能加载 = 成功

> ⚠️ 第一次访问可能因为没挂持久卷，数据存容器内（重启就丢）。先做第 3 步再正式用。

### 第 3 步：挂持久卷（关键，5 分钟）

1. 云托管服务 → 「存储」→ 挂载 CFS（云文件存储）或「数据卷」
2. 挂载路径填 **`/data`**（和 Dockerfile 里的 `DB_PATH=/data/i.db` 对应）
3. 重新部署，之后数据就落盘了，容器重启/更新都不丢

### 第 4 步：迁数据（可选但建议，10 分钟）

如果你有数据在旧站（Turso），需要迁过来：

1. 在 Vercel 控制台 → 项目 Settings → Environment Variables，找到 `TURSO_DATABASE_URL` 和 `TURSO_AUTH_TOKEN`
2. 本地运行导出脚本：
   ```bash
   cd i
   TURSO_DATABASE_URL=libsql://xxx TURSO_AUTH_TOKEN=xxx node scripts/export-from-turso.mjs
   ```
   会生成 `data/i-exported.db`
3. 把这个文件上传到云托管持久卷的 `/data/` 目录，重命名为 `i.db`（或改 `DB_PATH` 环境变量指向它）
4. 重新部署，数据就在了

> 如果你旧站本来就没多少数据（本地测试过基本是空的），这步可以跳过，直接用新库重新开始。

### 第 5 步：绑正式域名（可选，需备案）

- 云托管默认域名能用，但通常较丑、且可能限流
- 想用自己域名（如 `i.你的域名.com`）：需要先 **ICP 备案**（约 2-4 周，免费）
- 备案通过后，在云托管「域名管理」绑定，再配 HTTPS 证书

## 环境变量（云托管控制台里配）

| 变量 | 值 | 说明 |
|---|---|---|
| `DB_PATH` | `/data/i.db` | 已在 Dockerfile 里写死，通常不用再配 |
| `AI_PROVIDER` / `AI_API_KEY` / `AI_MODEL` | 按需 | AI 功能用，不配则模板降级 |

## 常见问题

- **加载还是慢？** 云托管按量付费，冷启动第一次可能慢几秒，之后快。可选「常驻实例」避免冷启动（加钱）。
- **手机上能访问吗？** 能，国内直连，比 Vercel 快一个量级。
- **免费吗？** 云托管有免费额度，个人低流量基本不花钱；CFS 存储几块钱/月。

## 备注

- 当前代码保留了 Turso 双模兼容，随时可以退回 Vercel 部署，不影响。
- `node:sqlite` 需要 Node 22+，Dockerfile 已用 node:22-alpine，别改成 node:20。
