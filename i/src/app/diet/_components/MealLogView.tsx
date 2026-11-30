"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { addDays, mondayOf, weekDates, weekdayCn, monthDayCn } from "@/lib/date";
import { MEAL_KEYS, MEAL_LABELS, type MealKey, type MealLog } from "@/lib/meals";

const MAX_IMAGES = 9;

function emptyLogs(): MealLog[] {
  return [];
}

export default function MealLogView({
  today,
  initialMonday,
}: {
  today: string;
  initialMonday: string;
}) {
  const [monday, setMonday] = useState(initialMonday);
  const [logs, setLogs] = useState<MealLog[]>(emptyLogs);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<{ date: string; meal: MealKey } | null>(null);

  const days = weekDates(monday);

  const fetchWeek = useCallback(async (m: string) => {
    setLoading(true);
    const from = m;
    const to = addDays(m, 6);
    try {
      const r = await fetch(`/api/meals?from=${from}&to=${to}`);
      if (r.ok) {
        const data = await r.json();
        setLogs(data.logs ?? []);
      } else {
        setLogs([]);
      }
    } catch {
      setLogs([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchWeek(monday);
  }, [monday, fetchWeek]);

  const shift = useCallback((n: number) => {
    setMonday((m) => addDays(m, n * 7));
  }, []);

  const logFor = useCallback(
    (date: string, meal: MealKey): MealLog | undefined =>
      logs.find((l) => l.date === date && l.meal === meal),
    [logs],
  );

  const isThisWeek = monday === mondayOf(today);

  return (
    <main className="w-full px-4 pb-16 pt-4 sm:px-6">
      {/* 周切换 */}
      <div className="mb-4 flex items-center justify-between">
        <button
          onClick={() => shift(-1)}
          className="rounded-lg border border-zinc-800 px-3 py-1.5 text-sm text-zinc-300 transition-colors hover:border-zinc-600"
        >
          ← 上周
        </button>
        <div className="text-center">
          <p className="text-sm font-semibold">
            {monthDayCn(monday)} - {monthDayCn(addDays(monday, 6))}
          </p>
          {isThisWeek ? (
            <span className="text-[11px] text-amber-400">本周</span>
          ) : (
            <button
              onClick={() => setMonday(mondayOf(today))}
              className="text-[11px] text-zinc-500 hover:text-zinc-300"
            >
              回本周
            </button>
          )}
        </div>
        <button
          onClick={() => shift(1)}
          className="rounded-lg border border-zinc-800 px-3 py-1.5 text-sm text-zinc-300 transition-colors hover:border-zinc-600"
        >
          下周 →
        </button>
      </div>

      {loading ? (
        <div className="mt-6 h-40 animate-pulse rounded-2xl bg-zinc-900/40" />
      ) : (
        <div className="space-y-3">
          {days.map((date) => (
            <DayRow
              key={date}
              date={date}
              today={today}
              logs={[logFor(date, "breakfast"), logFor(date, "lunch"), logFor(date, "dinner")]}
              onEdit={(meal) => setEditing({ date, meal })}
            />
          ))}
        </div>
      )}

      {editing && (
        <MealEditor
          date={editing.date}
          meal={editing.meal}
          initial={logFor(editing.date, editing.meal)}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            fetchWeek(monday);
          }}
        />
      )}
    </main>
  );
}

function DayRow({
  date,
  today,
  logs,
  onEdit,
}: {
  date: string;
  today: string;
  logs: (MealLog | undefined)[];
  onEdit: (meal: MealKey) => void;
}) {
  const isToday = date === today;
  const isWeekend = weekdayCn(date) === "周六" || weekdayCn(date) === "周日";
  return (
    <div
      className={`rounded-2xl border p-3 ${
        isToday ? "border-amber-500/50 bg-zinc-900/60" : "border-zinc-800 bg-zinc-900/30"
      }`}
    >
      <div className="mb-2 flex items-baseline gap-2">
        <span className="text-sm font-semibold">{weekdayCn(date)}</span>
        <span className="text-xs text-zinc-500">{monthDayCn(date)}</span>
        {isWeekend && <span className="text-[10px] text-zinc-600">周末</span>}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {MEAL_KEYS.map((meal, i) => {
          const log = logs[i];
          return (
            <button
              key={meal}
              onClick={() => onEdit(meal)}
              className="group min-h-[72px] rounded-xl border border-zinc-800 bg-zinc-950/40 p-2 text-left transition-colors hover:border-zinc-600"
            >
              <p className="text-[11px] text-zinc-500">{MEAL_LABELS[meal]}</p>
              {log && log.images.length > 0 ? (
                <div className="mt-1 flex gap-1">
                  {log.images.slice(0, 3).map((img, idx) => (
                    <img
                      key={idx}
                      src={img}
                      alt=""
                      className="h-10 w-10 rounded-md object-cover"
                    />
                  ))}
                  {log.images.length > 3 && (
                    <span className="flex h-10 w-10 items-center justify-center rounded-md bg-zinc-800 text-[10px] text-zinc-400">
                      +{log.images.length - 3}
                    </span>
                  )}
                </div>
              ) : (
                <p className="mt-1 text-xs text-zinc-600">+ 记录</p>
              )}
              {log?.note && (
                <p className="mt-1 truncate text-[11px] text-zinc-400">{log.note}</p>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function MealEditor({
  date,
  meal,
  initial,
  onClose,
  onSaved,
}: {
  date: string;
  meal: MealKey;
  initial?: MealLog;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [images, setImages] = useState<string[]>(initial?.images ?? []);
  const [note, setNote] = useState(initial?.note ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const addFiles = (files: FileList | null) => {
    if (!files) return;
    const remaining = MAX_IMAGES - images.length;
    const picked = Array.from(files).slice(0, remaining);
    for (const f of picked) {
      if (f.size > 2 * 1024 * 1024) {
        setError("单张图片不超过 2MB");
        continue;
      }
      const reader = new FileReader();
      reader.onload = () => {
        setImages((prev) => [...prev, reader.result as string]);
      };
      reader.readAsDataURL(f);
    }
  };

  const removeImage = (idx: number) => {
    setImages((prev) => prev.filter((_, i) => i !== idx));
  };

  const save = async () => {
    if (images.length === 0 && !note.trim()) {
      setError("至少一张图片或一句感受");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const r = await fetch("/api/meals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, meal, images, note }),
      });
      if (r.ok) {
        onSaved();
      } else {
        const data = await r.json().catch(() => ({}));
        setError(data.error || "保存失败");
      }
    } catch {
      setError("保存失败，请重试");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!initial) return;
    setSaving(true);
    try {
      await fetch(`/api/meals?id=${initial.id}`, { method: "DELETE" });
      onSaved();
    } catch {
      setError("删除失败");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-6"
      onClick={onClose}
    >
      <div
        className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-zinc-800 bg-zinc-950 p-5 sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">
            {monthDayCn(date)} {weekdayCn(date)} · {MEAL_LABELS[meal]}
          </h2>
          <button onClick={onClose} className="text-zinc-500 hover:text-zinc-300">
            ✕
          </button>
        </div>

        {/* 图片区 */}
        <div className="mb-4">
          <p className="mb-2 text-xs text-zinc-500">照片（{images.length}/{MAX_IMAGES}）</p>
          <div className="flex flex-wrap gap-2">
            {images.map((img, idx) => (
              <div key={idx} className="relative">
                <img
                  src={img}
                  alt=""
                  className="h-20 w-20 rounded-lg object-cover"
                  onClick={() => window.open(img, "_blank")}
                />
                <button
                  onClick={() => removeImage(idx)}
                  className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-zinc-700 text-[10px] text-white hover:bg-red-500"
                >
                  ✕
                </button>
              </div>
            ))}
            {images.length < MAX_IMAGES && (
              <button
                onClick={() => fileRef.current?.click()}
                className="flex h-20 w-20 items-center justify-center rounded-lg border border-dashed border-zinc-700 text-2xl text-zinc-500 hover:border-zinc-500 hover:text-zinc-300"
              >
                +
              </button>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>

        {/* 感受 */}
        <div className="mb-4">
          <p className="mb-2 text-xs text-zinc-500">感受 / 文字</p>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="这顿吃得怎么样？"
            rows={3}
            className="w-full resize-none rounded-lg border border-zinc-800 bg-zinc-900/50 p-3 text-sm text-zinc-100 placeholder-zinc-600 outline-none focus:border-zinc-600"
          />
        </div>

        {error && <p className="mb-3 text-xs text-red-400">{error}</p>}

        <div className="flex items-center gap-2">
          {initial && (
            <button
              onClick={remove}
              disabled={saving}
              className="rounded-lg border border-zinc-800 px-4 py-2 text-sm text-red-400 hover:border-red-500/50 disabled:opacity-50"
            >
              删除
            </button>
          )}
          <div className="ml-auto flex gap-2">
            <button
              onClick={onClose}
              className="rounded-lg border border-zinc-800 px-4 py-2 text-sm text-zinc-300 hover:border-zinc-600"
            >
              取消
            </button>
            <button
              onClick={save}
              disabled={saving}
              className="rounded-lg bg-zinc-100 px-4 py-2 text-sm font-semibold text-zinc-900 hover:bg-white disabled:opacity-50"
            >
              {saving ? "保存中…" : "保存"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
