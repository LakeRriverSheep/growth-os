#!/usr/bin/env node
// 增量同步：把本地 SQLite 里「某一天」的某张表写到线上 MySQL。
// 只动指定表 + 指定日期，不动其他表/其他日期，绝不会整库覆盖。
//
// 用法（在 i/ 目录下，先配好云托管 MySQL 连接信息）：
//   MYSQL_HOST=xxx MYSQL_PORT=3306 MYSQL_USER=xxx MYSQL_PASSWORD=xxx MYSQL_DATABASE=xxx \
//     node scripts/sync-day-to-mysql.mjs 2026-12-11
//
// 可选第二个参数指定表名，默认 exercise_sets：
//   node scripts/sync-day-to-mysql.mjs 2026-12-11 exercise_sets

import { DatabaseSync } from "node:sqlite";
import { createPool } from "mysql2/promise";
import fs from "node:fs";
import path from "node:path";

const { MYSQL_HOST, MYSQL_PORT = "3306", MYSQL_USER, MYSQL_PASSWORD, MYSQL_DATABASE } = process.env;
if (!MYSQL_HOST || !MYSQL_USER || !MYSQL_DATABASE) {
  console.error("缺少 MYSQL_HOST / MYSQL_USER / MYSQL_DATABASE 环境变量");
  console.error("云托管控制台 → 数据库 → 连接信息 里能拿到这些值");
  process.exit(1);
}

const date = process.argv[2];
const table = process.argv[3] || "exercise_sets";
if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
  console.error("用法: node scripts/sync-day-to-mysql.mjs YYYY-MM-DD [表名]");
  process.exit(1);
}
// 白名单：只允许这两张按日期分区的表，防止误传表名
const ALLOWED = ["exercise_sets", "check_items"];
if (!ALLOWED.includes(table)) {
  console.error(`表名只允许 ${ALLOWED.join(" / ")}`);
  process.exit(1);
}

const srcPath = path.join(process.cwd(), "data", "i.db");
if (!fs.existsSync(srcPath)) {
  console.error(`找不到本地库 ${srcPath}`);
  process.exit(1);
}

const local = new DatabaseSync(srcPath);
const cols = table === "exercise_sets"
  ? ["exercise_name", "weight", "reps", "rest_sec", "done_at"]
  : ["item", "checked", "note"];

const rows = local.prepare(
  `SELECT ${cols.join(", ")} FROM ${table} WHERE date = ? ORDER BY id ASC`,
).all(date);

if (!rows.length) {
  console.log(`${table} 在 ${date} 没有本地记录，未写入任何数据。`);
  process.exit(0);
}

const pool = await createPool({
  host: MYSQL_HOST,
  port: Number(MYSQL_PORT),
  user: MYSQL_USER,
  password: MYSQL_PASSWORD,
  database: MYSQL_DATABASE,
  charset: "utf8mb4",
  connectionLimit: 1,
});

const conn = await pool.getConnection();
let deleted = 0;
try {
  await conn.beginTransaction();
  // 只清这一天，其他天不动
  const [del] = await conn.query(`DELETE FROM \`${table}\` WHERE date = ?`, [date]);
  deleted = del.affectedRows ?? 0;

  const placeholders = rows.map(() => `(${["?", ...cols.map(() => "?")].join(",")})`).join(",");
  const params = [];
  for (const r of rows) {
    params.push(date, ...cols.map((c) => r[c] ?? ""));
  }
  await conn.query(
    `INSERT INTO \`${table}\` (date, ${cols.map((c) => `\`${c}\``).join(", ")}) VALUES ${placeholders}`,
    params,
  );
  await conn.commit();
  console.log(`✅ ${table} ${date}: 删除旧 ${deleted} 行，写入 ${rows.length} 行`);
} catch (e) {
  await conn.rollback();
  console.error("❌ 同步失败，已回滚:", e.message);
  process.exitCode = 1;
} finally {
  conn.release();
  await pool.end();
}
