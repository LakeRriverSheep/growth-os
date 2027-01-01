"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  getUndoStatus,
  installUndoWatcher,
  refreshUndoStatus,
  subscribeUndo,
  undoNow,
} from "@/lib/undoClient";

// 单步撤销条：右下角「↶ 撤销「修改日程」」，Ctrl/⌘+Z 同效。只保留最近一步。
// 没东西可撤时整条隐藏；撤销成功后弹一条小提示。
export default function UndoBar() {
  const status = useSyncExternalStore(subscribeUndo, getUndoStatus, getUndoStatus);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; err?: boolean } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** 悬浮撤销条：出现 8 秒后自动收起，别一直压在页面底部的「加号/加组」上；悬停时暂停倒计时 */
  const [collapsed, setCollapsed] = useState(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const paused = useRef(false);
  const armHide = useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setCollapsed(true), 8000);
  }, []);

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
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, []);

  // 状态一变（新写操作 / 撤销成功）就重新露出并重新计时；没得撤了就收起
  useEffect(() => {
    if (status.remaining > 0) {
      setCollapsed(false);
      if (!paused.current) armHide();
    } else {
      setCollapsed(true);
    }
  }, [status, armHide]);

  const runUndo = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await undoNow();
      if (r.ok) {
        showToast(`已撤销「${r.label}」`);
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

  if (!toast && (status.remaining <= 0 || collapsed)) return null;

  return (
    <div
      className="pointer-events-none fixed bottom-4 right-4 z-40 flex flex-col items-end gap-2 max-sm:bottom-[104px] print:hidden"
      onMouseEnter={() => {
        paused.current = true;
        if (hideTimer.current) clearTimeout(hideTimer.current);
      }}
      onMouseLeave={() => {
        paused.current = false;
        if (status.remaining > 0) armHide();
      }}
      onFocus={() => {
        // 键盘 Tab 到撤销按钮时同样暂停倒计时，别让焦点刚落下按钮就消失
        paused.current = true;
        if (hideTimer.current) clearTimeout(hideTimer.current);
      }}
      onBlur={() => {
        paused.current = false;
        if (status.remaining > 0) armHide();
      }}
    >
      {toast && (
        <div
          role="status"
          className={`pointer-events-auto max-w-[80vw] rounded-xl border px-3 py-2 text-xs shadow-lg shadow-black/40 backdrop-blur ${
            toast.err
              ? "border-red-500/40 bg-red-950/85 text-red-200"
              : "border-emerald-500/30 bg-[#1c1c1e]/95 text-zinc-100 backdrop-blur-2xl"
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
          className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-white/[0.09] bg-[#1c1c1e]/95 px-3.5 py-2.5 text-xs text-zinc-200 shadow-lg shadow-black/40 backdrop-blur-2xl transition-colors hover:border-white/20 hover:bg-[#2c2c2e] disabled:opacity-60"
        >
          <span aria-hidden className="text-sm leading-none">↶</span>
          <span className="max-w-[13rem] truncate">
            {busy ? "撤销中…" : `撤销「${status.label || "上一步"}」`}
          </span>
          {status.remaining > 1 && (
            <span className="rounded-full bg-zinc-800 px-1.5 py-0.5 text-[11px] tabular-nums text-zinc-400">
              {status.remaining}
            </span>
          )}
        </button>
      )}
    </div>
  );
}
