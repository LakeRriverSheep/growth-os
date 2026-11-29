// 数据层（node:sqlite 为主）：
// - 设置了 DB_PATH → SQLite 文件写在该路径（云托管挂持久卷用，例如 /data/i.db）
// - 设置了 TURSO_DATABASE_URL → 云端 SQLite（旧 Vercel 部署兼容）
// - 否则 → 本地 data/i.db（开发用，零配置）
// 统一异步 API：dbGet / dbAll / dbRun，调用方无感切换。

import type { DatabaseSync } from "node:sqlite";
import type { Client } from "@libsql/client";

const SCHEMA = `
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

  -- 每个动作的打勾 + 重量/次数/组数（按日期 + 动作名 唯一）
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

  -- 时间线通用打勾项（热身 / 各餐每一条）：按日期 + item 唯一，刷新/换端不丢
  CREATE TABLE IF NOT EXISTS check_items (
    date TEXT NOT NULL,
    item TEXT NOT NULL,
    checked INTEGER DEFAULT 0,
    updated_at TEXT DEFAULT (datetime('now', 'localtime')),
    PRIMARY KEY (date, item)
  );

  -- 每周（按星期几）时间线的节点编辑：改时间 / 隐藏默认节点
  CREATE TABLE IF NOT EXISTS week_node_edits (
    weekday TEXT NOT NULL, -- '周一'..'周日'
    node TEXT NOT NULL,    -- 节点 key，如 wake/breakfast/pre/workout/post/lunch/snack/stair/dinner
    time TEXT DEFAULT '',
    hidden INTEGER DEFAULT 0,
    updated_at TEXT DEFAULT (datetime('now', 'localtime')),
    PRIMARY KEY (weekday, node)
  );

  -- 每周（按星期几）自定义的时间事项（自己加的、不在默认模板里）
  CREATE TABLE IF NOT EXISTS week_custom (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    weekday TEXT NOT NULL,
    time TEXT DEFAULT '',
    title TEXT DEFAULT '',
    note TEXT DEFAULT '',
    updated_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  -- 全局"随手待办"：没有固定时间、不分日期的事项
  CREATE TABLE IF NOT EXISTS inbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL,
    checked INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  -- 周计划日历里自己排的日程；weekly=1 表示每周重复（date 只用来确定星期几）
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

  -- 思想卡片（reflection-cards 合并进来）：id 由前端生成，data 为卡片 JSON
  CREATE TABLE IF NOT EXISTS cards (
    id TEXT PRIMARY KEY,
    data TEXT NOT NULL DEFAULT '{}',
    updated INTEGER DEFAULT 0
  );

  -- 雅思：听力/阅读按场景记的生词与句子
  CREATE TABLE IF NOT EXISTS ielts_notes (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL DEFAULT '',   -- listening | reading
    scene TEXT NOT NULL DEFAULT '',  -- 场景名
    type TEXT NOT NULL DEFAULT '',   -- word | sentence
    text TEXT NOT NULL DEFAULT '',   -- 单词/句子原文
    meaning TEXT DEFAULT '',         -- 中文意思（生词用）
    syn TEXT DEFAULT '',             -- 同义替换（生词用）
    note TEXT DEFAULT '',            -- 备注/要点（句子用）
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  );
  CREATE INDEX IF NOT EXISTS idx_ielts_notes ON ielts_notes(kind, scene);

  -- 每日目标：当天各项完成量（雅思小时数 / 健身小时数 / 专业课节数）
  CREATE TABLE IF NOT EXISTS daily_goals (
    date TEXT NOT NULL,
    item TEXT NOT NULL,
    value REAL NOT NULL DEFAULT 0,
    updated_at TEXT DEFAULT (datetime('now', 'localtime')),
    PRIMARY KEY (date, item)
  );
  CREATE INDEX IF NOT EXISTS idx_daily_goals_date ON daily_goals(date);

  -- 我 · 长期建档清单（认知/见识/能力）：达成即勾，不按天重置
  CREATE TABLE IF NOT EXISTS me_flags (
    key TEXT PRIMARY KEY,
    done INTEGER DEFAULT 0,
    updated_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  -- 雅思：口语题目（Part 1/2/3）
  CREATE TABLE IF NOT EXISTS ielts_speaking (
    id TEXT PRIMARY KEY,
    part TEXT NOT NULL DEFAULT '',
    question TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'new', -- new | practicing | fluent
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  -- 雅思：口语作答（多次录音，存转写文字与时长）
  CREATE TABLE IF NOT EXISTS ielts_attempts (
    id TEXT PRIMARY KEY,
    qid TEXT NOT NULL DEFAULT '',
    text TEXT DEFAULT '',
    seconds INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  );
  CREATE INDEX IF NOT EXISTS idx_ielts_attempts ON ielts_attempts(qid);

  -- 雅思：写作练习（Task1 按题型 / Task2 按话题 x 题型）
  CREATE TABLE IF NOT EXISTS ielts_writing (
    id TEXT PRIMARY KEY,
    task TEXT NOT NULL DEFAULT '',   -- task1 | task2
    topic TEXT DEFAULT '',           -- task2 话题
    qtype TEXT DEFAULT '',           -- 题型
    title TEXT DEFAULT '',           -- 题目/图表描述
    content TEXT DEFAULT '',         -- 正文
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  -- 周记录：某一天的图文记录（吃饭/健身/钢琴/去了哪…），可多张图片
  CREATE TABLE IF NOT EXISTS journal_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL DEFAULT 'life',  -- meal | train | study | music | life
    title TEXT NOT NULL DEFAULT '',
    body TEXT DEFAULT '',
    images TEXT DEFAULT '[]',           -- JSON 数组：图片 URL 列表
    updated_at TEXT DEFAULT (datetime('now', 'localtime'))
  );
  CREATE INDEX IF NOT EXISTS idx_journal_date ON journal_entries(date);

  -- 身份层：整份 JSON（profile/motives/actions/bans/dailyQuestions），前端 CRUD 后整体写回
  CREATE TABLE IF NOT EXISTS identity (
    key TEXT PRIMARY KEY,
    data TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT DEFAULT (datetime('now', 'localtime'))
  );
`;

type SqlValue = string | number | null;
export type Row = Record<string, unknown>;

const useTurso = !!process.env.TURSO_DATABASE_URL;
const dbPath = process.env.DB_PATH || ""; // 云托管持久卷路径，例如 /data/i.db

let local: DatabaseSync | null = null;
let remote: Client | null = null;
let ready: Promise<void> | null = null;

// 轻量迁移：给已存在的库补新列（新库建表时已带，重复添加报错直接忽略）
const MIGRATIONS = [
  "ALTER TABLE ielts_notes ADD COLUMN meaning TEXT DEFAULT ''",
  "ALTER TABLE ielts_notes ADD COLUMN syn TEXT DEFAULT ''",
];

async function exec(sql: string): Promise<void> {
  if (remote) {
    await remote.executeMultiple(sql);
    return;
  }
  local!.exec(sql);
}

async function init(): Promise<void> {
  if (useTurso) {
    const { createClient } = await import("@libsql/client");
    remote = createClient({
      url: process.env.TURSO_DATABASE_URL as string,
      authToken: process.env.TURSO_AUTH_TOKEN,
    });
  } else {
    const { DatabaseSync } = await import("node:sqlite");
    const fs = await import("node:fs");
    const path = await import("node:path");
    let file: string;
    if (dbPath) {
      // 云托管：写持久卷，目录不存在则创建
      file = dbPath;
      const dir = path.dirname(file);
      if (dir && !fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    } else {
      const dataDir = path.join(process.cwd(), "data");
      if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
      file = path.join(dataDir, "i.db");
    }
    local = new DatabaseSync(file);
  }
  await exec(SCHEMA);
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
  if (remote) {
    const rs = await remote.execute({ sql, args: params });
    return rs.rows as unknown as T[];
  }
  return local!.prepare(sql).all(...params) as T[];
}

export async function dbRun(sql: string, ...params: SqlValue[]): Promise<void> {
  await ensureReady();
  if (remote) {
    await remote.execute({ sql, args: params });
    return;
  }
  local!.prepare(sql).run(...params);
}

/** 当前使用的数据库模式（调试用） */
export function dbMode(): "turso" | "local" {
  return useTurso ? "turso" : "local";
}
