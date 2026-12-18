"use client";
import { useCallback, useEffect, useState } from "react";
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
  "shrink-0 rounded-md px-1.5 py-0.5 text-xs text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200";
const addBtn =
  "rounded-lg border border-dashed border-zinc-700 px-3 py-1.5 text-xs text-zinc-400 transition-colors hover:border-zinc-500 hover:text-zinc-200";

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
      className={`group flex w-full items-start gap-2.5 rounded-xl border px-3 py-2.5 transition-colors ${
        on ? "border-zinc-700 bg-zinc-900" : "border-zinc-800 hover:border-zinc-600"
      }`}
    >
      <button
        onClick={onToggle}
        className={`mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
          on ? "border-zinc-100 bg-zinc-100" : "border-zinc-600"
        }`}
        title="勾选 / 取消"
      >
        {on && <span className="h-2 w-2 rounded-full bg-zinc-900" />}
      </button>
      <div className="min-w-0 flex-1">
        <input
          value={label}
          onChange={(e) => onLabel(e.target.value)}
          placeholder="写这条要做什么…"
          className={`w-full bg-transparent text-sm outline-none placeholder:text-zinc-600 ${
            on ? "text-zinc-500 line-through" : "text-zinc-200"
          }`}
        />
        <input
          value={desc}
          onChange={(e) => onDesc(e.target.value)}
          placeholder={descPlaceholder}
          className="mt-0.5 w-full bg-transparent text-[11px] leading-5 text-zinc-500 outline-none placeholder:text-zinc-700"
        />
      </div>
      <button onClick={onDelete} title="删除" className={iconBtn + " opacity-0 group-hover:opacity-100"}>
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

  const persistLists = useCallback(async (b: BehaviorItem[], c: CompetenceGroup[]) => {
    try {
      await fetch("/api/lists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ behaviors: b, competence: c }),
      });
    } catch {
      /* 离线忽略 */
    }
  }, []);

  const load = useCallback(() => {
    fetch("/api/lists")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) {
          setBehaviors(d.behaviors ?? BEHAVIORS);
          setCompetence(d.competence ?? COMPETENCE);
        }
      })
      .catch(() => {});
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
    const onUndo = () => load();
    window.addEventListener(UNDO_EVENT, onUndo);
    return () => window.removeEventListener(UNDO_EVENT, onUndo);
  }, [load]);

  async function toggleCheck(key: string, next: boolean) {
    if (!date) return;
    setChecks((m) => ({ ...m, [key]: next }));
    await fetch("/api/check-items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date, item: key, checked: next }),
    });
  }

  async function toggleFlag(key: string, next: boolean) {
    setFlags((m) => ({ ...m, [key]: next }));
    await fetch("/api/me-flags", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, done: next }),
    });
  }

  // ── 每天会做的事：增删改 ──
  const patchBehavior = useCallback(
    (i: number, field: keyof BehaviorItem, v: string) =>
      setBehaviors((prev) => {
        const next = prev.slice();
        next[i] = { ...next[i], [field]: v };
        persistLists(next, competence);
        return next;
      }),
    [competence, persistLists],
  );
  function addBehavior() {
    setBehaviors((prev) => {
      const next = [...prev, { key: newKey("beh"), label: "", desc: "" }];
      persistLists(next, competence);
      return next;
    });
  }
  function delBehavior(i: number) {
    setBehaviors((prev) => {
      const next = prev.filter((_, idx) => idx !== i);
      persistLists(next, competence);
      return next;
    });
  }

  // ── 能力清单：增删改 ──
  function addGroup() {
    setCompetence((prev) => {
      const next = [...prev, { group: "", items: [] }];
      persistLists(behaviors, next);
      return next;
    });
  }
  function setGroupName(i: number, v: string) {
    setCompetence((prev) => {
      const next = prev.slice();
      next[i] = { ...next[i], group: v };
      persistLists(behaviors, next);
      return next;
    });
  }
  function delGroup(i: number) {
    setCompetence((prev) => {
      const next = prev.filter((_, idx) => idx !== i);
      persistLists(behaviors, next);
      return next;
    });
  }
  function addItem(gi: number) {
    setCompetence((prev) => {
      const next = prev.slice();
      next[gi] = { ...next[gi], items: [...next[gi].items, { key: newKey("cmp"), label: "", desc: "" }] };
      persistLists(behaviors, next);
      return next;
    });
  }
  const patchItem = useCallback(
    (gi: number, ii: number, field: keyof CompetenceItem, v: string) =>
      setCompetence((prev) => {
        const next = prev.slice();
        const items = next[gi].items.slice();
        items[ii] = { ...items[ii], [field]: v };
        next[gi] = { ...next[gi], items };
        persistLists(behaviors, next);
        return next;
      }),
    [behaviors, persistLists],
  );
  function delItem(gi: number, ii: number) {
    setCompetence((prev) => {
      const next = prev.slice();
      next[gi] = { ...next[gi], items: next[gi].items.filter((_, idx) => idx !== ii) };
      persistLists(behaviors, next);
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
        <button onClick={addBehavior} className={addBtn + " mt-3"}>+ 加一条行为</button>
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
                  className="rounded-lg border border-zinc-800 bg-transparent px-2 py-0.5 text-[11px] uppercase tracking-wider text-zinc-500 outline-none placeholder:text-zinc-600 focus:border-zinc-600"
                />
                <span className="text-[11px] text-zinc-600">
                  {g.items.filter((i) => flags[i.key]).length} / {g.items.length}
                </span>
                <button onClick={() => delGroup(gi)} className={iconBtn} title="删除分组">删</button>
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
              <button onClick={() => addItem(gi)} className={addBtn + " mt-2"}>+ 加一条</button>
            </div>
          ))}
        </div>
        <button onClick={addGroup} className={addBtn + " mt-4"}>+ 加一个分组</button>
      </div>
    </div>
  );
}
