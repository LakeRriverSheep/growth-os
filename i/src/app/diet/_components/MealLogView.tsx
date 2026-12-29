"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { addDays, mondayOf, weekDates, weekdayCn, monthDayCn } from "@/lib/date";
import { MEAL_KEYS, MEAL_LABELS, type MealKey, type MealLog } from "@/lib/meals";
import ImageViewer from "@/app/_components/ImageViewer";
import PageHeader from "@/app/_components/PageHeader";
import WeekNav from "@/app/_components/WeekNav";
import { useSnapToToday } from "@/app/_components/useSnapToToday";
import { UNDO_EVENT } from "@/lib/undoClient";

const MAX_IMAGES = 9;
const MAX_IMAGE_SIZE = 3 * 1024 * 1024; // 单图上限 3MB（上传时自动压缩，超过就压到 3MB 内）

export default function MealLogView({
  today,
  initialMonday,
}: {
  today: string;
  initialMonday: string;
}) {
  const [monday, setMonday] = useState(initialMonday);
  const [logs, setLogs] = useState<MealLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<{ date: string; meal: MealKey } | null>(null);
  const [dragTarget, setDragTarget] = useState<{ date: string; meal: MealKey } | null>(null);
  const [viewer, setViewer] = useState<{ images: string[]; index: number } | null>(null);

  const days = weekDates(monday);

  /** 手机端横向按天吸附：首屏落到今天，之后交给 CSS scroll-snap */
  const dayScrollRef = useRef<HTMLDivElement>(null);
  useSnapToToday(dayScrollRef, today, !loading, monday);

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
    void fetchWeek(monday);
    // 全局撤销后重新拉本周饮食
    const onUndo = () => void fetchWeek(monday);
    window.addEventListener(UNDO_EVENT, onUndo);
    return () => window.removeEventListener(UNDO_EVENT, onUndo);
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

  // 拖拽上传：直接把图片拖到某天某餐上
  const handleDrop = useCallback(
    (date: string, meal: MealKey, files: FileList | null) => {
      if (!files || files.length === 0) return;
      const existing = logFor(date, meal);
      // 打开编辑弹窗，把文件传进去
      setEditing({ date, meal });
      // 用自定义事件把文件传给编辑器（编辑器挂载后再处理）
      pendingFiles.current = Array.from(files);
    },
    [logFor],
  );

  const pendingFiles = useRef<File[]>([]);

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-zinc-950 text-zinc-100">
      <PageHeader
        title="饮食"
        sub="三餐记录 · 每周回顾"
        right={
          <WeekNav
            monday={monday}
            isThisWeek={isThisWeek}
            onShift={shift}
            onToday={() => setMonday(mondayOf(today))}
          />
        }
      />
      <main className="flex min-h-0 w-full flex-1 flex-col px-4 pb-4 pt-3 sm:px-6">
        {loading ? (
          <div className="mt-6 h-40 animate-pulse rounded-2xl bg-zinc-900/40" />
        ) : (
          /* 横向 7 天：手机一列占满内容宽 + 按天吸附；桌面仍按固定卡片宽平铺 */
          <div
            ref={dayScrollRef}
            className="flex min-h-0 flex-1 snap-x snap-mandatory items-stretch gap-3 overflow-x-auto pb-4 sm:snap-none"
          >
            {days.map((date) => (
              <DayColumn
                key={date}
                date={date}
                today={today}
                logs={[
                  logFor(date, "breakfast"),
                  logFor(date, "lunch"),
                  logFor(date, "dinner"),
                ]}
                onEdit={(meal) => setEditing({ date, meal })}
                onView={(images, index) => setViewer({ images, index })}
                onDropFiles={(meal, files) => handleDrop(date, meal, files)}
                dragTarget={dragTarget}
                setDragTarget={setDragTarget}
              />
            ))}
          </div>
        )}

        {editing && (
          <MealEditor
            date={editing.date}
            meal={editing.meal}
            initial={logFor(editing.date, editing.meal)}
            initialFiles={pendingFiles.current}
            onView={(images, index) => setViewer({ images, index })}
            onClose={() => {
              setEditing(null);
              pendingFiles.current = [];
            }}
            onSaved={() => {
              setEditing(null);
              pendingFiles.current = [];
              fetchWeek(monday);
            }}
          />
        )}

        {viewer && (
          <ImageViewer
            images={viewer.images}
            index={viewer.index}
            onClose={() => setViewer(null)}
          />
        )}
      </main>
    </div>
  );
}

function DayColumn({
  date,
  today,
  logs,
  onEdit,
  onView,
  onDropFiles,
  dragTarget,
  setDragTarget,
}: {
  date: string;
  today: string;
  logs: (MealLog | undefined)[];
  onEdit: (meal: MealKey) => void;
  onView: (images: string[], index: number) => void;
  onDropFiles: (meal: MealKey, files: FileList | null) => void;
  dragTarget: { date: string; meal: MealKey } | null;
  setDragTarget: (t: { date: string; meal: MealKey } | null) => void;
}) {
  const isToday = date === today;
  return (
    <div
      data-date={date}
      className={`flex min-h-0 w-[calc(100vw-2rem)] shrink-0 snap-start flex-col rounded-2xl border p-2.5 sm:w-80 ${
        isToday ? "border-amber-500/50 bg-zinc-900/60" : "border-zinc-800 bg-zinc-900/30"
      }`}
    >
      <div className="mb-2 px-1">
        <p className="text-sm font-semibold">{weekdayCn(date)}</p>
        <p className="text-xs text-zinc-500">{monthDayCn(date)}</p>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        {MEAL_KEYS.map((meal, i) => {
          const log = logs[i];
          const isDragOver =
            dragTarget?.date === date && dragTarget?.meal === meal;
          return (
            <div
              key={meal}
              onDragOver={(e) => {
                e.preventDefault();
                setDragTarget({ date, meal });
              }}
              onDragLeave={() => setDragTarget(null)}
              onDrop={(e) => {
                e.preventDefault();
                setDragTarget(null);
                onDropFiles(meal, e.dataTransfer.files);
              }}
              onClick={() => onEdit(meal)}
              className={`flex min-h-0 flex-1 cursor-pointer flex-col overflow-hidden rounded-xl border p-1.5 transition-colors ${
                isDragOver
                  ? "border-amber-400 bg-amber-500/10"
                  : "border-zinc-800 bg-zinc-950/40 hover:border-zinc-600"
              }`}
            >
              <p className="shrink-0 px-0.5 text-[11px] text-zinc-500">{MEAL_LABELS[meal]}</p>
              {log && log.images.length > 0 ? (
                log.images.length === 1 ? (
                  /* 单图：直接铺满这一餐剩下的高度，不按原图比例把卡片撑高 */
                  <img
                    src={log.images[0]}
                    alt=""
                    className="mt-1 min-h-0 w-full flex-1 cursor-zoom-in rounded-lg bg-zinc-900 object-cover"
                    loading="lazy"
                    onClick={(e) => {
                      e.stopPropagation();
                      onView(log.images, 0);
                    }}
                  />
                ) : (
                  /* 多图：固定小宫格（最多露 3 张，多出的用 +N 提示），
                     每格都是同一比例，几张嘴的卡片高度不会再被不同原图比例拉歪。 */
                  <div
                    className={`mt-1 grid min-h-0 flex-1 content-start gap-1 ${
                      log.images.length === 2 ? "grid-cols-2" : "grid-cols-3"
                    }`}
                  >
                    {log.images.slice(0, 3).map((img, idx) => {
                      const extra = log.images.length - 3;
                      return (
                        <button
                          type="button"
                          key={idx}
                          onClick={(e) => {
                            e.stopPropagation();
                            onView(log.images, idx);
                          }}
                          className="relative block min-h-0 w-full overflow-hidden rounded-lg bg-zinc-900"
                        >
                          <img
                            src={img}
                            alt=""
                            loading="lazy"
                            className={`w-full object-cover ${
                              log.images.length === 2 ? "aspect-[4/3]" : "aspect-square"
                            }`}
                          />
                          {idx === 2 && extra > 0 && (
                            <span className="absolute inset-0 flex items-center justify-center bg-black/65 text-sm font-semibold text-white">
                              +{extra}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )
              ) : (
                <p className="mt-1 px-0.5 text-[11px] text-zinc-600">拖图或点此记录</p>
              )}
              {log?.note && (
                <p className="mt-1 shrink-0 line-clamp-3 px-0.5 text-[11px] leading-4 text-zinc-400">
                  {log.note}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** 把图片文件压到指定字节上限内，返回 dataURL。
 *  优先降 JPEG 质量（0.92 → 0.5），仍超就等比缩小尺寸，直到 base64 长度 ≤ limit。 */
async function compressToLimit(file: File, limit = MAX_IMAGE_SIZE): Promise<string> {
  // 先按原文件读 dataURL，若已达标直接返回（小图不用压）
  const originalUrl = await readAsDataURL(file);
  if (originalUrl.length <= limit) return originalUrl;

  // 加载为 Image，走 canvas 压缩
  const img = await loadImage(originalUrl);
  let { width, height } = img;
  // 超大图先缩到长边 2560，避免 canvas 内存爆炸
  const MAX_EDGE = 2560;
  if (width > MAX_EDGE || height > MAX_EDGE) {
    const r = MAX_EDGE / Math.max(width, height);
    width = Math.round(width * r);
    height = Math.round(height * r);
  }

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return originalUrl; // 拿不到 canvas 就退回原图（可能仍超，交给后端报错）

  // 从高到底尝试质量，仍超则每次缩小 0.85 倍尺寸
  const qualities = [0.92, 0.85, 0.78, 0.7, 0.6, 0.5];
  let curW = width;
  let curH = height;

  for (let round = 0; round < 8; round++) {
    const quality = qualities[Math.min(round, qualities.length - 1)];
    canvas.width = curW;
    canvas.height = curH;
    ctx.drawImage(img, 0, 0, curW, curH);
    const url = canvas.toDataURL("image/jpeg", quality);
    if (url.length <= limit) return url;
    // 仍超：这一轮先降尺寸（从第二轮起每次 0.8 倍）
    curW = Math.round(curW * 0.8);
    curH = Math.round(curH * 0.8);
    if (curW < 32 || curH < 32) break;
  }
  // 极罕见仍超：给最小的
  canvas.width = curW;
  canvas.height = curH;
  ctx.drawImage(img, 0, 0, curW, curH);
  return canvas.toDataURL("image/jpeg", 0.4);
}

function readAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("读取文件失败"));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("图片解析失败"));
    img.src = src;
  });
}

function MealEditor({
  date,
  meal,
  initial,
  initialFiles,
  onView,
  onClose,
  onSaved,
}: {
  date: string;
  meal: MealKey;
  initial?: MealLog;
  initialFiles: File[];
  onView: (images: string[], index: number) => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [images, setImages] = useState<string[]>(initial?.images ?? []);
  const [note, setNote] = useState(initial?.note ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // 处理拖进来的文件
  useEffect(() => {
    if (initialFiles.length > 0) {
      addFiles(initialFiles);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFiles]);

  const addFiles = (files: File[]) => {
    const remaining = MAX_IMAGES - images.length;
    const picked = files.slice(0, remaining);
    for (const f of picked) {
      void compressToLimit(f, MAX_IMAGE_SIZE)
        .then((url) => {
          setImages((prev) => [...prev, url]);
        })
        .catch(() => {
          setError("图片处理失败，请换一张试试");
        });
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
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          addFiles(Array.from(e.dataTransfer.files));
        }}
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
        <div
          className={`mb-4 rounded-xl border-2 border-dashed p-2 transition-colors ${
            dragOver ? "border-amber-400 bg-amber-500/5" : "border-zinc-800"
          }`}
        >
          <p className="mb-2 text-xs text-zinc-500">
            照片（{images.length}/{MAX_IMAGES}）· 拖拽或点击添加
          </p>
          <div className="grid grid-cols-3 gap-2">
            {images.map((img, idx) => (
              <div key={idx} className="relative">
                <img
                  src={img}
                  alt=""
                  className="aspect-square w-full cursor-zoom-in rounded-lg object-cover"
                  onClick={() => onView(images, idx)}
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
                className="flex aspect-square w-full items-center justify-center rounded-lg border border-dashed border-zinc-700 text-2xl text-zinc-500 hover:border-zinc-500 hover:text-zinc-300"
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
              addFiles(Array.from(e.target.files ?? []));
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
