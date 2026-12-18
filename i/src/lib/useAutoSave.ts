"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export type SaveStatus = "idle" | "saving" | "saved" | "error";

/**
 * 规划反思的自动保存：
 * - 改动后最多 400ms 就落库；连续打字也不会一直重置计时器（不是 debounce，是 throttle）
 * - 每次改动先同步写 localStorage 草稿，断网/关页面也不会丢
 * - 失焦、切 tab、页面隐藏/关闭时立即补一次（页面关闭用 sendBeacon）
 * - 保存成功后清草稿；失败保留草稿并每 2s 重试
 *
 * content 是最终要存进 daily_entries.content 的字符串。
 * onRestore 用来把上次没存上的草稿恢复到编辑器里。
 */
export function useAutoSave({
  date,
  type,
  content,
  draftKey,
  onRestore,
  onSaved,
  delay = 400,
}: {
  date: string;
  type: string;
  content: string;
  draftKey: string;
  onRestore?: (draft: string) => void;
  /** 保存成功后把最新内容同步给父组件，切 tab 回来时 initial 不会还是旧值 */
  onSaved?: (content: string) => void;
  delay?: number;
}) {
  const [status, setStatus] = useState<SaveStatus>("idle");

  const contentRef = useRef(content);
  contentRef.current = content;
  const savedRef = useRef(content);
  const firstRef = useRef(true);
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const pendingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const onRestoreRef = useRef(onRestore);
  onRestoreRef.current = onRestore;
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;

  const writeDraft = useCallback(() => {
    try {
      localStorage.setItem(draftKey, contentRef.current);
    } catch {
      // 隐私模式 / 存储满了，忽略
    }
  }, [draftKey]);

  const persist = useCallback(async () => {
    if (savingRef.current) {
      pendingRef.current = true;
      return;
    }
    const val = contentRef.current;
    if (val === savedRef.current && !dirtyRef.current) return;

    savingRef.current = true;
    dirtyRef.current = false;
    if (mountedRef.current) setStatus("saving");
    try {
      const res = await fetch("/api/entries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, type, content: val }),
      });
      if (!res.ok) throw new Error("save failed");
      savedRef.current = val;
      onSavedRef.current?.(val);
      if (contentRef.current === val) {
        try {
          localStorage.removeItem(draftKey);
        } catch {
          // 忽略
        }
        if (mountedRef.current) {
          setStatus("saved");
          setTimeout(() => {
            if (mountedRef.current && contentRef.current === savedRef.current) {
              setStatus("idle");
            }
          }, 1500);
        }
      } else {
        // 保存过程中又改了：保留草稿，稍后马上补存最新内容
        dirtyRef.current = true;
        pendingRef.current = true;
      }
    } catch {
      dirtyRef.current = true;
      if (mountedRef.current) setStatus("error");
      // 网络恢复/后端重启后自动重试
      setTimeout(() => {
        if (mountedRef.current && dirtyRef.current) void persistRef.current?.();
      }, 2000);
    } finally {
      savingRef.current = false;
      if (pendingRef.current || (dirtyRef.current && contentRef.current !== savedRef.current)) {
        pendingRef.current = false;
        // 连续打字时最多每 delay 写一次，避免每个请求完成就立刻再打一次后端
        if (timerRef.current == null) {
          timerRef.current = setTimeout(() => {
            timerRef.current = null;
            void persistRef.current?.();
          }, delay);
        }
      }
    }
  }, [date, type, draftKey, delay]);

  const persistRef = useRef<typeof persist>(persist);
  persistRef.current = persist;

  const schedule = useCallback(() => {
    dirtyRef.current = true;
    writeDraft();
    if (savingRef.current) {
      pendingRef.current = true;
      return;
    }
    if (timerRef.current != null) return; // 连续打字时固定 400ms 存一次，不重置
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void persistRef.current?.();
    }, delay);
  }, [delay, writeDraft]);

  // 内容变化（跳过第一渲染）：立即写草稿 + 排一次保存
  useEffect(() => {
    if (firstRef.current) {
      firstRef.current = false;
      return;
    }
    // 内容没变（StrictMode 会重复跑一次 effect）就不要凭空写一条空记录
    if (content === savedRef.current) return;
    schedule();
  }, [content, schedule]);

  // 打开页面时恢复上次没保存成功的草稿
  useEffect(() => {
    try {
      const draft = localStorage.getItem(draftKey);
      if (draft != null && draft !== contentRef.current) onRestoreRef.current?.(draft);
    } catch {
      // 忽略
    }
    // 只在挂载 / 切换日期类型时读一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  /** 失焦 / 切 tab 时手动补一次 */
  const flush = useCallback(() => {
    if (timerRef.current != null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (dirtyRef.current || contentRef.current !== savedRef.current) {
      return persistRef.current?.();
    }
  }, []);

  /** 外部把内容换成了库里的版本（全局撤销还原）：视为已保存，清掉待存计时器，不再回写 */
  const adopt = useCallback(
    (val: string) => {
      if (timerRef.current != null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      contentRef.current = val;
      savedRef.current = val;
      dirtyRef.current = false;
      pendingRef.current = false;
      try {
        localStorage.removeItem(draftKey);
      } catch {
        // 忽略
      }
    },
    [draftKey],
  );

  // 页面隐藏 / 关闭：sendBeacon 最可靠，不依赖 fetch 来得及完成
  useEffect(() => {
    const beacon = () => {
      if (!dirtyRef.current && contentRef.current === savedRef.current) return;
      writeDraft();
      const body = JSON.stringify({ date, type, content: contentRef.current });
      try {
        if (typeof navigator !== "undefined" && navigator.sendBeacon) {
          navigator.sendBeacon(
            "/api/entries",
            new Blob([body], { type: "application/json" }),
          );
        } else {
          void fetch("/api/entries", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body,
            keepalive: true,
          });
        }
      } catch {
        // 草稿已经写了，下次打开会恢复
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") beacon();
    };
    window.addEventListener("pagehide", beacon);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", beacon);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [date, type, writeDraft]);

  // 组件卸载（切 tab / 切日期）也补一次，用 keepalive 让请求活到页面卸载之后
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current != null) clearTimeout(timerRef.current);
      if (!dirtyRef.current && contentRef.current === savedRef.current) return;
      writeDraft();
      void fetch("/api/entries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, type, content: contentRef.current }),
        keepalive: true,
      });
    };
  }, [date, type, writeDraft]);

  return { status, flush, adopt };
}
