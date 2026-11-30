# 国内部署指南：微信云托管 + MySQL

目标：把「I」迁到国内，打开快、数据永久保存。

## 线上地址

```
https://i-356801-13-1545105668.sh.run.tcloudbase.com
```

- 这是微信云托管的**默认域名**（服务 `i`），国内直连、无需 VPN，实测首屏 ~0.46s。
- ⚠️ **默认域名只有测试用途、且有时效**：浏览器操作有效期到 **2026-11-30 22:55**，到期去控制台「公网访问」点**续期**；`API 请求` 等其他方式不受该时间限制。
- 长期用必须绑**自己备案过的域名**（默认域名不保证长期稳定，也没有自定义域名好看）。

## 架构

- **应用**：微信云托管（Dockerfile 部署，GitHub 仓库 `LakeRiverSheep/growth-os`，代码目录 `i`）
- **数据库**：微信云托管自带 MySQL（Serverless，数据永久保存，不随容器重启丢失）

> 为什么不用 SQLite：微信云托管「容器不支持持久化存储」，SQLite 文件存在容器里会随扩缩容/重启丢失。MySQL 是云托管唯一持久化的关系数据库。

## 已就绪的代码

| 文件 | 作用 |
|---|---|
| `src/lib/db.ts` | 三模数据层：MySQL（生产）/ Turso（旧）/ 本地 SQLite（开发），业务代码无感切换 |
| `Dockerfile` | 多阶段构建，node:22，`output: standalone` |
| `scripts/import-to-mysql.mjs` | 本地 SQLite → MySQL 数据迁移 |
| `scripts/export-from-turso.mjs` | Turso → 本地 SQLite 导出 |

## 部署步骤（约 20 分钟）

### 1. 开通 MySQL（5 分钟）

1. 云托管控制台 → 左侧「MySQL」→ 首次进入弹窗，**输入数据库密码**，确定开通
2. 等几分钟开通完成

### 2. 建账号 + 开直连（5 分钟）

1. MySQL 页面 →「账号管理」→ 新建账号（或直接用 root）
   - 账号名：如 `i`（或 `root`）
   - 主机：填 `%`（允许所有 IP）
   - 权限：全部
   - 密码：记牢
2. MySQL 页面 →「直连服务」→ 开启，拿到**内网地址**（形如 `xxx.mysql.tencentcdb.com`）

### 3. 配环境变量 + 重新部署（5 分钟）

回到云托管服务 `i` →「服务设置」→「环境变量」，新增：

| 变量 | 值 |
|---|---|
| `MYSQL_HOST` | 内网地址（去掉端口，如 `xxx.mysql.tencentcdb.com`） |
| `MYSQL_PORT` | `3306` |
| `MYSQL_USER` | 账号名（如 `i`） |
| `MYSQL_PASSWORD` | 密码 |
| `MYSQL_DATABASE` | 数据库名（开通时系统默认，通常是和账号相关，需在「数据库管理」里确认） |

保存后**重新部署**（点「发布」触发新版本）。部署后应用自动连 MySQL 并建表。

### 4. 迁数据（可选，5 分钟）

如果你有旧数据（本地 `data/i-exported.db`），本地跑：

```bash
cd i
MYSQL_HOST=xxx.mysql.tencentcdb.com MYSQL_PORT=3306 \
MYSQL_USER=xxx MYSQL_PASSWORD=xxx MYSQL_DATABASE=xxx \
node scripts/import-to-mysql.mjs
```

> 注意：内网地址可能本地连不上（仅云托管环境内可达）。若连不上，需在 MySQL「网络信息」里临时开「外网地址」，导入后再关。

## 环境变量总表

| 变量 | 必填 | 说明 |
|---|---|---|
| `MYSQL_HOST` | 生产必填 | MySQL 内网地址 |
| `MYSQL_PORT` | 默认 3306 | MySQL 端口 |
| `MYSQL_USER` | 生产必填 | 数据库账号 |
| `MYSQL_PASSWORD` | 生产必填 | 数据库密码 |
| `MYSQL_DATABASE` | 生产必填 | 数据库名 |
| `DEEPSEEK_API_KEY` | 否 | AI 计划（不填走模板降级） |
| `AI_PROVIDER` / `AI_API_KEY` / `AI_MODEL` | 否 | 多模态 AI（周记录图片识别） |

## 常见问题

- **冷启动慢？** 实例副本数最小值设 0 时，半小时无请求缩容到 0，下次访问冷启动几秒。可设最小值 1 常驻（加钱）。
- **本地连不上 MySQL 内网地址？** 内网地址仅云托管环境可达。本地调试需开「外网地址」或直接部署后测试。
- **数据库名是什么？** 开通 MySQL 后，在「数据库管理」页能看到默认创建的数据库名（通常跟账号相关）。
- **默认域名有效期**：当前默认域名 `i-356801-13-1545105668.sh.run.tcloudbase.com` 浏览器操作有效期到 **2026-11-30 22:55**，到期在「公网访问」点「续期」。每次续期后到期时间会变，以控制台显示为准；只要还在用默认域名，就得盯着这个日期。长期用建议绑自己备案过的域名。
