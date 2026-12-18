"use client";
// 全局撤销（客户端）：
// - 拦截 window.fetch：任何写请求（POST/PATCH/PUT/DELETE）成功后刷新「下一步能撤什么」状态
// - 撤销成功 → 广播 i:undo，各数据组件收到后重新拉取（Planner / 训练 / 饮食 / 写作 / 身份层…）
// - UndoBar 订阅状态并渲染按钮 / 快捷键

export const UNDO_EVENT = "i:undo";

/** 一次用户动作要发多个写请求时（批量删、换天搬家…），给它们同一个 X-Undo-Group，撤销时并成一步 */
export function newUndoGroup(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export type UndoStatus = { label: string; remaining: number };

type Win = Window & { __iUndoPatched?: boolean; __iRawFetch?: typeof fetch };

let status: UndoStatus = { label: "", remaining: 0 };
const listeners = new Set<() => void>();

export function subscribeUndo(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getUndoStatus(): UndoStatus {
  return status;
}

function emit(): void {
  for (const fn of listeners) fn();
}

function rawFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const w = window as Win;
  return w.__iRawFetch ? w.__iRawFetch(input, init) : window.fetch(input, init);
}

/** 重新问一次后端：最近一步是什么 / 还能撤几步 */
export async function refreshUndoStatus(): Promise<UndoStatus> {
  try {
    const r = await rawFetch("/api/undo");
    if (r.ok) {
      const d = (await r.json()) as { label?: unknown; remaining?: unknown };
      const next: UndoStatus = {
        label: String(d?.label ?? ""),
        remaining: Number(d?.remaining ?? 0) || 0,
      };
      if (next.label !== status.label || next.remaining !== status.remaining) {
        status = next;
        emit();
      }
    }
  } catch {
    // 离线/后端重启：保持现状
  }
  return status;
}

/** 装一次即可：包住 window.fetch，写请求成功后自动刷新撤销状态 */
export function installUndoWatcher(): void {
  if (typeof window === "undefined") return;
  const w = window as Win;
  if (w.__iUndoPatched) return;
  w.__iUndoPatched = true;
  const orig = window.fetch.bind(window);
  w.__iRawFetch = orig;
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const res = await orig(input, init);
    try {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const method = (
        init?.method ?? (input instanceof Request ? input.method : "GET")
      ).toUpperCase();
      if (
        res.ok &&
        method !== "GET" &&
        method !== "HEAD" &&
        url.includes("/api/") &&
        !url.includes("/api/undo")
      ) {
        void refreshUndoStatus();
      }
    } catch {
      // 解析 url 失败不影响请求本身
    }
    return res;
  };
}

export type UndoOutcome =
  | { ok: true; label: string; remaining: number }
  | { ok: false; error: string };

/** 执行撤销：后端整表还原 → 广播 i:undo 让当前页面的组件重新拉数据 */
export async function undoNow(): Promise<UndoOutcome> {
  try {
    const res = await rawFetch("/api/undo", { method: "POST" });
    const d = (await res.json().catch(() => null)) as
      | { ok?: boolean; label?: string; remaining?: number; error?: string }
      | null;
    if (d?.ok) {
      const label = String(d.label ?? "");
      const remaining = Number(d.remaining ?? 0) || 0;
      // 先广播刷新数据，再刷新按钮上的下一步
      window.dispatchEvent(new CustomEvent(UNDO_EVENT));
      await refreshUndoStatus();
      return { ok: true, label, remaining };
    }
    await refreshUndoStatus();
    return { ok: false, error: typeof d?.error === "string" ? d.error : "撤销失败，请稍后再试" };
  } catch {
    return { ok: false, error: "网络异常，撤销没成功，请稍后再试" };
  }
}
