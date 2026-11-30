#!/usr/bin/env node
// 数据迁移：把本地 SQLite（data/i-exported.db 或 data/i.db）导入 MySQL
// 用法（在 i/ 目录下，配好 MySQL 环境变量）：
//   MYSQL_HOST=xxx MYSQL_PORT=3306 MYSQL_USER=xxx MYSQL_PASSWORD=xxx MYSQL_DATABASE=xxx \
//     node scripts/import-to-mysql.mjs
//
// 说明：读本地 SQLite 每张表，逐表 INSERT 到 MySQL（先清空目标表再导入，幂等可重跑）。

import { DatabaseSync } from "node:sqlite";
import { createPool } from "mysql2/promise";
import fs from "node:fs";
import path from "node:path";

const { MYSQL_HOST, MYSQL_PORT = "3306", MYSQL_USER, MYSQL_PASSWORD, MYSQL_DATABASE } =
  process.env;

if (!MYSQL_HOST || !MYSQL_USER || !MYSQL_DATABASE) {
  console.error("缺少 MYSQL_HOST / MYSQL_USER / MYSQL_DATABASE 环境变量");
  process.exit(1);
}

// 源文件：优先 data/i-exported.db，否则 data/i.db
const srcPath = path.join(process.cwd(), "data", "i-exported.db");
if (!fs.existsSync(srcPath)) {
  console.error(`找不到源库 ${srcPath}`);
  process.exit(1);
}

const local = new DatabaseSync(srcPath);

const pool = await createPool({
  host: MYSQL_HOST,
  port: Number(MYSQL_PORT),
  user: MYSQL_USER,
  password: MYSQL_PASSWORD,
  database: MYSQL_DATABASE,
  charset: "utf8mb4",
  connectionLimit: 1,
});

// 拿本地所有表
const tables = local
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
  .all()
  .map((r) => String(r.name));

for (const t of tables) {
  const rows = local.prepare(`SELECT * FROM ${t}`).all();
  if (!rows.length) {
    console.log(`- ${t}: 0 行，跳过`);
    continue;
  }
  // 目标表清空（幂等重跑）；表不存在则跳过（历史遗留表，当前代码已不用）
  try {
    await pool.query(`DELETE FROM \`${t}\``);
  } catch (e) {
    if (e.code === "ER_NO_SUCH_TABLE") {
      console.log(`- ${t}: 目标无此表，跳过`);
      continue;
    }
    throw e;
  }

  const cols = Object.keys(rows[0]);
  const colList = cols.map((c) => `\`${c}\``).join(", ");
  const placeholders = cols.map(() => "?").join(", ");
  const insert = `INSERT INTO \`${t}\` (${colList}) VALUES (${placeholders})`;

  let ok = 0;
  for (const row of rows) {
    try {
      await pool.execute(insert, cols.map((c) => row[c]));
      ok++;
    } catch (e) {
      console.error(`  ✗ ${t} 行插入失败: ${e.message}`);
    }
  }
  console.log(`✓ ${t}: ${ok}/${rows.length} 行`);
}

await pool.end();
console.log("\n导入完成");
