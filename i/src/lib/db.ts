// 数据层：三模切换，统一异步 API（dbGet / dbAll / dbRun）
// 优先级：MYSQL_HOST 有值 → MySQL（国内云托管生产）→ TURSO_DATABASE_URL → 云端 SQLite（旧 Vercel）→ 本地 node:sqlite（开发）
// 业务代码只调 dbGet/dbAll/dbRun，无感切换底层。

import type { DatabaseSync } from "node:sqlite";
import type { Client } from "@libsql/client";
import type { Pool } from "mysql2/promise";

// ---------------- MySQL 建表语句（MySQL 方言） ----------------
const SCHEMA_MYSQL = `
  CREATE TABLE IF NOT EXISTS records (
    date VARCHAR(32) PRIMARY KEY,
    training TEXT,
    diet TEXT,
    calories TEXT,
    done INT DEFAULT 0,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE IF NOT EXISTS plans (
    goal_id VARCHAR(64) PRIMARY KEY,
    answers TEXT,
    plan TEXT,
    source VARCHAR(32) DEFAULT 'template',
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE IF NOT EXISTS exercise_logs (
    date VARCHAR(32) NOT NULL,
    exercise_name VARCHAR(128) NOT NULL,
    checked INT DEFAULT 0,
    weight VARCHAR(64),
    reps VARCHAR(64),
    sets VARCHAR(64),
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (date, exercise_name)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  -- 一组一行：同一个动作可以有不同的重量/次数，每组单独记录
  CREATE TABLE IF NOT EXISTS exercise_sets (
    id INT AUTO_INCREMENT PRIMARY KEY,
    date VARCHAR(32) NOT NULL,
    exercise_name VARCHAR(128) NOT NULL,
    weight VARCHAR(64) DEFAULT '',
    reps VARCHAR(64) DEFAULT '',
    rest_sec INT DEFAULT 0,
    done_at VARCHAR(16) DEFAULT '',
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_sets_date (date, exercise_name)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE IF NOT EXISTS check_items (
    date VARCHAR(32) NOT NULL,
    item VARCHAR(255) NOT NULL,
    checked INT DEFAULT 0,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (date, item)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE IF NOT EXISTS week_node_edits (
    weekday VARCHAR(16) NOT NULL,
    node VARCHAR(64) NOT NULL,
    time VARCHAR(16),
    hidden INT DEFAULT 0,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (weekday, node)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE IF NOT EXISTS week_custom (
    id INT AUTO_INCREMENT PRIMARY KEY,
    weekday VARCHAR(16) NOT NULL,
    time VARCHAR(16),
    title VARCHAR(255),
    note TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE IF NOT EXISTS inbox (
    id INT AUTO_INCREMENT PRIMARY KEY,
    text VARCHAR(500) NOT NULL,
    checked INT DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE IF NOT EXISTS events (
    id INT AUTO_INCREMENT PRIMARY KEY,
    date VARCHAR(32) NOT NULL DEFAULT '',
    start VARCHAR(8) NOT NULL DEFAULT '',
    end VARCHAR(8) NOT NULL DEFAULT '',
    title VARCHAR(255) NOT NULL DEFAULT '',
    kind VARCHAR(32) NOT NULL DEFAULT 'life',
    note TEXT,
    weekly INT DEFAULT 0,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_events_date (date)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE IF NOT EXISTS cards (
    id VARCHAR(64) PRIMARY KEY,
    data TEXT NOT NULL,
    updated INT DEFAULT 0
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE IF NOT EXISTS ielts_notes (
    id VARCHAR(64) PRIMARY KEY,
    kind VARCHAR(32) NOT NULL DEFAULT '',
    scene VARCHAR(64) NOT NULL DEFAULT '',
    type VARCHAR(16) NOT NULL DEFAULT '',
    text VARCHAR(2000) NOT NULL DEFAULT '',
    meaning TEXT,
    syn TEXT,
    note TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_ielts_notes (kind, scene)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE IF NOT EXISTS daily_goals (
    date VARCHAR(32) NOT NULL,
    item VARCHAR(64) NOT NULL,
    value DOUBLE NOT NULL DEFAULT 0,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (date, item),
    INDEX idx_daily_goals_date (date)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE IF NOT EXISTS me_flags (
    \`key\` VARCHAR(64) PRIMARY KEY,
    done INT DEFAULT 0,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE IF NOT EXISTS ielts_speaking (
    id VARCHAR(64) PRIMARY KEY,
    part VARCHAR(16) NOT NULL DEFAULT '',
    question VARCHAR(2000) NOT NULL DEFAULT '',
    status VARCHAR(32) NOT NULL DEFAULT 'new',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE IF NOT EXISTS ielts_attempts (
    id VARCHAR(64) PRIMARY KEY,
    qid VARCHAR(64) NOT NULL DEFAULT '',
    text TEXT,
    seconds INT DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_ielts_attempts (qid)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE IF NOT EXISTS ielts_writing (
    id VARCHAR(64) PRIMARY KEY,
    task VARCHAR(16) NOT NULL DEFAULT '',
    topic VARCHAR(255),
    qtype VARCHAR(64),
    title VARCHAR(500),
    content TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE IF NOT EXISTS journal_entries (
    id INT AUTO_INCREMENT PRIMARY KEY,
    date VARCHAR(32) NOT NULL DEFAULT '',
    kind VARCHAR(32) NOT NULL DEFAULT 'life',
    title VARCHAR(255) NOT NULL DEFAULT '',
    body TEXT,
    images TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_journal_date (date)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE IF NOT EXISTS identity (
    \`key\` VARCHAR(64) PRIMARY KEY,
    data TEXT NOT NULL,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE IF NOT EXISTS meal_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    date VARCHAR(32) NOT NULL DEFAULT '',
    meal VARCHAR(16) NOT NULL DEFAULT 'breakfast',
    images MEDIUMTEXT,
    note TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_meal_date (date, meal),
    INDEX idx_meal_date (date)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
`;

// ---------------- SQLite 建表语句（原样保留，本地/Turso 用） ----------------
const SCHEMA_SQLITE = `
  CREATE TABLE IF NOT EXISTS records (
    date TEXT PRIMARY KEY,
    training TEXT DEFAULT '',
    diet TEXT DEFAULT '',
    calories TEXT DEFAULT '',
    done INTEGER DEFAULT 0,
    updated_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS plans (
    goal_id TEXT PRIMARY KEY,
    answers TEXT DEFAULT '{}',
    plan TEXT DEFAULT '[]',
    source TEXT DEFAULT 'template',
    updated_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS exercise_logs (
    date TEXT NOT NULL,
    exercise_name TEXT NOT NULL,
    checked INTEGER DEFAULT 0,
    weight TEXT DEFAULT '',
    reps TEXT DEFAULT '',
    sets TEXT DEFAULT '',
    updated_at TEXT DEFAULT (datetime('now', 'localtime')),
    PRIMARY KEY (date, exercise_name)
  );

  CREATE TABLE IF NOT EXISTS exercise_sets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    exercise_name TEXT NOT NULL,
    weight TEXT DEFAULT '',
    reps TEXT DEFAULT '',
    rest_sec INTEGER DEFAULT 0,
    done_at TEXT DEFAULT '',
    updated_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_sets_date ON exercise_sets (date, exercise_name);

  CREATE TABLE IF NOT EXISTS check_items (
    date TEXT NOT NULL,
    item TEXT NOT NULL,
    checked INTEGER DEFAULT 0,
    updated_at TEXT DEFAULT (datetime('now', 'localtime')),
    PRIMARY KEY (date, item)
  );

  CREATE TABLE IF NOT EXISTS week_node_edits (
    weekday TEXT NOT NULL,
    node TEXT NOT NULL,
    time TEXT DEFAULT '',
    hidden INTEGER DEFAULT 0,
    updated_at TEXT DEFAULT (datetime('now', 'localtime')),
    PRIMARY KEY (weekday, node)
  );

  CREATE TABLE IF NOT EXISTS week_custom (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    weekday TEXT NOT NULL,
    time TEXT DEFAULT '',
    title TEXT DEFAULT '',
    note TEXT DEFAULT '',
    updated_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS inbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL,
    checked INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL DEFAULT '',
    start TEXT NOT NULL DEFAULT '',
    end TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL DEFAULT 'life',
    note TEXT DEFAULT '',
    weekly INTEGER DEFAULT 0,
    updated_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_events_date ON events(date);

  CREATE TABLE IF NOT EXISTS cards (
    id TEXT PRIMARY KEY,
    data TEXT NOT NULL DEFAULT '{}',
    updated INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS ielts_notes (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL DEFAULT '',
    scene TEXT NOT NULL DEFAULT '',
    type TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL DEFAULT '',
    meaning TEXT DEFAULT '',
    syn TEXT DEFAULT '',
    note TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  );
  CREATE INDEX IF NOT EXISTS idx_ielts_notes ON ielts_notes(kind, scene);

  CREATE TABLE IF NOT EXISTS daily_goals (
    date TEXT NOT NULL,
    item TEXT NOT NULL,
    value REAL NOT NULL DEFAULT 0,
    updated_at TEXT DEFAULT (datetime('now', 'localtime')),
    PRIMARY KEY (date, item)
  );
  CREATE INDEX IF NOT EXISTS idx_daily_goals_date ON daily_goals(date);

  CREATE TABLE IF NOT EXISTS me_flags (
    key TEXT PRIMARY KEY,
    done INTEGER DEFAULT 0,
    updated_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS ielts_speaking (
    id TEXT PRIMARY KEY,
    part TEXT NOT NULL DEFAULT '',
    question TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'new',
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS ielts_attempts (
    id TEXT PRIMARY KEY,
    qid TEXT NOT NULL DEFAULT '',
    text TEXT DEFAULT '',
    seconds INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  );
  CREATE INDEX IF NOT EXISTS idx_ielts_attempts ON ielts_attempts(qid);

  CREATE TABLE IF NOT EXISTS ielts_writing (
    id TEXT PRIMARY KEY,
    task TEXT NOT NULL DEFAULT '',
    topic TEXT DEFAULT '',
    qtype TEXT DEFAULT '',
    title TEXT DEFAULT '',
    content TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS journal_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL DEFAULT 'life',
    title TEXT NOT NULL DEFAULT '',
    body TEXT DEFAULT '',
    images TEXT DEFAULT '[]',
    updated_at TEXT DEFAULT (datetime('now', 'localtime'))
  );
  CREATE INDEX IF NOT EXISTS idx_journal_date ON journal_entries(date);

  CREATE TABLE IF NOT EXISTS identity (
    key TEXT PRIMARY KEY,
    data TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS meal_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL DEFAULT '',
    meal TEXT NOT NULL DEFAULT 'breakfast',
    images TEXT DEFAULT '[]',
    note TEXT DEFAULT '',
    updated_at TEXT DEFAULT (datetime('now', 'localtime')),
    UNIQUE(date, meal)
  );
  CREATE INDEX IF NOT EXISTS idx_meal_date ON meal_logs(date);
`;

type SqlValue = string | number | null;
export type Row = Record<string, unknown>;

const useMysql = !!process.env.MYSQL_HOST;
const useTurso = !useMysql && !!process.env.TURSO_DATABASE_URL;
const dbPath = process.env.DB_PATH || "";

let local: DatabaseSync | null = null;
let remote: Client | null = null;
let mysqlPool: Pool | null = null;
let ready: Promise<void> | null = null;

// 轻量迁移（仅 SQLite 用；MySQL 建表语句已含全部列）
const MIGRATIONS = [
  "ALTER TABLE ielts_notes ADD COLUMN meaning TEXT DEFAULT ''",
  "ALTER TABLE ielts_notes ADD COLUMN syn TEXT DEFAULT ''",
];

// ---------------- SQLite → MySQL 方言自动转换 ----------------
// 业务代码写的是 SQLite 语法，MySQL 模式下自动翻译，业务零改动。
function toMysql(sql: string): string {
  let s = sql;
  // datetime('now','localtime') / datetime('now', 'localtime') → NOW()
  s = s.replace(/datetime\(\s*'now'\s*,\s*'localtime'\s*\)/gi, "NOW()");
  // last_insert_rowid() → LAST_INSERT_ID()
  s = s.replace(/last_insert_rowid\(\)/gi, "LAST_INSERT_ID()");
  // INSERT ... ON CONFLICT(cols) DO UPDATE SET x = excluded.x → ON DUPLICATE KEY UPDATE x = VALUES(x)
  // 匹配：ON CONFLICT(...) DO UPDATE SET 之后的内容
  s = s.replace(
    /ON\s+CONFLICT\s*\([^)]*\)\s*DO\s+UPDATE\s+SET\s+/gi,
    "ON DUPLICATE KEY UPDATE ",
  );
  // excluded.x → VALUES(x)
  s = s.replace(/excluded\.([A-Za-z_][A-Za-z0-9_]*)/g, "VALUES($1)");
  return s;
}

async function exec(sql: string): Promise<void> {
  if (mysqlPool) {
    // MySQL：一次建表脚本按分号拆分逐条执行（mysql2 不支持多语句 execute）
    const stmts = sql
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const s of stmts) {
      await mysqlPool.query(s);
    }
    return;
  }
  if (remote) {
    await remote.executeMultiple(sql);
    return;
  }
  local!.exec(sql);
}

async function init(): Promise<void> {
  if (useMysql) {
    const { createPool } = await import("mysql2/promise");
    mysqlPool = createPool({
      host: process.env.MYSQL_HOST,
      port: Number(process.env.MYSQL_PORT || 3306),
      user: process.env.MYSQL_USER,
      password: process.env.MYSQL_PASSWORD,
      database: process.env.MYSQL_DATABASE,
      waitForConnections: true,
      connectionLimit: 10,
      charset: "utf8mb4",
    });
    // 验证连接 + 建表
    await mysqlPool.query("SELECT 1");
    await exec(SCHEMA_MYSQL);
    return;
  }

  if (useTurso) {
    const { createClient } = await import("@libsql/client");
    remote = createClient({
      url: process.env.TURSO_DATABASE_URL as string,
      authToken: process.env.TURSO_AUTH_TOKEN,
    });
    await exec(SCHEMA_SQLITE);
    for (const sql of MIGRATIONS) {
      try {
        await exec(sql);
      } catch {
        // 列已存在，忽略
      }
    }
    return;
  }

  // 本地 SQLite
  const { DatabaseSync } = await import("node:sqlite");
  const fs = await import("node:fs");
  const path = await import("node:path");
  let file: string;
  if (dbPath) {
    file = dbPath;
    const dir = path.dirname(file);
    if (dir && !fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  } else {
    const dataDir = path.join(process.cwd(), "data");
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    file = path.join(dataDir, "i.db");
  }
  local = new DatabaseSync(file);
  await exec(SCHEMA_SQLITE);
  for (const sql of MIGRATIONS) {
    try {
      await exec(sql);
    } catch {
      // 列已存在，忽略
    }
  }
}

function ensureReady(): Promise<void> {
  if (!ready) ready = init();
  return ready;
}

export async function dbGet<T = Row>(
  sql: string,
  ...params: SqlValue[]
): Promise<T | undefined> {
  await ensureReady();
  if (mysqlPool) {
    const [rows] = await mysqlPool.execute(toMysql(sql), params);
    return (rows as T[])[0];
  }
  if (remote) {
    const rs = await remote.execute({ sql, args: params });
    return rs.rows[0] as T | undefined;
  }
  return local!.prepare(sql).get(...params) as T | undefined;
}

export async function dbAll<T = Row>(
  sql: string,
  ...params: SqlValue[]
): Promise<T[]> {
  await ensureReady();
  if (mysqlPool) {
    const [rows] = await mysqlPool.execute(toMysql(sql), params);
    return rows as T[];
  }
  if (remote) {
    const rs = await remote.execute({ sql, args: params });
    return rs.rows as unknown as T[];
  }
  return local!.prepare(sql).all(...params) as T[];
}

export async function dbRun(sql: string, ...params: SqlValue[]): Promise<number> {
  await ensureReady();
  if (mysqlPool) {
    const [result] = await mysqlPool.execute(toMysql(sql), params);
    const r = result as { insertId?: number };
    return typeof r.insertId === "number" ? r.insertId : 0;
  }
  if (remote) {
    const rs = await remote.execute({ sql, args: params });
    return Number(rs.lastInsertRowid ?? 0);
  }
  const r = local!.prepare(sql).run(...params);
  return Number(r.lastInsertRowid ?? 0);
}

/** 当前使用的数据库模式（调试用） */
export function dbMode(): "mysql" | "turso" | "local" {
  return useMysql ? "mysql" : useTurso ? "turso" : "local";
}
