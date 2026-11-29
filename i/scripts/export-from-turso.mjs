#!/usr/bin/env node
// 数据迁移：从 Turso 云端库导出到本地 SQLite（供迁移到云托管）
// 用法：
//   1. 在 Vercel 控制台 / Turso 控制台拿到 TURSO_DATABASE_URL 和 TURSO_AUTH_TOKEN
//   2. 环境变量填入后运行：
//      TURSO_DATABASE_URL=libsql://xxx TURSO_AUTH_TOKEN=xxx node scripts/export-from-turso.mjs
//   3. 会在 data/ 下生成 i-exported.db，把它上传到云托管持久卷即可
//
// 说明：Turso 也是 SQLite，直接读它的表结构 + 数据，原样写到本地库。
//       两种方案：① libSQL 客户端逐表导 ② 用 turso CLI 的 `turso db shell` / dump。
//       本脚本用方案①，无需额外 CLI，靠项目里已有的 @libsql/client。

import { createClient } from "@libsql/client";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const url = process.env.TURSO_DATABASE_URL;
const token = process.env.TURSO_AUTH_TOKEN;

if (!url || !token) {
  console.error("缺少 TURSO_DATABASE_URL 或 TURSO_AUTH_TOKEN 环境变量");
  process.exit(1);
}

const remote = createClient({ url, authToken: token });

const outDir = path.join(process.cwd(), "data");
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
const outPath = path.join(outDir, "i-exported.db");

// 拿到所有表名
const tablesRs = await remote.execute(
  "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
);
const tables = tablesRs.rows.map((r) => String(r.name));

const local = new DatabaseSync(outPath);

for (const t of tables) {
  // 表结构
  const schemaRs = await remote.execute(
    "SELECT sql FROM sqlite_master WHERE type='table' AND name = ?",
    t,
  );
  const createSql = schemaRs.rows[0] ? String(schemaRs.rows[0].sql) : null;
  if (!createSql) continue;
  local.exec(createSql);

  // 表数据
  const dataRs = await remote.execute(`SELECT * FROM ${t}`);
  const rows = dataRs.rows;
  if (rows.length === 0) continue;

  const cols = dataRs.columns;
  const colList = cols.join(", ");
  const placeholders = cols.map(() => "?").join(", ");
  const insert = local.prepare(`INSERT INTO ${t} (${colList}) VALUES (${placeholders})`);
  for (const row of rows) {
    insert.run(...cols.map((c) => row[c]));
  }
  console.log(`✓ ${t}: ${rows.length} 行`);
}

console.log(`\n导出完成 → ${outPath}`);
console.log("上传到云托管持久卷后，把 DB_PATH 指向 /data/i-exported.db（或重命名为 i.db）");
