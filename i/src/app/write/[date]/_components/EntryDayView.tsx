"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ENTRY_TYPES, ENTRY_LABELS, ENTRY_EMOJI, REFLECT_QUESTIONS, type DailyEntry, type EntryType, type ReflectQuestion } from "@/lib/entries";
import { MarkdownEditor } from "@/app/_components/Markdown";

// 日视图：三个 tab（规划/反思/想法）
// 规划/想法：大片自由写（Markdown，编辑/预览切换）
// 反思：可增删的问题模板 + 一个自由填写区（Markdown），自动保存（800ms debounce）

const FREE_KEY = "自由"; // 反思里自由填写区的标签，存 content 时用「【自由】\n内容」占位

export default function EntryDayView({ date }: { date: string }) {
  const [entries, setEntries] = useState<DailyEntry[]>([]);
  const [active, setActive] = useState<EntryType>("plan");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    fetch(`/api/entries?from=${date}&to=${date}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive && d) setEntries(d.entries ?? []);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [date]);

  const contentFor = (type: EntryType): string =>
    entries.find((e) => e.type === type)?.content ?? "";

  return (
    <main className="flex min-h-0 w-full flex-1 flex-col px-4 pb-4 pt-4 sm:px-6">
      {/* tab 切换 */}
      <div className="mb-4 flex shrink-0 gap-2">
        {ENTRY_TYPES.map((type) => {
          const hasContent = contentFor(type).trim().length > 0;
          return (
            <button
              key={type}
              onClick={() => setActive(type)}
              className={`flex-1 rounded-lg border px-3 py-2 text-sm transition-colors ${
                active === type
                  ? "border-amber-500/50 bg-zinc-900/60 text-zinc-100"
                  : "border-zinc-800 text-zinc-400 hover:border-zinc-600"
              }`}
            >
              {ENTRY_EMOJI[type]} {ENTRY_LABELS[type]}
              {hasContent && <span className="ml-1 text-[10px] text-amber-400">●</span>}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="mt-6 h-40 animate-pulse rounded-2xl bg-zinc-900/40" />
      ) : active === "reflect" ? (
        <ReflectEditor date={date} initial={contentFor("reflect")} />
      ) : (
        <FreeEditor key={active} date={date} type={active} initial={contentFor(active)} />
      )}
    </main>
  );
}

// 反思：可增删问题模板，逐条回答 + 自由填写区，自动保存整块内容
function ReflectEditor({ date, initial }: { date: string; initial: string }) {
  const [questions, setQuestions] = useState<ReflectQuestion[]>(REFLECT_QUESTIONS);
  const [answers, setAnswers] = useState<Record<string, string>>(() => parseAnswers(initial));
  const [saving, setSaving] = useState<"idle" | "saving" | "saved">("idle");
  const readyRef = useRef(false);

  // 加载问题模板（可增删）
  useEffect(() => {
    let alive = true;
    fetch("/api/reflect-questions")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive && Array.isArray(d) && d.length) setQuestions(d);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // 拼接 content 并保存
  const save = useCallback(
    async (map: Record<string, string>, qs: ReflectQuestion[]) => {
      setSaving("saving");
      // 拼成 "【label】\n内容\n\n" 格式存回 content；自由填写区用「自由」标签
      const blocks: string[] = [];
      for (const q of qs) {
        const v = (map[q.key] ?? "").trim();
        if (v) blocks.push(`【${q.label}】\n${v}`);
      }
      const free = (map[FREE_KEY] ?? "").trim();
      if (free) blocks.push(`【${FREE_KEY}】\n${free}`);
      const content = blocks.join("\n\n");
      try {
        await fetch("/api/entries", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ date, type: "reflect", content }),
        });
        setSaving("saved");
        setTimeout(() => setSaving("idle"), 1500);
      } catch {
        setSaving("idle");
      }
    },
    [date],
  );

  // answers / questions 变化后 debounce 自动保存（跳过首次渲染）
  useEffect(() => {
    if (!readyRef.current) {
      readyRef.current = true;
      return;
    }
    const t = setTimeout(() => save(answers, questions), 800);
    return () => clearTimeout(t);
  }, [answers, questions, save]);

  const setAnswer = (key: string, val: string) => {
    setAnswers((m) => ({ ...m, [key]: val }));
  };

  // ── 问题增删 ──
  async function persistQuestions(qs: ReflectQuestion[]) {
    try {
      await fetch("/api/reflect-questions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(qs),
      });
    } catch {
      /* 离线忽略 */
    }
  }
  function addQuestion() {
    const key = `q-${Date.now().toString(36)}`;
    const next = [...questions, { key, label: "", hint: "" }];
    setQuestions(next);
    persistQuestions(next);
  }
  function setQuestion(i: number, field: keyof ReflectQuestion, v: string) {
    const next = questions.slice();
    next[i] = { ...next[i], [field]: v };
    setQuestions(next);
  }
  function delQuestion(i: number) {
    const q = questions[i];
    const next = questions.filter((_, idx) => idx !== i);
    setQuestions(next);
    persistQuestions(next);
    // 同步删掉该问题的答案（保存由上面的 effect 触发）
    setAnswers((m) => {
      const map = { ...m };
      delete map[q.key];
      return map;
    });
  }

  const inputCls =
    "rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-zinc-600";
  const iconBtn =
    "shrink-0 rounded-md px-1.5 py-0.5 text-xs text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200";
  const addBtn =
    "rounded-lg border border-dashed border-zinc-700 px-3 py-1.5 text-xs text-zinc-400 transition-colors hover:border-zinc-500 hover:text-zinc-200";

  return (
    <div className="flex min-h-0 flex-1 flex-col space-y-4">
      <p className="shrink-0 text-xs text-zinc-500">
        反思 · 回答下面的问题（可增删），下面还有自由填写区，停顿即自动保存
        {saving === "saving" && <span className="ml-2 text-amber-400">保存中…</span>}
        {saving === "saved" && <span className="ml-2 text-green-400">已保存</span>}
      </p>

      {questions.map((q, i) => (
        <div key={q.key} className="shrink-0 rounded-2xl border border-zinc-800 bg-zinc-900/30 p-4">
          <div className="flex items-center gap-2">
            <input
              value={q.label}
              onChange={(e) => setQuestion(i, "label", e.target.value)}
              placeholder="问题标题"
              className={inputCls + " flex-1 font-semibold"}
            />
            <button onClick={() => delQuestion(i)} className={iconBtn} title="删除">删</button>
          </div>
          <input
            value={q.hint}
            onChange={(e) => setQuestion(i, "hint", e.target.value)}
            placeholder="提示（可留空）"
            className={inputCls + " mt-1.5 w-full text-xs text-zinc-400"}
          />
          <textarea
            value={answers[q.key] ?? ""}
            onChange={(e) => setAnswer(q.key, e.target.value)}
            placeholder="写你的回答…"
            rows={3}
            className="mt-2 w-full resize-none rounded-lg border border-zinc-800 bg-zinc-950/40 p-3 text-sm text-zinc-100 placeholder-zinc-600 outline-none focus:border-zinc-600"
          />
        </div>
      ))}

      <button onClick={addQuestion} className={addBtn + " shrink-0"}>+ 加一个问题</button>

      {/* 自由填写区：无边框飞书式，直接打字，撑满剩余屏幕（问题多时也至少留一块大的） */}
      <div className="flex min-h-[40dvh] flex-1 flex-col pt-2">
        <div className="shrink-0">
          <p className="text-sm font-semibold text-zinc-200">自由填写</p>
          <p className="mb-1 text-[11px] text-zinc-500">不按问题走，想写什么写什么（支持 Markdown）</p>
        </div>
        <MarkdownEditor
          value={answers[FREE_KEY] ?? ""}
          onChange={(v) => setAnswer(FREE_KEY, v)}
          placeholder="自由记录今天的反思…"
          fill
        />
      </div>
    </div>
  );
}

// 从已有 content 解析回各题答案（按 "【label】\n内容" 分块），自由区标签「自由」
function parseAnswers(content: string): Record<string, string> {
  const map: Record<string, string> = {};
  if (!content) return map;
  const blocks = content.split(/(?=【[^】]+】)/);
  for (const b of blocks) {
    const m = /^【([^】]+)】\n?([\s\S]*)$/.exec(b);
    if (!m) continue;
    const label = m[1];
    const val = m[2].trim();
    if (label === FREE_KEY) {
      map[FREE_KEY] = val;
    } else {
      const q = REFLECT_QUESTIONS.find((x) => x.label === label);
      // 问题可能已被删/改，仍按 label 兜底映射到同名 key；找不到就用 label 本身作 key
      const key = q ? q.key : label;
      map[key] = val;
    }
  }
  return map;
}

// 规划/想法：自由写（Markdown，编辑/预览切换），自动保存
function FreeEditor({
  date,
  type,
  initial,
}: {
  date: string;
  type: EntryType;
  initial: string;
}) {
  const [content, setContent] = useState(initial);
  const [saving, setSaving] = useState<"idle" | "saving" | "saved">("idle");
  const readyRef = useRef(false);

  const save = useCallback(
    async (val: string) => {
      setSaving("saving");
      try {
        await fetch("/api/entries", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ date, type, content: val }),
        });
        setSaving("saved");
        setTimeout(() => setSaving("idle"), 1500);
      } catch {
        setSaving("idle");
      }
    },
    [date, type],
  );

  // content 变化后 debounce 自动保存（跳过首次渲染）
  useEffect(() => {
    if (!readyRef.current) {
      readyRef.current = true;
      return;
    }
    const t = setTimeout(() => save(content), 800);
    return () => clearTimeout(t);
  }, [content, save]);

  const onChange = (val: string) => {
    setContent(val);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-2 flex shrink-0 items-center justify-between">
        <p className="text-xs text-zinc-500">
          {ENTRY_LABELS[type]} · 自由写（支持 Markdown），停顿即自动保存
        </p>
        <p className="text-xs">
          {saving === "saving" && <span className="text-amber-400">保存中…</span>}
          {saving === "saved" && <span className="text-green-400">已保存</span>}
        </p>
      </div>
      <MarkdownEditor
        value={content}
        onChange={onChange}
        placeholder={
          type === "plan"
            ? "今天打算做什么？写下你的计划…（支持 # 标题、- 列表、**加粗** 等 Markdown）"
            : "有任何想法，随手写下来…（支持 Markdown）"
        }
        autoFocus
        fill
      />
    </div>
  );
}
