"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import BackButton from "@/app/_components/ui/BackButton";
import type { Action, Identity, IdentityNote, ProfileGroup } from "@/lib/identity";
import { IDENTITY_DEFAULT } from "@/lib/identity";
import { UNDO_EVENT } from "@/lib/undoClient";
import DailyGoals from "./DailyGoals";
import CardsSection from "./CardsSection";

// 终版卡 · 我
// 结构：身份宣言 → 想成为 / 不想成为 / 为什么 / 该做什么 / 不该做什么 / 规则 / 金句 / 打卡 / 四问 / 每日目标
// 默认是只读的「阅读态」（苹果风格），点右上角「编辑」才进入编辑态，保存整份 POST /api/identity。

const NAV = [
  { id: "become", label: "想成为" },
  { id: "not-become", label: "不想成为" },
  { id: "why", label: "为什么" },
  { id: "do", label: "该做什么" },
  { id: "dont", label: "不该做什么" },
  { id: "rules", label: "规则" },
  { id: "quotes", label: "金句" },
  { id: "checkin", label: "打卡" },
  { id: "questions", label: "每日四问" },
  { id: "goals", label: "每日目标" },
  { id: "cards", label: "思想卡片" },
];

const inputCls =
  "h-10 w-full rounded-xl border border-white/10 bg-white/[0.05] px-3 text-[14px] text-zinc-100 outline-none backdrop-blur-xl transition-colors placeholder:text-zinc-500 focus:border-[#5b8cff]";
const areaCls =
  "w-full rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2 text-[14px] leading-6 text-zinc-100 outline-none backdrop-blur-xl transition-colors placeholder:text-zinc-500 focus:border-[#5b8cff] resize-none";
const addBtn =
  "inline-flex min-h-10 items-center rounded-full border border-dashed border-white/20 px-4 py-1.5 text-[13px] text-zinc-300 transition-colors hover:border-white/40 hover:text-zinc-100";
const delBtn =
  "inline-flex h-10 min-w-10 shrink-0 items-center justify-center rounded-full px-2.5 text-[13px] text-zinc-400 transition-colors hover:bg-white/10 hover:text-zinc-100";

function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
}

/* ── 只读块 ───────────────────────────────────────────── */

function Section({
  id,
  no,
  title,
  sub,
  children,
}: {
  id: string;
  no: string;
  title: string;
  sub?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      // 手机端每个身份维度是一张占满内容宽的横滑模块（px-5 左右各 20px → 100vw-2.5rem），
      // snap-start 把它完整吸附到左边；≥sm 恢复原来的纵向堆叠与自动宽度。
      className="glass glass-sheen w-[calc(100vw-2.5rem)] shrink-0 snap-start scroll-mt-20 rounded-[26px] p-6 sm:w-auto sm:p-8"
    >
      <div className="mb-5 flex items-baseline gap-3">
        <span className="w-5 shrink-0 text-[11px] font-semibold tabular-nums text-zinc-500">
          {no}
        </span>
        <div>
          <h2 className="text-[21px] font-semibold tracking-tight text-white">{title}</h2>
          {sub ? <p className="mt-0.5 text-[12px] text-zinc-500">{sub}</p> : null}
        </div>
      </div>
      {children}
    </section>
  );
}

function SubHead({ children }: { children: ReactNode }) {
  return (
    <h3 className="mb-2.5 mt-7 text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500 first:mt-0">
      {children}
    </h3>
  );
}

/* ── 编辑块 ───────────────────────────────────────────── */

function StringListEditor({
  items,
  onChange,
  placeholder = "写一条…",
  variant = "chip",
}: {
  items: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  /** chip：短语词条（胶囊，回车添加）；line：长句（单行输入框逐条） */
  variant?: "chip" | "line";
}) {
  const [draft, setDraft] = useState("");
  const commit = () => {
    const v = draft.trim();
    if (!v) return;
    onChange([...items, v]);
    setDraft("");
  };

  if (variant === "line") {
    return (
      <div className="space-y-2">
        {items.map((s, i) => (
          <div key={i} className="flex items-center gap-2">
            <input
              value={s}
              placeholder={placeholder}
              onChange={(e) => {
                const a = items.slice();
                a[i] = e.target.value;
                onChange(a);
              }}
              className={inputCls}
            />
            <button
              type="button"
              onClick={() => onChange(items.filter((_, j) => j !== i))}
              className={delBtn}
              title="删除"
              aria-label="删除这一条"
            >
              ×
            </button>
          </div>
        ))}
        <button type="button" onClick={() => onChange([...items, ""])} className={addBtn}>
          + 添加一条
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {items.map((s, i) => (
        <span
          key={i}
          className="inline-flex h-9 max-w-full items-center gap-1 rounded-full border border-white/10 bg-white/[0.06] pl-3.5 pr-1.5"
        >
          <span className="min-w-0 truncate text-[14px] text-zinc-100">{s}</span>
          <button
            type="button"
            onClick={() => onChange(items.filter((_, j) => j !== i))}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[13px] text-zinc-500 transition-colors hover:bg-white/10 hover:text-zinc-100"
            title="删除"
            aria-label={`删除 ${s}`}
          >
            ×
          </button>
        </span>
      ))}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
        }}
        onBlur={commit}
        placeholder={placeholder + "，回车添加"}
        aria-label={placeholder}
        className="h-9 w-44 rounded-full border border-dashed border-white/20 bg-transparent px-3.5 text-[14px] text-zinc-100 outline-none transition-colors placeholder:text-zinc-500 focus:border-solid focus:border-[#5b8cff]"
      />
    </div>
  );
}

function ProfileEditor({
  profile,
  onChange,
}: {
  profile: ProfileGroup[];
  onChange: (p: ProfileGroup[]) => void;
}) {
  const setGroup = (gi: number, v: string) => {
    const p = profile.slice();
    p[gi] = { ...p[gi], group: v };
    onChange(p);
  };
  const setTags = (gi: number, tags: string[]) => {
    const p = profile.slice();
    p[gi] = { ...p[gi], tags };
    onChange(p);
  };
  return (
    <div className="space-y-4">
      {profile.map((g, gi) => (
        <div key={gi} className="rounded-2xl border border-white/10 p-3.5">
          <div className="flex items-center gap-2">
            <input
              value={g.group}
              onChange={(e) => setGroup(gi, e.target.value)}
              placeholder="分组名"
              className={inputCls + " w-44 shrink-0 font-medium"}
            />
            <button
              onClick={() => onChange(profile.filter((_, j) => j !== gi))}
              className={delBtn}
              title="删除分组"
            >
              删除分组
            </button>
          </div>
          <div className="mt-2">
            <StringListEditor
              items={g.tags}
              onChange={(tags) => setTags(gi, tags)}
              placeholder="标签"
            />
          </div>
        </div>
      ))}
      <button
        onClick={() => onChange([...profile, { group: "", tags: [] }])}
        className={addBtn}
      >
        + 添加分组
      </button>
    </div>
  );
}

function ActionsEditor({
  actions,
  onChange,
}: {
  actions: Action[];
  onChange: (a: Action[]) => void;
}) {
  return (
    <div className="space-y-3">
      {actions.map((a, i) => (
        <div key={i} className="rounded-2xl border border-white/10 p-3.5">
          <div className="flex items-center gap-2">
            <input
              value={a.goal}
              onChange={(e) => {
                const arr = actions.slice();
                arr[i] = { ...arr[i], goal: e.target.value };
                onChange(arr);
              }}
              placeholder="目标（雅思 8 分 / 自媒体…）"
              className={inputCls + " font-medium"}
            />
            <button
              onClick={() => onChange(actions.filter((_, j) => j !== i))}
              className={delBtn}
              title="删除"
            >
              ×
            </button>
          </div>
          <textarea
            value={a.action}
            rows={3}
            onChange={(e) => {
              const arr = actions.slice();
              arr[i] = { ...arr[i], action: e.target.value };
              onChange(arr);
            }}
            placeholder="为此要做什么…"
            className={areaCls + " mt-2"}
          />
        </div>
      ))}
      <button onClick={() => onChange([...actions, { goal: "", action: "" }])} className={addBtn}>
        + 添加事项
      </button>
    </div>
  );
}

function NotesEditor({
  notes,
  onChange,
}: {
  notes: IdentityNote[];
  onChange: (n: IdentityNote[]) => void;
}) {
  const set = (i: number, patch: Partial<IdentityNote>) => {
    const a = notes.slice();
    a[i] = { ...a[i], ...patch };
    onChange(a);
  };
  return (
    <div className="space-y-4">
      {notes.map((n, i) => (
        <div key={i} className="rounded-2xl border border-white/10 p-3.5">
          <div className="flex items-center gap-2">
            <input
              value={n.title}
              onChange={(e) => set(i, { title: e.target.value })}
              placeholder="标题"
              className={inputCls + " font-medium"}
            />
            <button
              onClick={() => onChange(notes.filter((_, j) => j !== i))}
              className={delBtn}
              title="删除"
            >
              ×
            </button>
          </div>
          <textarea
            value={n.text}
            rows={4}
            onChange={(e) => set(i, { text: e.target.value })}
            placeholder="内容…"
            className={areaCls + " mt-2"}
          />
        </div>
      ))}
      <button onClick={() => onChange([...notes, { title: "", text: "" }])} className={addBtn}>
        + 添加规则
      </button>
    </div>
  );
}

/* ── 今日打卡 ─────────────────────────────────────────── */

function Checklist({ items }: { items: string[] }) {
  const [date, setDate] = useState("");
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const [err, setErr] = useState("");

  useEffect(() => {
    setDate(todayStr());
  }, []);

  useEffect(() => {
    if (!date) return;
    let alive = true;
    fetch(`/api/check-items?date=${date}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: { item: string; checked: number }[]) => {
        if (!alive) return;
        const m: Record<string, boolean> = {};
        for (const r of rows) if (r.item.startsWith("card:")) m[r.item] = !!r.checked;
        setChecks(m);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [date]);

  async function toggle(it: string) {
    if (!date) return;
    const key = `card:${it}`;
    const prev = !!checks[key];
    const next = !prev;
    setChecks((m) => ({ ...m, [key]: next }));
    setErr("");
    try {
      const r = await fetch("/api/check-items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, item: key, checked: next }),
      });
      if (!r.ok) throw new Error();
    } catch {
      // 没存上就退回原状态并提示，避免「看着打勾了，刷新又没了」
      setChecks((m) => ({ ...m, [key]: prev }));
      setErr("打卡没保存上，请检查网络后重试");
    }
  }

  return (
    <>
      {err && (
        <p
          role="alert"
          className="mb-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300"
        >
          {err}
        </p>
      )}
      <ul className="grid gap-2 sm:grid-cols-2">
      {items.map((it) => {
        const on = !!checks[`card:${it}`];
        return (
          <li key={it}>
            <button
              type="button"
              onClick={() => toggle(it)}
              disabled={!date}
              aria-pressed={on}
              className={`flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left text-[14px] transition-colors ${
                on
                  ? "border-[#30d158]/40 bg-[#30d158]/10 text-zinc-100"
                  : "border-white/10 bg-white/[0.03] text-zinc-300 hover:border-white/20"
              }`}
            >
              <span
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] ${
                  on ? "border-[#30d158] bg-[#30d158] text-black" : "border-zinc-500"
                }`}
              >
                {on ? "✓" : ""}
              </span>
              {it}
            </button>
          </li>
        );
      })}
      </ul>
    </>
  );
}

/* ── 主组件 ───────────────────────────────────────────── */

type ListKey =
  | "traits"
  | "antiProfile"
  | "motives"
  | "dailyMusts"
  | "weeklyMusts"
  | "reminders"
  | "bans"
  | "quotes"
  | "dailyQuestions"
  | "checklist";

export default function IdentityView() {
  const [data, setData] = useState<Identity>(IDENTITY_DEFAULT);
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveErr, setSaveErr] = useState("");
  const [snapshot, setSnapshot] = useState<Identity | null>(null);

  /** 手机横滑的当前模块指示：只读 scrollLeft 算下标，绝不写 scrollLeft（会打断惯性吸附） */
  const mainRef = useRef<HTMLElement>(null);
  const [moduleIdx, setModuleIdx] = useState(0);

  /** 点顶部的模块标签直接滑到对应那一屏（不用手动连滑 10 次） */
  const jumpTo = (i: number) => {
    const el = mainRef.current;
    if (!el) return;
    const secs = el.querySelectorAll<HTMLElement>(":scope > section");
    const target = secs[i];
    if (!target) return;
    const delta = target.getBoundingClientRect().left - el.getBoundingClientRect().left;
    el.scrollTo({ left: el.scrollLeft + delta, behavior: "smooth" });
    setModuleIdx(i);
  };

  useEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (window.matchMedia("(min-width: 640px)").matches) return;
        const first = el.querySelector<HTMLElement>(":scope > section");
        if (!first) return;
        const step = first.getBoundingClientRect().width + 16; // gap-4
        if (step <= 0) return;
        const i = Math.max(0, Math.min(NAV.length - 1, Math.round(el.scrollLeft / step)));
        setModuleIdx((prev) => (prev === i ? prev : i));
      });
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);

  const load = useCallback(() => {
    fetch("/api/identity")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setData({ ...IDENTITY_DEFAULT, ...d } as Identity);
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // 全局撤销后重新拉身份层（有未保存的本地改动时不覆盖）
  useEffect(() => {
    if (dirty) return;
    const onUndo = () => load();
    window.addEventListener(UNDO_EVENT, onUndo);
    return () => window.removeEventListener(UNDO_EVENT, onUndo);
  }, [dirty, load]);

  const update = useCallback((fn: (d: Identity) => Identity) => {
    setData((prev) => fn(prev));
    setDirty(true);
  }, []);

  function setList(key: ListKey, v: string[]) {
    update((d) => ({ ...d, [key]: v }) as Identity);
  }

  function startEdit() {
    setSnapshot(data);
    setEditing(true);
    setDirty(false);
    setSaveErr("");
  }

  function cancelEdit() {
    if (snapshot) setData(snapshot);
    setEditing(false);
    setDirty(false);
    setSaveErr("");
  }

  async function save() {
    if (saving) return;
    setSaving(true);
    setSaveErr("");
    try {
      const payload: Identity = { ...data, updatedAt: todayStr() };
      const r = await fetch("/api/identity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!r.ok) {
        const j = (await r.json().catch(() => null)) as { error?: string } | null;
        setSaveErr(j?.error || "保存失败，请重试");
        return;
      }
      setData(payload);
      setEditing(false);
      setDirty(false);
      setSaved(true);
      setTimeout(() => setSaved(false), 2200);
    } catch {
      // 断网 / 请求被中断：留在编辑态，提示重试，不丢本地编辑内容
      setSaveErr("网络错误，保存失败，请重试");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="relative min-h-[100dvh] bg-transparent text-zinc-100"
      style={{
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Helvetica Neue", "PingFang SC", sans-serif',
      }}
    >
      {saveErr && (
        <div className="mx-auto mt-3 max-w-6xl px-5">
          <p
            role="alert"
            className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-[13px] text-red-300"
          >
            {saveErr}
          </p>
        </div>
      )}

      {/* 桌面返回：贴屏幕最左上（手机有底部导航，不显示）；原来在顶栏里，顶栏删了挪到这 */}
      <div className="absolute left-2 top-1.5 z-20 hidden sm:block">
        <BackButton />
      </div>

      {/* Hero */}
      <div className="relative overflow-hidden">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-[420px]"
          style={{
            background:
              "radial-gradient(58% 62% at 50% 0%, rgba(91,140,255,0.24), transparent 72%)",
          }}
        />
        <div className="relative mx-auto max-w-6xl px-5 pb-10 pt-8 sm:pb-14 sm:pt-16">
          {/* 原顶栏已删（和 Hero 大字「我」重复）：终版卡眉标 + 铅笔编辑/保存 都在这一行 */}
          <div className="mb-2 flex min-h-11 items-center gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-zinc-500">
              终版卡 · FINAL
            </p>
            {!editing && loaded && (
              <span className="hidden text-[12px] text-zinc-600 sm:inline">
                定稿 {data.updatedAt}
              </span>
            )}
            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              {saved && (
                <span role="status" aria-live="polite" className="text-[12px] text-[#30d158]">
                  已保存 ✓
                </span>
              )}
              {editing ? (
                <>
                  <button
                    type="button"
                    onClick={cancelEdit}
                    className="inline-flex min-h-11 items-center rounded-full px-3.5 text-[13px] text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={save}
                    disabled={saving}
                    aria-busy={saving}
                    className="glass-pill glass-pill--primary glass-pill--sm"
                  >
                    {saving ? "保存中…" : "保存"}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={startEdit}
                  aria-label="编辑"
                  title="编辑"
                  className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
                >
                  {/* lucide pencil */}
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" />
                    <path d="m15 5 4 4" />
                  </svg>
                </button>
              )}
            </div>
          </div>
          <h1 className="glass-title mt-1 text-[54px] font-semibold leading-none tracking-[-0.045em] text-white sm:text-[76px]">
            我
          </h1>
          {editing ? (
            <textarea
              value={data.statement}
              rows={3}
              onChange={(e) => update((d) => ({ ...d, statement: e.target.value }))}
              className={areaCls + " mt-8 max-w-3xl text-[17px] leading-7"}
            />
          ) : (
            <p className="mt-7 max-w-3xl text-[21px] font-medium leading-[1.5] tracking-tight text-zinc-100 sm:text-[27px]">
              {data.statement}
            </p>
          )}
          {editing ? (
            <div className="mt-5 max-w-3xl">
              <StringListEditor
                items={data.traits}
                onChange={(v) => setList("traits", v)}
                placeholder="关键词"
              />
            </div>
          ) : (
            <div className="mt-6 flex flex-wrap gap-2">
              {data.traits.map((t, i) => (
                <span
                  key={i}
                  className="rounded-full border border-white/10 bg-white/[0.05] px-3.5 py-1.5 text-[13px] text-zinc-200"
                >
                  {t}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 手机横滑：顶部一行可点模块标签，点哪个滑到哪个；桌面竖排有左侧目录，不需要 */}
      <div className="mx-auto max-w-6xl px-5 sm:hidden">
        <div className="-mx-5 flex gap-1.5 overflow-x-auto px-5 pb-3">
          {NAV.map((n, i) => (
            <button
              key={n.id}
              type="button"
              onClick={() => jumpTo(i)}
              aria-current={i === moduleIdx ? "true" : undefined}
              className={`flex min-h-9 shrink-0 items-center gap-1 rounded-full px-3 text-[12px] transition-colors ${
                i === moduleIdx
                  ? "bg-[#5b8cff]/20 font-medium text-[#8fb4ff]"
                  : "bg-white/[0.06] text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <span className="tabular-nums opacity-70">{String(i + 1).padStart(2, "0")}</span>
              {n.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mx-auto grid max-w-6xl gap-8 px-5 pb-32 lg:grid-cols-[150px_minmax(0,1fr)] lg:pb-24">
        {/* 目录（桌面） */}
        <aside className="hidden lg:block">
          <nav className="sticky top-20 space-y-0.5 text-[13px]">
            {NAV.map((n) => (
              <a
                key={n.id}
                href={`#${n.id}`}
                className="block rounded-lg px-2.5 py-1.5 text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-200"
              >
                {n.label}
              </a>
            ))}
          </nav>
        </aside>

        <main
          ref={mainRef}
          // 手机：11 个身份维度横向排列、按模块吸附；≥sm 恢复原来的纵向堆叠与目录锚点
          className="flex min-w-0 snap-x snap-mandatory gap-4 overflow-x-auto pb-4 sm:block sm:snap-none sm:space-y-5 sm:overflow-visible sm:pb-0"
        >
          {/* 01 想成为 */}
          <Section id="become" no="01" title="我想成为什么样的人" sub="身份画像：身体 · 技能 · 性格 · 目标">
            {editing ? (
              <ProfileEditor
                profile={data.profile}
                onChange={(profile) => update((d) => ({ ...d, profile }))}
              />
            ) : (
              <div className="space-y-5">
                {data.profile.map((g, gi) => (
                  <div key={gi} className="sm:flex sm:gap-6">
                    <div className="mb-2 w-24 shrink-0 text-[12px] tracking-wider text-zinc-500 sm:mb-0 sm:pt-1.5">
                      {g.group}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {g.tags.map((t, ti) => (
                        <span
                          key={ti}
                          className="rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-[13px] text-zinc-200"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Section>

          {/* 02 不想成为 */}
          <Section id="not-become" no="02" title="我不想成为什么样的人" sub="反面清单 · 用来识别自己正在变成谁">
            {editing ? (
              <StringListEditor
                items={data.antiProfile}
                onChange={(v) => setList("antiProfile", v)}
                placeholder="不想成为的人"
              />
            ) : (
              <div className="flex flex-wrap gap-2">
                {data.antiProfile.map((t, i) => (
                  <span
                    key={i}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#ff453a]/20 bg-[#ff453a]/[0.08] px-3 py-1.5 text-[13px] text-zinc-200"
                  >
                    <span className="text-[#ff6961]">✕</span>
                    {t}
                  </span>
                ))}
              </div>
            )}
          </Section>

          {/* 03 为什么 */}
          <Section id="why" no="03" title="我为什么想成为这样的人" sub="动机 · 想放弃的时候看这里">
            {editing ? (
              <StringListEditor
                items={data.motives}
                onChange={(v) => setList("motives", v)}
                placeholder="动机"
                variant="line"
              />
            ) : (
              <ol className="space-y-2.5">
                {data.motives.map((m, i) => (
                  <li key={i} className="flex gap-3 text-[15px] leading-7 text-zinc-300">
                    <span className="w-5 shrink-0 text-right text-[13px] tabular-nums text-zinc-500">
                      {i + 1}
                    </span>
                    <span>{m}</span>
                  </li>
                ))}
              </ol>
            )}
          </Section>

          {/* 04 该做什么 */}
          <Section id="do" no="04" title="我该做什么" sub="终版卡：每天 · 每周 · 长期">
            {editing ? (
              <>
                <SubHead>每天必做（保底）</SubHead>
                <StringListEditor
                  items={data.dailyMusts}
                  onChange={(v) => setList("dailyMusts", v)}
                  placeholder="每天必做"
                />
                <SubHead>每周</SubHead>
                <StringListEditor
                  items={data.weeklyMusts}
                  onChange={(v) => setList("weeklyMusts", v)}
                  placeholder="每周"
                />
                <SubHead>提醒</SubHead>
                <StringListEditor
                  items={data.reminders}
                  onChange={(v) => setList("reminders", v)}
                  placeholder="提醒"
                />
                <SubHead>长期目标 → 行动</SubHead>
                <ActionsEditor
                  actions={data.actions}
                  onChange={(actions) => update((d) => ({ ...d, actions }))}
                />
              </>
            ) : (
              <>
                <SubHead>每天必做 · 保底</SubHead>
                <ol>
                  {data.dailyMusts.map((m, i) => (
                    <li
                      key={i}
                      className="flex gap-3 border-b border-white/[0.05] py-2.5 text-[15px] leading-7 text-zinc-200 last:border-0"
                    >
                      <span className="w-5 shrink-0 text-right text-[13px] tabular-nums text-zinc-500">
                        {i + 1}
                      </span>
                      <span>{m}</span>
                    </li>
                  ))}
                </ol>
                <SubHead>每周</SubHead>
                <ul className="space-y-1.5">
                  {data.weeklyMusts.map((m, i) => (
                    <li key={i} className="flex gap-3 text-[15px] leading-7 text-zinc-300">
                      <span className="text-zinc-500">·</span>
                      <span>{m}</span>
                    </li>
                  ))}
                </ul>
                <SubHead>提醒</SubHead>
                <ul className="space-y-1.5">
                  {data.reminders.map((r, i) => (
                    <li
                      key={i}
                      className="rounded-2xl bg-[#5b8cff]/[0.12] px-4 py-2.5 text-[14px] leading-6 text-[#8fb4ff]"
                    >
                      {r}
                    </li>
                  ))}
                </ul>
                <SubHead>长期目标 → 行动</SubHead>
                <div className="grid gap-3 sm:grid-cols-2">
                  {data.actions.map((a, i) => (
                    <div
                      key={i}
                      className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4"
                    >
                      <div className="text-[14px] font-semibold text-white">{a.goal}</div>
                      <p className="mt-1.5 text-[13px] leading-6 text-zinc-400">{a.action}</p>
                    </div>
                  ))}
                </div>
              </>
            )}
          </Section>

          {/* 05 不该做什么 */}
          <Section id="dont" no="05" title="我不该做什么" sub="禁令清单">
            {editing ? (
              <StringListEditor
                items={data.bans}
                onChange={(v) => setList("bans", v)}
                placeholder="禁令"
              />
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {data.bans.map((b, i) => (
                  <li
                    key={i}
                    className="flex items-start gap-2.5 rounded-2xl bg-white/[0.03] px-3.5 py-2.5 text-[13px] leading-6 text-zinc-300"
                  >
                    <span className="mt-0.5 text-[#ff6961]">−</span>
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          {/* 06 规则备忘 */}
          <Section id="rules" no="06" title="规则备忘" sub="Decision rules · 用规则代替感觉">
            {editing ? (
              <NotesEditor
                notes={data.notes}
                onChange={(notes) => update((d) => ({ ...d, notes }))}
              />
            ) : (
              <div className="space-y-5">
                {data.notes.map((n, i) => (
                  <div
                    key={i}
                    className="border-t border-white/[0.07] pt-5 first:border-0 first:pt-0"
                  >
                    <h3 className="text-[13px] font-semibold text-[#5b8cff]">{n.title}</h3>
                    <p className="mt-1.5 text-[14px] leading-7 text-zinc-300">{n.text}</p>
                  </div>
                ))}
              </div>
            )}
          </Section>

          {/* 07 金句 */}
          <Section id="quotes" no="07" title="金句 · 六次提醒" sub="醒后 · 学习前 · 早餐 · 中餐 · 晚餐 · 睡前，看一遍念一遍">
            {editing ? (
              <StringListEditor
                items={data.quotes}
                onChange={(v) => setList("quotes", v)}
                placeholder="金句"
                variant="line"
              />
            ) : (
              <ul className="divide-y divide-white/[0.07]">
                {data.quotes.map((q, i) => (
                  <li key={i} className="flex gap-4 py-3">
                    <span className="w-6 shrink-0 pt-0.5 text-[12px] tabular-nums text-zinc-500">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <span className="text-[16px] leading-7 text-zinc-100">{q}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          {/* 08 打卡 */}
          <Section id="checkin" no="08" title="打卡 5 项" sub="做完点一下 · 记录在今天">
            <Checklist items={data.checklist} />
          </Section>

          {/* 09 每日四问 */}
          <Section id="questions" no="09" title="每日四问">
            {editing ? (
              <StringListEditor
                items={data.dailyQuestions}
                onChange={(v) => setList("dailyQuestions", v)}
                placeholder="每日问题"
                variant="line"
              />
            ) : (
              <ol className="grid gap-2 sm:grid-cols-2">
                {data.dailyQuestions.map((q, i) => (
                  <li
                    key={i}
                    className="flex gap-3 rounded-2xl bg-white/[0.03] px-4 py-3 text-[14px] leading-6 text-zinc-300"
                  >
                    <span className="text-zinc-500">{i + 1}.</span>
                    {q}
                  </li>
                ))}
              </ol>
            )}
          </Section>

          {/* 10 每日目标 */}
          <Section id="goals" no="10" title="每日目标" sub="身份层落到今天：每天要做的行为、长期要建的能力">
            <DailyGoals />
          </Section>
          {/* 11 思想卡片（原 /cards.html 内容并入，只读） */}
          <Section id="cards" no="11" title="思想卡片" sub="反思 · 规则 · 思想 · 一句话，与旧卡片库同源">
            <CardsSection />
          </Section>
        </main>
      </div>
    </div>
  );
}
