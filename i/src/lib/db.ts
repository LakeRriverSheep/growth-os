// 数据层：三模切换，统一异步 API（dbGet / dbAll / dbRun）
// 优先级：MYSQL_HOST 有值 → MySQL（国内云托管生产）→ TURSO_DATABASE_URL → 云端 SQLite（旧 Vercel）→ 本地 node:sqlite（开发）
// 业务代码只调 dbGet/dbAll/dbRun，无感切换底层。

import type { DatabaseSync } from "node:sqlite";
import type { Client } from "@libsql/client";
import type { Pool } from "mysql2/promise";
import { AsyncLocalStorage } from "node:async_hooks";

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
    -- 每周重复的截止日（含）；空 = 一直重复。「从某天起改/删」用它将过去封住
    until VARCHAR(32) NULL,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_events_date (date)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  -- 每周重复日程的「单日例外」：某一天删除/修改，只影响这一天，其他周照旧
  CREATE TABLE IF NOT EXISTS event_overrides (
    id INT AUTO_INCREMENT PRIMARY KEY,
    event_id INT NOT NULL,
    date VARCHAR(32) NOT NULL,
    action VARCHAR(16) NOT NULL DEFAULT 'hide',
    start VARCHAR(8) NULL,
    end VARCHAR(8) NULL,
    title VARCHAR(255) NULL,
    kind VARCHAR(32) NULL,
    note TEXT NULL,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_ov (event_id, date)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE IF NOT EXISTS cards (
    id VARCHAR(64) PRIMARY KEY,
    data TEXT NOT NULL,
    updated INT DEFAULT 0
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
    images LONGTEXT,
    note TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_meal_date (date, meal),
    INDEX idx_meal_date (date)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE IF NOT EXISTS daily_entries (
    id INT AUTO_INCREMENT PRIMARY KEY,
    date VARCHAR(32) NOT NULL DEFAULT '',
    type VARCHAR(16) NOT NULL DEFAULT 'plan',
    content MEDIUMTEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_entry_date_type (date, type),
    INDEX idx_entry_date (date)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  -- AI 总结：按「日期 + 类型」存，与 daily_entries 分开，不污染正文
  CREATE TABLE IF NOT EXISTS entry_summaries (
    date VARCHAR(32) NOT NULL,
    type VARCHAR(16) NOT NULL,
    summary MEDIUMTEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (date, type)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  -- 全局撤销：每次写操作前快照被改动的表，撤销时整表还原（见 lib/undo.ts）
  CREATE TABLE IF NOT EXISTS undo_log (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    label VARCHAR(255) NOT NULL DEFAULT '',
    payload LONGTEXT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    grp VARCHAR(64) NOT NULL DEFAULT ''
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
    -- 每周重复的截止日（含）；空 = 一直重复
    until TEXT DEFAULT NULL,
    updated_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_events_date ON events(date);

  CREATE TABLE IF NOT EXISTS event_overrides (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    action TEXT NOT NULL DEFAULT 'hide',
    start TEXT DEFAULT NULL,
    end TEXT DEFAULT NULL,
    title TEXT DEFAULT NULL,
    kind TEXT DEFAULT NULL,
    note TEXT DEFAULT NULL,
    updated_at TEXT DEFAULT (datetime('now', 'localtime')),
    UNIQUE(event_id, date)
  );

  CREATE TABLE IF NOT EXISTS cards (
    id TEXT PRIMARY KEY,
    data TEXT NOT NULL DEFAULT '{}',
    updated INTEGER DEFAULT 0
  );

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

  CREATE TABLE IF NOT EXISTS daily_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL DEFAULT '',
    type TEXT NOT NULL DEFAULT 'plan',
    content TEXT DEFAULT '',
    updated_at TEXT DEFAULT (datetime('now', 'localtime')),
    UNIQUE(date, type)
  );
  CREATE INDEX IF NOT EXISTS idx_entry_date ON daily_entries(date);

  -- AI 总结：按「日期 + 类型」存，与 daily_entries 分开，不污染正文
  CREATE TABLE IF NOT EXISTS entry_summaries (
    date TEXT NOT NULL,
    type TEXT NOT NULL,
    summary TEXT DEFAULT '',
    updated_at TEXT DEFAULT (datetime('now', 'localtime')),
    PRIMARY KEY (date, type)
  );

  -- 全局撤销：每次写操作前快照被改动的表，撤销时整表还原（见 lib/undo.ts）
  CREATE TABLE IF NOT EXISTS undo_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    label TEXT NOT NULL DEFAULT '',
    payload TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    grp TEXT NOT NULL DEFAULT ''
  );
`;

type SqlValue = string | number | null;
export type Row = Record<string, unknown>;

// ---------------- 全局撤销：写前快照（见 lib/undo.ts） ----------------
// 在一次 withUndoCapture 里发生的 dbRun 写入，会先把「被改到的表」整表拍一份快照（每张表只拍第一次）。
// 撤销 = 把这些表整表还原回快照。保留原始 id，所以外键引用（event_overrides 等）也能原样回来。

export type UndoCapture = { tables: Map<string, Row[]> };
const undoAps = new AsyncLocalStorage<UndoCapture>();

/** 在这段回调里发生的写入会被快照；回调结束后用 currentUndoCapture() 取结果 */
export function withUndoCapture<T>(fn: () => Promise<T>): Promise<T> {
  return undoAps.run({ tables: new Map() }, fn);
}
export function currentUndoCapture(): UndoCapture | undefined {
  return undoAps.getStore();
}

/** 表名白名单：直接从建表语句里抠，SQL 解析出来的名字必须在这里才允许快照/还原 */
const TABLES = new Set<string>(
  [...SCHEMA_SQLITE.matchAll(/CREATE TABLE IF NOT EXISTS\s+([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1]),
);
const WRITE_TABLE_RE =
  /^\s*(?:INSERT\s+(?:OR\s+\w+\s+)?INTO|REPLACE\s+INTO|UPDATE|DELETE\s+FROM)\s+["`]?([A-Za-z_][A-Za-z0-9_]*)["`]?/i;

/** 写之前给「这次要改的表」拍快照；只拍一次（同一请求里后续对同表的写不再覆盖） */
async function snapshotBeforeWrite(sql: string): Promise<void> {
  const cap = undoAps.getStore();
  if (!cap) return;
  const table = WRITE_TABLE_RE.exec(sql)?.[1];
  if (!table || table === "undo_log" || !TABLES.has(table) || cap.tables.has(table)) return;
  try {
    cap.tables.set(table, await dbAll<Row>(`SELECT * FROM ${table}`));
  } catch {
    // 表还不存在之类：跳过，不影响正常写入
  }
}

const useMysql = !!process.env.MYSQL_HOST;
const useTurso = !useMysql && !!process.env.TURSO_DATABASE_URL;
const dbPath = process.env.DB_PATH || "";

let local: DatabaseSync | null = null;
let remote: Client | null = null;
let mysqlPool: Pool | null = null;
let ready: Promise<void> | null = null;

// 轻量迁移（仅 SQLite 用；MySQL 建表语句已含全部列）
const MIGRATIONS: string[] = [
  // i-020 的单日例外只存了起止时间；现在「仅这一天修改」还要能改标题/分类/备注
  "ALTER TABLE event_overrides ADD COLUMN title TEXT DEFAULT NULL",
  "ALTER TABLE event_overrides ADD COLUMN kind TEXT DEFAULT NULL",
  "ALTER TABLE event_overrides ADD COLUMN note TEXT DEFAULT NULL",
  // 每周重复的截止日：让「从某天起改/删」可以只动未来、冻结过去
  "ALTER TABLE events ADD COLUMN until TEXT DEFAULT NULL",
  // 全局撤销：同一次动作发多个请求时用 grp 归并成一步
  "ALTER TABLE undo_log ADD COLUMN grp TEXT NOT NULL DEFAULT ''",
];

// MySQL 幂等迁移：处理老表结构升级（CREATE TABLE IF NOT EXISTS 不会改已存在的表）
const MYSQL_MIGRATIONS: string[] = [
  // 存原图 base64，MEDIUMTEXT 最大 16MB 不够 → LONGTEXT（最大 4GB）
  "ALTER TABLE meal_logs MODIFY COLUMN images LONGTEXT",
  // i-020 的 event_overrides 只有 action/start/end，补上整条改所需的字段
  "ALTER TABLE event_overrides ADD COLUMN title VARCHAR(255) NULL",
  "ALTER TABLE event_overrides ADD COLUMN kind VARCHAR(32) NULL",
  "ALTER TABLE event_overrides ADD COLUMN note TEXT NULL",
  // 每周重复的截止日（空 = 一直重复）
  "ALTER TABLE events ADD COLUMN until VARCHAR(32) NULL",
  // 全局撤销：同一次动作发多个请求时用 grp 归并成一步
  "ALTER TABLE undo_log ADD COLUMN grp VARCHAR(64) NOT NULL DEFAULT ''",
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
      // 存原图 base64（单图可达 20MB → base64 约 27MB），放开包大小上限
      // （mysql2 连接级合法选项，类型定义未暴露，用断言）
      maxAllowedPacket: 64 * 1024 * 1024,
    } as import("mysql2/promise").PoolOptions & { maxAllowedPacket: number });
    // 验证连接 + 建表
    await mysqlPool.query("SELECT 1");
    await exec(SCHEMA_MYSQL);
    // 幂等迁移：老表从 MEDIUMTEXT 升级到 LONGTEXT（存原图 base64，MEDIUMTEXT 16MB 不够）
    for (const sql of MYSQL_MIGRATIONS) {
      try {
        await mysqlPool.query(sql);
      } catch {
        // 已升级或无关错误，忽略
      }
    }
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
  await snapshotBeforeWrite(sql);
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
