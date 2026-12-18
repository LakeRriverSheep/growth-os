"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  getUndoStatus,
  installUndoWatcher,
  refreshUndoStatus,
  subscribeUndo,
  undoNow,
} from "@/lib/undoClient";

// 全局撤销条：右下角「↶ 撤销「修改日程」」，Ctrl/⌘+Z 同效。
// 没东西可撤时整条隐藏；撤销成功后弹一条小提示。
export default function UndoBar() {
  const status = useSyncExternalStore(subscribeUndo, getUndoStatus, getUndoStatus);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; err?: boolean } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((text: string, err = false) => {
    setToast({ text, err });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2800);
  }, []);

  useEffect(() => {
    installUndoWatcher();
    void refreshUndoStatus();
    // 从别的标签页/手机端回来时同步一下
    const onBack = () => {
      if (document.visibilityState === "visible") void refreshUndoStatus();
    };
    window.addEventListener("focus", onBack);
    document.addEventListener("visibilitychange", onBack);
    return () => {
      window.removeEventListener("focus", onBack);
      document.removeEventListener("visibilitychange", onBack);
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  const runUndo = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await undoNow();
      if (r.ok) {
        showToast(
          r.remaining > 0
            ? `已撤销「${r.label}」，还能再撤 ${r.remaining} 步`
            : `已撤销「${r.label}」`,
        );
      } else {
        showToast(r.error, true);
      }
    } finally {
      setBusy(false);
    }
  }, [busy, showToast]);

  // Ctrl/⌘ + Z：光标在输入框里就让浏览器自己撤文字，不抢
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "z" || e.shiftKey || e.altKey) return;
      if (!e.metaKey && !e.ctrlKey) return;
      const t = e.target as HTMLElement | null;
      if (t) {
        const tag = t.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || t.isContentEditable) {
          return;
        }
      }
      if (getUndoStatus().remaining <= 0) return;
      e.preventDefault();
      void runUndo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [runUndo]);

  if (status.remaining <= 0 && !toast) return null;

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-40 flex flex-col items-end gap-2 print:hidden">
      {toast && (
        <div
          role="status"
          className={`pointer-events-auto max-w-[80vw] rounded-xl border px-3 py-2 text-xs shadow-lg shadow-black/40 backdrop-blur ${
            toast.err
              ? "border-red-500/40 bg-red-950/85 text-red-200"
              : "border-emerald-500/30 bg-zinc-900/90 text-zinc-100"
          }`}
        >
          {toast.text}
        </div>
      )}
      {status.remaining > 0 && (
        <button
          type="button"
          onClick={() => void runUndo()}
          disabled={busy}
          title="撤销上一步（Ctrl / ⌘ + Z）"
          className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-zinc-700 bg-zinc-900/90 px-3.5 py-2 text-xs text-zinc-200 shadow-lg shadow-black/40 backdrop-blur transition-colors hover:border-zinc-500 hover:bg-zinc-800 disabled:opacity-60"
        >
          <span aria-hidden className="text-sm leading-none">↶</span>
          <span className="max-w-[13rem] truncate">
            {busy ? "撤销中…" : `撤销「${status.label || "上一步"}」`}
          </span>
          {status.remaining > 1 && (
            <span className="rounded-full bg-zinc-800 px-1.5 py-0.5 text-[10px] tabular-nums text-zinc-400">
              {status.remaining}
            </span>
          )}
        </button>
      )}
    </div>
  );
}
