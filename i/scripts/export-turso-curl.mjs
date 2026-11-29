#!/usr/bin/env node
// 数据迁移：用 curl(走代理) 从 Turso HTTP API 导出到本地 SQLite
// 用法：
//   TURSO_DATABASE_URL=libsql://xxx TURSO_AUTH_TOKEN=xxx PROXY=http://127.0.0.1:7897 \
//     node scripts/export-turso-curl.mjs
//
// 说明：@libsql/client 不走 HTTPS_PROXY，改用 child_process 调 curl 走代理，
//       直接打 Turso 的 /v2/pipeline HTTP API，逐表拉结构+数据，写成本地 i.db 兼容格式。

import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const url = process.env.TURSO_DATABASE_URL;
const token = process.env.TURSO_AUTH_TOKEN;
const proxy = process.env.PROXY || "http://127.0.0.1:7897";

if (!url || !token) {
  console.error("缺少 TURSO_DATABASE_URL 或 TURSO_AUTH_TOKEN");
  process.exit(1);
}

// Turso 的 libsql:// 需转 https:// 才能用 curl 访问
const base = url.replace(/^libsql:/, "https:").replace(/\/+$/, "");
const endpoint = `${base}/v2/pipeline`;

function argType(v) {
  if (typeof v === "string") return "text";
  if (typeof v === "number") return Number.isInteger(v) ? "integer" : "real";
  return "text";
}

function curlExec(sql, params = []) {
  const payload = JSON.stringify({
    requests: [
      {
        type: "execute",
        stmt: {
          sql,
          args: params.map((p) => ({ type: argType(p), value: String(p) })),
        },
      },
    ],
  });
  const out = execFileSync(
    "curl",
    [
      "-s",
      "-m",
      "60",
      "-x",
      proxy,
      "-X",
      "POST",
      endpoint,
      "-H",
      `Authorization: Bearer ${token}`,
      "-H",
      "Content-Type: application/json",
      "-d",
      payload,
    ],
    { encoding: "utf8", maxBuffer: 1024 * 1024 * 100 },
  );
  const j = JSON.parse(out);
  const r = j.results?.[0];
  if (r?.type === "error") {
    throw new Error(`SQL 错误: ${r.error?.message || JSON.stringify(r.error)}`);
  }
  return r?.response?.result || null;
}

function toLocal(v) {
  if (v == null) return null;
  if (v.type === "text") return v.value;
  if (v.type === "integer") return Number(v.value);
  if (v.type === "float" || v.type === "double") return Number(v.value);
  if (v.type === "blob") return Buffer.from(v.value, "base64");
  return v.value;
}

const outDir = path.join(process.cwd(), "data");
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
const outPath = path.join(outDir, "i-exported.db");
if (fs.existsSync(outPath)) fs.unlinkSync(outPath);

const local = new DatabaseSync(outPath);

// 1. 拿所有表名
const tablesRs = curlExec(
  "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
);
const tables = tablesRs.rows.map((r) => toLocal(r[0]));

for (const t of tables) {
  // 表结构
  const schemaRs = curlExec(
    "SELECT sql FROM sqlite_master WHERE type='table' AND name = ?",
    [t],
  );
  const createSql = schemaRs.rows[0] ? toLocal(schemaRs.rows[0][0]) : null;
  if (!createSql) continue;
  local.exec(createSql);

  // 表数据
  const dataRs = curlExec(`SELECT * FROM ${t}`);
  const cols = dataRs.cols.map((c) => c.name);
  const rows = dataRs.rows;
  if (!rows.length) continue;

  const colList = cols.join(", ");
  const placeholders = cols.map(() => "?").join(", ");
  const insert = local.prepare(`INSERT INTO ${t} (${colList}) VALUES (${placeholders})`);
  for (const row of rows) {
    const vals = row.map((cell) => toLocal(cell));
    insert.run(...vals);
  }
  console.log(`✓ ${t}: ${rows.length} 行`);
}

console.log(`\n导出完成 → ${outPath}`);
