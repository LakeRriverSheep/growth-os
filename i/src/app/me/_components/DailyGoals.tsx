"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BEHAVIORS,
  COMPETENCE,
  type BehaviorItem,
  type CompetenceGroup,
  type CompetenceItem,
} from "@/lib/dailyGoals";
import { UNDO_EVENT } from "@/lib/undoClient";

// 今日提醒：① 厉害的人每天会做的事（每天重置）② 认知·见识·能力（长期建档）
// 两类清单均可手动增删，整份存 /api/lists；勾选状态分别存 check_items / me_flags

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
}

function newKey(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}`;
}

const iconBtn =
  "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200";
const addBtn =
  "inline-flex min-h-10 items-center rounded-lg border border-dashed border-zinc-700 px-4 py-2 text-[13px] text-zinc-300 transition-colors hover:border-zinc-500 hover:text-zinc-100";

// 一条可勾选 + 可编辑 + 可删除的条目（文字即输入框，点左边圆圈勾选）
function ItemRow({
  on,
  label,
  desc,
  descPlaceholder,
  onToggle,
  onLabel,
  onDesc,
  onDelete,
}: {
  on: boolean;
  label: string;
  desc: string;
  descPlaceholder: string;
  onToggle: () => void;
  onLabel: (v: string) => void;
  onDesc: (v: string) => void;
  onDelete: () => void;
}) {
  return (
    <div
      className={`group flex w-full items-start gap-1.5 rounded-xl border px-2.5 py-2.5 transition-colors ${
        on ? "border-zinc-700 bg-zinc-900" : "border-zinc-800 hover:border-zinc-600"
      }`}
    >
      {/* 视觉圆点 20px，命中区 44×44（负外边距不把行撑高） */}
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={on}
        aria-label={on ? `取消勾选：${label || "这一条"}` : `勾选：${label || "这一条"}`}
        title="勾选 / 取消"
        className="-my-1.5 -ml-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-zinc-800/70"
      >
        <span
          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
            on ? "border-zinc-100 bg-zinc-100" : "border-zinc-500"
          }`}
        >
          {on && <span className="h-2 w-2 rounded-full bg-zinc-900" />}
        </span>
      </button>
      <div className="min-w-0 flex-1">
        <input
          value={label}
          onChange={(e) => onLabel(e.target.value)}
          placeholder="写这条要做什么…"
          aria-label="内容"
          className={`w-full bg-transparent text-sm outline-none placeholder:text-zinc-500 ${
            on ? "text-zinc-500 line-through" : "text-zinc-200"
          }`}
        />
        <input
          value={desc}
          onChange={(e) => onDesc(e.target.value)}
          placeholder={descPlaceholder}
          aria-label="说明（可留空）"
          className="mt-0.5 w-full bg-transparent text-[11px] leading-5 text-zinc-500 outline-none placeholder:text-zinc-500"
        />
      </div>
      {/* 触屏常显；桌面悬停或键盘聚焦到这一行时露出 */}
      <button
        type="button"
        onClick={onDelete}
        aria-label="删除这一条"
        title="删除"
        className="-my-1.5 -mr-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-lg leading-none text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-red-400 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
      >
        ×
      </button>
    </div>
  );
}

export default function DailyGoals() {
  const [date] = useState(todayIso);
  const [behaviors, setBehaviors] = useState<BehaviorItem[]>(BEHAVIORS);
  const [competence, setCompetence] = useState<CompetenceGroup[]>(COMPETENCE);
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const [flags, setFlags] = useState<Record<string, boolean>>({});
  const [listStatus, setListStatus] = useState<"idle" | "saving" | "error">("idle");
  const [notice, setNotice] = useState("");

  /** 清单持久化：内容变化后 500ms 防抖落库，失败 2s 自动重试并提示 */
  const snap = useMemo(() => JSON.stringify({ behaviors, competence }), [behaviors, competence]);
  const snapRef = useRef(snap);
  useEffect(() => {
    snapRef.current = snap;
  }, [snap]);
  const readyRef = useRef(false);
  const savedSnapRef = useRef("");
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const flashNotice = useCallback((text: string) => {
    setNotice(text);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(""), 4000);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
      if (retryTimer.current) clearTimeout(retryTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!readyRef.current) return;
    if (snap === savedSnapRef.current) return;
    let cancelled = false;
    const send = async () => {
      if (cancelled) return;
      setListStatus("saving");
      try {
        const r = await fetch("/api/lists", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: snap,
        });
        if (!r.ok) throw new Error();
        if (cancelled) return;
        savedSnapRef.current = snap;
        setListStatus("idle");
      } catch {
        if (cancelled) return;
        setListStatus("error");
        retryTimer.current = setTimeout(() => {
          if (!cancelled) setRetryTick((t) => t + 1);
        }, 2000);
      }
    };
    const timer = setTimeout(() => void send(), retryTick ? 0 : 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (retryTimer.current) {
        clearTimeout(retryTimer.current);
        retryTimer.current = null;
      }
    };
  }, [snap, retryTick]);

  const load = useCallback(() => {
    (async () => {
      try {
        const r = await fetch("/api/lists");
        if (!r.ok) return;
        const d = (await r.json()) as {
          behaviors?: BehaviorItem[];
          competence?: CompetenceGroup[];
        } | null;
        if (d) {
          const b = d.behaviors ?? BEHAVIORS;
          const c = d.competence ?? COMPETENCE;
          savedSnapRef.current = JSON.stringify({ behaviors: b, competence: c });
          setBehaviors(b);
          setCompetence(c);
        }
      } catch {
        /* 离线：保留当前清单 */
      } finally {
        if (!readyRef.current) {
          if (!savedSnapRef.current) savedSnapRef.current = snapRef.current;
          readyRef.current = true;
        }
      }
    })();
    fetch(`/api/check-items?date=${date}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: { item: string; checked: number }[]) => {
        const map: Record<string, boolean> = {};
        for (const r of rows) map[r.item] = !!r.checked;
        setChecks(map);
      })
      .catch(() => {});
    fetch("/api/me-flags")
      .then((r) => (r.ok ? r.json() : {}))
      .then((map: Record<string, boolean>) => setFlags(map))
      .catch(() => {});
  }, [date]);

  useEffect(() => {
    load();
    // 全局撤销后重新拉清单 / 今日勾选 / 长期清单
    const onUndo = () => {
      savedSnapRef.current = "";
      readyRef.current = false;
      load();
    };
    window.addEventListener(UNDO_EVENT, onUndo);
    return () => window.removeEventListener(UNDO_EVENT, onUndo);
  }, [load]);

  async function toggleCheck(key: string, next: boolean) {
    if (!date) return;
    const prev = !!checks[key];
    setChecks((m) => ({ ...m, [key]: next }));
    try {
      const r = await fetch("/api/check-items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, item: key, checked: next }),
      });
      if (!r.ok) throw new Error();
    } catch {
      setChecks((m) => ({ ...m, [key]: prev }));
      flashNotice("勾选没保存上，请检查网络后重试");
    }
  }

  async function toggleFlag(key: string, next: boolean) {
    const prev = !!flags[key];
    setFlags((m) => ({ ...m, [key]: next }));
    try {
      const r = await fetch("/api/me-flags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, done: next }),
      });
      if (!r.ok) throw new Error();
    } catch {
      setFlags((m) => ({ ...m, [key]: prev }));
      flashNotice("勾选没保存上，请检查网络后重试");
    }
  }

  // ── 每天会做的事：增删改（只改本地状态，落库由上面的防抖 effect 统一做） ──
  function patchBehavior(i: number, field: keyof BehaviorItem, v: string) {
    setBehaviors((prev) => {
      const next = prev.slice();
      next[i] = { ...next[i], [field]: v };
      return next;
    });
  }
  function addBehavior() {
    setBehaviors((prev) => [...prev, { key: newKey("beh"), label: "", desc: "" }]);
  }
  function delBehavior(i: number) {
    setBehaviors((prev) => prev.filter((_, idx) => idx !== i));
  }

  // ── 能力清单：增删改 ──
  function addGroup() {
    setCompetence((prev) => [...prev, { group: "", items: [] }]);
  }
  function setGroupName(i: number, v: string) {
    setCompetence((prev) => {
      const next = prev.slice();
      next[i] = { ...next[i], group: v };
      return next;
    });
  }
  function delGroup(i: number) {
    setCompetence((prev) => prev.filter((_, idx) => idx !== i));
  }
  function addItem(gi: number) {
    setCompetence((prev) => {
      const next = prev.slice();
      next[gi] = { ...next[gi], items: [...next[gi].items, { key: newKey("cmp"), label: "", desc: "" }] };
      return next;
    });
  }
  function patchItem(gi: number, ii: number, field: keyof CompetenceItem, v: string) {
    setCompetence((prev) => {
      const next = prev.slice();
      const items = next[gi].items.slice();
      items[ii] = { ...items[ii], [field]: v };
      next[gi] = { ...next[gi], items };
      return next;
    });
  }
  function delItem(gi: number, ii: number) {
    setCompetence((prev) => {
      const next = prev.slice();
      next[gi] = { ...next[gi], items: next[gi].items.filter((_, idx) => idx !== ii) };
      return next;
    });
  }

  const behDone = behaviors.filter((b) => checks[`me:beh:${b.key}`]).length;
  const flagTotal = competence.reduce((n, g) => n + g.items.length, 0);
  const flagDone = competence.reduce(
    (n, g) => n + g.items.filter((i) => flags[i.key]).length,
    0,
  );

  return (
    <div className="mt-3 space-y-6">
      {notice ? (
        <p
          role="alert"
          className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300"
        >
          {notice}
        </p>
      ) : listStatus === "error" ? (
        <p
          role="alert"
          className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300"
        >
          清单没保存上，正在自动重试…
        </p>
      ) : listStatus === "saving" ? (
        <p role="status" className="text-xs text-zinc-500">
          清单保存中…
        </p>
      ) : null}

      {/* ① 厉害的人每天会做的具体行为 */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5">
        <div className="flex items-baseline justify-between">
          <h3 className="text-sm font-semibold text-zinc-200">
            厉害的人每天会做的事
            <span className="ml-2 text-[11px] font-normal text-zinc-500">每天重置 · 可增删</span>
          </h3>
          <span className="shrink-0 text-xs text-zinc-500">
            {behDone} / {behaviors.length}
          </span>
        </div>
        <ul className="mt-3 grid gap-2 lg:grid-cols-2">
          {behaviors.map((b, i) => {
            const key = `me:beh:${b.key}`;
            return (
              <li key={b.key}>
                <ItemRow
                  on={!!checks[key]}
                  label={b.label}
                  desc={b.desc}
                  descPlaceholder="说明：怎么做 / 做到什么算数（可留空）"
                  onToggle={() => toggleCheck(key, !checks[key])}
                  onLabel={(v) => patchBehavior(i, "label", v)}
                  onDesc={(v) => patchBehavior(i, "desc", v)}
                  onDelete={() => delBehavior(i)}
                />
              </li>
            );
          })}
        </ul>
        <button type="button" onClick={addBehavior} className={addBtn + " mt-3"}>
          + 加一条行为
        </button>
      </div>

      {/* ② 认知 · 见识 · 能力 */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5">
        <div className="flex items-baseline justify-between">
          <h3 className="text-sm font-semibold text-zinc-200">
            认知 · 见识 · 能力
            <span className="ml-2 text-[11px] font-normal text-zinc-500">长期建档 · 达成即勾 · 可增删</span>
          </h3>
          <span className="shrink-0 text-xs text-zinc-500">
            {flagDone} / {flagTotal}
          </span>
        </div>

        <div className="mt-3 space-y-5">
          {competence.map((g, gi) => (
            <div key={gi}>
              <div className="flex items-center gap-2">
                <input
                  value={g.group}
                  onChange={(e) => setGroupName(gi, e.target.value)}
                  placeholder="分组名"
                  aria-label="分组名"
                  className="min-w-0 rounded-lg border border-zinc-800 bg-transparent px-2 py-1.5 text-xs uppercase tracking-wider text-zinc-400 outline-none placeholder:text-zinc-500 focus:border-zinc-500"
                />
                <span className="shrink-0 text-[11px] text-zinc-500">
                  {g.items.filter((i) => flags[i.key]).length} / {g.items.length}
                </span>
                <button
                  type="button"
                  onClick={() => delGroup(gi)}
                  className={iconBtn + " ml-auto"}
                  title="删除分组"
                  aria-label="删除分组"
                >
                  删
                </button>
              </div>
              <ul className="mt-2 grid gap-2 lg:grid-cols-2">
                {g.items.map((i, ii) => (
                  <li key={i.key}>
                    <ItemRow
                      on={!!flags[i.key]}
                      label={i.label}
                      desc={i.desc}
                      descPlaceholder="说明（可留空）"
                      onToggle={() => toggleFlag(i.key, !flags[i.key])}
                      onLabel={(v) => patchItem(gi, ii, "label", v)}
                      onDesc={(v) => patchItem(gi, ii, "desc", v)}
                      onDelete={() => delItem(gi, ii)}
                    />
                  </li>
                ))}
              </ul>
              <button type="button" onClick={() => addItem(gi)} className={addBtn + " mt-2"}>
                + 加一条
              </button>
            </div>
          ))}
        </div>
        <button type="button" onClick={addGroup} className={addBtn + " mt-4"}>
          + 加一个分组
        </button>
      </div>
    </div>
  );
}
