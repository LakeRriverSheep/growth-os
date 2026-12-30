"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ENTRY_TYPES, ENTRY_LABELS, ENTRY_EMOJI, REFLECT_QUESTIONS, type DailyEntry, type EntryType, type ReflectQuestion } from "@/lib/entries";
import { MarkdownEditor } from "@/app/_components/Markdown";
import { useAutoSave } from "@/lib/useAutoSave";
import { UNDO_EVENT } from "@/lib/undoClient";

// 日视图：三个 tab（规划/反思/想法）
// 规划/想法：大片自由写（Markdown，编辑/预览切换）
// 反思：可增删的问题模板 + 一个自由填写区（Markdown）
// 保存：有改动 400ms 内落库（连续打字也会存），另写 localStorage 草稿兜底

const FREE_KEY = "自由"; // 反思里自由填写区的标签，存 content 时用「【自由】\n内容」占位

export default function EntryDayView({ date }: { date: string }) {
  const [entries, setEntries] = useState<DailyEntry[]>([]);
  const [active, setActive] = useState<EntryType>("plan");
  const [loading, setLoading] = useState(true);
  /** 全局撤销后 +1：让编辑器把文字换成库里的版本（且不回写） */
  const [rev, setRev] = useState(0);

  const pull = useCallback(
    () =>
      fetch(`/api/entries?from=${date}&to=${date}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d) setEntries(d.entries ?? []);
        })
        .catch(() => {})
        .finally(() => setLoading(false)),
    [date],
  );

  useEffect(() => {
    void pull();
  }, [pull]);

  // 全局撤销：重新拉当天内容，再让编辑器同步成库里的版本
  useEffect(() => {
    const onUndo = () => {
      void pull().then(() => setRev((v) => v + 1));
    };
    window.addEventListener(UNDO_EVENT, onUndo);
    return () => window.removeEventListener(UNDO_EVENT, onUndo);
  }, [pull]);

  const contentFor = (type: EntryType): string =>
    entries.find((e) => e.type === type)?.content ?? "";

  const summaryFor = (type: EntryType): string =>
    entries.find((e) => e.type === type)?.summary?.trim() ?? "";

  /** 保存成功后同步内存里的 entries：切 tab 再回来时 initial 不会还是旧内容 */
  const rememberEntry = (type: EntryType, content: string) => {
    setEntries((prev) => {
      const idx = prev.findIndex((e) => e.type === type);
      if (idx >= 0) {
        const next = prev.slice();
        next[idx] = { ...next[idx], content, updated_at: "" };
        return next;
      }
      return [
        ...prev,
        { id: 0, date, type, content, updated_at: "" } satisfies DailyEntry,
      ];
    });
  };

  /** AI 总结落库后同步内存：切 tab / 关掉面板再回来时 summary 还在 */
  const rememberSummary = (type: EntryType, summary: string) => {
    setEntries((prev) => {
      const idx = prev.findIndex((e) => e.type === type);
      if (idx >= 0) {
        const next = prev.slice();
        next[idx] = { ...next[idx], summary };
        return next;
      }
      return [
        ...prev,
        { id: 0, date, type, content: "", summary, updated_at: "" } satisfies DailyEntry,
      ];
    });
  };

  return (
    <main className="flex min-h-0 w-full flex-1 flex-col px-4 pb-4 pt-4 sm:px-6">
      {/* tab 切换 */}
      <div className="mb-4 flex shrink-0 gap-2">
        {ENTRY_TYPES.map((type) => {
          const hasContent = contentFor(type).trim().length > 0;
          return (
            <button
              key={type}
              type="button"
              onClick={() => setActive(type)}
              aria-pressed={active === type}
              className={`min-h-11 flex-1 rounded-lg border px-3 py-2 text-sm transition-colors ${
                active === type
                  ? "border-amber-500/50 bg-zinc-900/60 text-zinc-100"
                  : "border-zinc-800 text-zinc-400 hover:border-zinc-600"
              }`}
            >
              {ENTRY_EMOJI[type]} {ENTRY_LABELS[type]}
              {hasContent && <span className="ml-1 text-[11px] text-amber-400">●</span>}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="mt-6 h-40 animate-pulse rounded-2xl bg-zinc-900/40" />
      ) : active === "reflect" ? (
        <ReflectEditor
          key={`${date}:reflect`}
          date={date}
          rev={rev}
          initial={contentFor("reflect")}
          initialSummary={summaryFor("reflect")}
          onSaved={(content) => rememberEntry("reflect", content)}
          onSummarySaved={(summary) => rememberSummary("reflect", summary)}
        />
      ) : (
        <FreeEditor
          key={`${date}:${active}`}
          date={date}
          type={active}
          rev={rev}
          initial={contentFor(active)}
          initialSummary={summaryFor(active)}
          onSaved={(content) => rememberEntry(active, content)}
          onSummarySaved={(summary) => rememberSummary(active, summary)}
        />
      )}
    </main>
  );
}

// 反思：可增删问题模板，逐条回答 + 自由填写区，自动保存整块内容
function ReflectEditor({
  date,
  rev,
  initial,
  initialSummary,
  onSaved,
  onSummarySaved,
}: {
  date: string;
  /** 全局撤销后 +1：内容要换回库里的版本 */
  rev: number;
  initial: string;
  initialSummary: string;
  onSaved: (content: string) => void;
  onSummarySaved: (summary: string) => void;
}) {
  const [questions, setQuestions] = useState<ReflectQuestion[]>(REFLECT_QUESTIONS);
  const [answers, setAnswers] = useState<Record<string, string>>(() => parseAnswers(initial));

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

  // 内容变化就保存（400ms 内落库，连续打字也会周期性存），草稿兜底
  const content = useMemo(() => buildReflectContent(answers, questions), [answers, questions]);
  const { status, flush, adopt } = useAutoSave({
    date,
    type: "reflect",
    content,
    draftKey: `i:entry:draft:${date}:reflect`,
    onRestore: (draft) => setAnswers(parseAnswers(draft)),
    onSaved,
  });

  // 全局撤销还原了库里的内容：把编辑器换成库里的版本（问题模板也重拉），且不触发回写
  const revRef = useRef(rev);
  useEffect(() => {
    if (rev === revRef.current) return;
    revRef.current = rev;
    let alive = true;
    (async () => {
      let qs = questions;
      try {
        const r = await fetch("/api/reflect-questions");
        if (r.ok) {
          const d = await r.json();
          if (Array.isArray(d) && d.length) qs = d as ReflectQuestion[];
        }
      } catch {
        // 用当前问题列表兜底
      }
      if (!alive) return;
      const next = parseAnswers(initial);
      adopt(buildReflectContent(next, qs));
      setQuestions(qs);
      setAnswers(next);
    })();
    return () => {
      alive = false;
    };
  }, [rev, initial, questions, adopt]);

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
    "rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-sm text-zinc-100 outline-none placeholder:text-zinc-500 focus:border-zinc-600";
  const iconBtn =
    "flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-xs text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200";
  const addBtn =
    "inline-flex min-h-11 items-center justify-center rounded-lg border border-dashed border-zinc-700 px-3 text-xs text-zinc-400 transition-colors hover:border-zinc-500 hover:text-zinc-200";

  return (
    <div className="flex min-h-0 flex-1 flex-col space-y-4">
      <div className="shrink-0">
        <p className="text-xs text-zinc-500">
          反思 · 回答下面的问题（可增删），下面还有自由填写区，有改动就自动保存
        </p>
        <p role="status" aria-live="polite" className="min-h-4 text-xs">
          {status === "saving" && <span className="text-amber-400">保存中…</span>}
          {status === "saved" && <span className="text-green-400">已保存</span>}
          {status === "error" && <span className="text-red-400">保存失败，正在重试…</span>}
        </p>
      </div>

      {questions.map((q, i) => (
        <div key={q.key} className="shrink-0 rounded-2xl border border-zinc-800 bg-zinc-900/30 p-4">
          <div className="flex items-center gap-2">
            <input
              value={q.label}
              onChange={(e) => setQuestion(i, "label", e.target.value)}
              onBlur={() => {
                void persistQuestions(questions);
                void flush();
              }}
              placeholder="问题标题"
              aria-label={`问题 ${i + 1} 标题`}
              className={inputCls + " flex-1 font-semibold"}
            />
            <button
              type="button"
              onClick={() => delQuestion(i)}
              className={iconBtn}
              title="删除"
              aria-label={`删除第 ${i + 1} 个问题`}
            >
              删
            </button>
          </div>
          <input
            value={q.hint}
            onChange={(e) => setQuestion(i, "hint", e.target.value)}
            onBlur={() => {
              void persistQuestions(questions);
              void flush();
            }}
            placeholder="提示（可留空）"
            aria-label={`问题 ${i + 1} 提示`}
            className={inputCls + " mt-1.5 w-full text-xs text-zinc-400"}
          />
          <textarea
            value={answers[q.key] ?? ""}
            onChange={(e) => setAnswer(q.key, e.target.value)}
            onBlur={() => void flush()}
            placeholder="写你的回答…"
            aria-label={`问题 ${i + 1} 回答`}
            rows={3}
            className="mt-2 w-full resize-none rounded-lg border border-zinc-800 bg-zinc-950/40 p-3 text-sm text-zinc-100 placeholder-zinc-500 outline-none focus:border-zinc-500"
          />
        </div>
      ))}

      <button type="button" onClick={addQuestion} className={addBtn + " shrink-0"}>+ 加一个问题</button>

      {/* 自由填写区：无边框飞书式，直接打字，撑满剩余屏幕（问题多时也至少留一块大的） */}
      <div className="flex min-h-[40dvh] flex-1 flex-col pt-2">
        <div className="shrink-0">
          <p className="text-sm font-semibold text-zinc-200">自由填写</p>
          <p className="mb-1 text-[11px] text-zinc-500">不按问题走，想写什么写什么（支持 Markdown）</p>
        </div>
        <MarkdownEditor
          value={answers[FREE_KEY] ?? ""}
          onChange={(v) => setAnswer(FREE_KEY, v)}
          onBlur={() => void flush()}
          placeholder="自由记录今天的反思…"
          fill
          summarizeKind="reflect"
          summarizeDate={date}
          initialSummary={initialSummary}
          onSummarySaved={onSummarySaved}
        />
      </div>
    </div>
  );
}

// 把「问题答案 + 自由填写」拼回 daily_entries.content。
// 不在当前问题列表里的历史答案也原样保留，避免增删问题后把旧内容写丢。
function buildReflectContent(map: Record<string, string>, qs: ReflectQuestion[]): string {
  const blocks: string[] = [];
  const used = new Set<string>();
  for (const q of qs) {
    used.add(q.key);
    const v = (map[q.key] ?? "").trim();
    if (v) blocks.push(`【${q.label}】\n${v}`);
  }
  for (const [key, raw] of Object.entries(map)) {
    if (key === FREE_KEY || used.has(key)) continue;
    const v = (raw ?? "").trim();
    if (v) blocks.push(`【${key}】\n${v}`);
  }
  const free = (map[FREE_KEY] ?? "").trim();
  if (free) blocks.push(`【${FREE_KEY}】\n${free}`);
  return blocks.join("\n\n");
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
  rev,
  initial,
  initialSummary,
  onSaved,
  onSummarySaved,
}: {
  date: string;
  type: EntryType;
  /** 全局撤销后 +1：内容要换回库里的版本 */
  rev: number;
  initial: string;
  initialSummary: string;
  onSaved: (content: string) => void;
  onSummarySaved: (summary: string) => void;
}) {
  const [content, setContent] = useState(initial);
  const { status, flush, adopt } = useAutoSave({
    date,
    type,
    content,
    draftKey: `i:entry:draft:${date}:${type}`,
    onRestore: setContent,
    onSaved,
  });

  // 全局撤销还原了库里的内容：换成库里的版本，且不触发回写
  const revRef = useRef(rev);
  useEffect(() => {
    if (rev === revRef.current) return;
    revRef.current = rev;
    adopt(initial);
    setContent(initial);
  }, [rev, initial, adopt]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-2 flex shrink-0 items-center justify-between">
        <p className="text-xs text-zinc-500">
          {ENTRY_LABELS[type]} · 自由写（支持 Markdown），有改动就自动保存
        </p>
        <p role="status" aria-live="polite" className="min-h-4 shrink-0 text-xs">
          {status === "saving" && <span className="text-amber-400">保存中…</span>}
          {status === "saved" && <span className="text-green-400">已保存</span>}
          {status === "error" && <span className="text-red-400">保存失败，正在重试…</span>}
        </p>
      </div>
      <MarkdownEditor
        value={content}
        onChange={setContent}
        onBlur={() => void flush()}
        placeholder={
          type === "plan"
            ? "今天打算做什么？写下你的计划…（支持 # 标题、- 列表、**加粗** 等 Markdown）"
            : "有任何想法，随手写下来…（支持 Markdown）"
        }
        autoFocus
        fill
        summarizeKind={type}
        summarizeDate={date}
        initialSummary={initialSummary}
        onSummarySaved={onSummarySaved}
      />
    </div>
  );
}
