"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ENTRY_TYPES, ENTRY_LABELS, ENTRY_EMOJI, REFLECT_QUESTIONS, type DailyEntry, type EntryType } from "@/lib/entries";

// 日视图：三个 tab（规划/反思/想法），反思区固定问题模板，自动保存（800ms debounce）

export default function EntryDayView({ date }: { date: string }) {
  const [entries, setEntries] = useState<DailyEntry[]>([]);
  const [active, setActive] = useState<EntryType>("plan");
  const [loading, setLoading] = useState(true);

  const fetchEntries = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`/api/entries?from=${date}&to=${date}`);
      if (r.ok) {
        const data = await r.json();
        setEntries(data.entries ?? []);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    fetchEntries();
  }, [fetchEntries]);

  const contentFor = (type: EntryType): string =>
    entries.find((e) => e.type === type)?.content ?? "";

  return (
    <main className="w-full px-4 pb-16 pt-4 sm:px-6">
      {/* tab 切换 */}
      <div className="mb-4 flex gap-2">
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
        <FreeEditor date={date} type={active} initial={contentFor(active)} />
      )}
    </main>
  );
}

// 反思：固定问题模板，逐条回答，自动保存整块内容
function ReflectEditor({ date, initial }: { date: string; initial: string }) {
  const [answers, setAnswers] = useState<Record<string, string>>(() => {
    // 从已有内容解析回各题答案（按 "【label】\n内容" 分块）
    const map: Record<string, string> = {};
    if (initial) {
      const blocks = initial.split(/(?=【[^】]+】)/);
      for (const b of blocks) {
        const m = /^【([^】]+)】\n?([\s\S]*)$/.exec(b);
        if (m) {
          const key = REFLECT_QUESTIONS.find((q) => q.label === m[1])?.key;
          if (key) map[key] = m[2].trim();
        }
      }
    }
    return map;
  });
  const [saving, setSaving] = useState<"idle" | "saving" | "saved">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const answersRef = useRef(answers);
  answersRef.current = answers;

  const save = useCallback(async (map: Record<string, string>) => {
    setSaving("saving");
    // 拼成 "【label】\n内容\n\n" 格式存回 content
    const content = REFLECT_QUESTIONS.map((q) => `【${q.label}】\n${(map[q.key] ?? "").trim()}`)
      .filter((s) => !s.endsWith("】\n"))
      .join("\n\n");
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
  }, [date]);

  const onChange = (key: string, val: string) => {
    const next = { ...answersRef.current, [key]: val };
    setAnswers(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => save(next), 800);
  };

  return (
    <div className="space-y-4">
      <p className="text-xs text-zinc-500">
        反思 · 回答下面的问题，停顿即自动保存
        {saving === "saving" && <span className="ml-2 text-amber-400">保存中…</span>}
        {saving === "saved" && <span className="ml-2 text-green-400">已保存</span>}
      </p>
      {REFLECT_QUESTIONS.map((q) => (
        <div key={q.key} className="rounded-2xl border border-zinc-800 bg-zinc-900/30 p-4">
          <p className="mb-1 text-sm font-semibold">{q.label}</p>
          <p className="mb-2 text-[11px] text-zinc-500">{q.hint}</p>
          <textarea
            value={answers[q.key] ?? ""}
            onChange={(e) => onChange(q.key, e.target.value)}
            placeholder="写你的回答…"
            rows={3}
            className="w-full resize-none rounded-lg border border-zinc-800 bg-zinc-950/40 p-3 text-sm text-zinc-100 placeholder-zinc-600 outline-none focus:border-zinc-600"
          />
        </div>
      ))}
    </div>
  );
}

// 规划/想法：自由写，自动保存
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
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const contentRef = useRef(content);
  contentRef.current = content;

  const save = useCallback(async (val: string) => {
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
  }, [date, type]);

  const onChange = (val: string) => {
    setContent(val);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => save(val), 800);
  };

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs text-zinc-500">
          {ENTRY_LABELS[type]} · 自由写，停顿即自动保存
        </p>
        <p className="text-xs">
          {saving === "saving" && <span className="text-amber-400">保存中…</span>}
          {saving === "saved" && <span className="text-green-400">已保存</span>}
        </p>
      </div>
      <textarea
        value={content}
        onChange={(e) => onChange(e.target.value)}
        placeholder={
          type === "plan"
            ? "今天打算做什么？写下你的计划…"
            : "有任何想法，随手写下来…"
        }
        autoFocus
        className="min-h-[50dvh] w-full resize-none rounded-2xl border border-zinc-800 bg-zinc-900/30 p-4 text-base leading-7 text-zinc-100 placeholder-zinc-600 outline-none focus:border-zinc-600"
      />
    </div>
  );
}
