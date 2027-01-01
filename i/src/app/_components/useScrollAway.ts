"use client";
import { useEffect, useState } from "react";

/**
 * 「向下滚收起顶栏、向上滚/回顶再出现」。
 *
 * - 用 capture 监听 window 的 scroll：能同时收到 window 自身滚动（/goal/fitness）和任意内部滚动容器
 *   （/planner 的 .planner-scroll、/write 日卡里的文本块）的滚动。
 * - 只比较 scrollTop：横向按天滑动（scrollLeft）不会触发收起。
 * - 收起由调用方挂在顶栏 class 上（max-h-0 + opacity-0 + overflow-hidden），这里只管状态。
 */
export function useScrollAway(enabled = true): boolean {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    const lastTop = new WeakMap<EventTarget, number>();
    const mountedAt = performance.now();
    let raf = 0;
    let cur = false;
    let next = false;

    const topOf = (t: EventTarget): number => {
      if (t === document || t === window) {
        return window.scrollY || document.documentElement.scrollTop || 0;
      }
      return (t as HTMLElement).scrollTop || 0;
    };

    const onScroll = (e: Event) => {
      const t = (e.target === document ? window : e.target) as EventTarget;
      const top = topOf(t);
      const prev = lastTop.get(t) ?? 0; // 没基线就当作从 0 开始（首帧跳着滚也能藏）
      lastTop.set(t, top);
      // 挂载后的 700ms 内只记基线不判定：/planner 首屏会程序化滚到 7:00，别一进来就把顶栏收没了
      if (performance.now() - mountedAt < 700) return;
      if (top <= 4) next = false;
      else if (top - prev > 2) next = true;
      else if (prev - top > 2) next = false;
      else return;
      if (next === cur) return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        cur = next;
        setHidden(next);
      });
    };

    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      cancelAnimationFrame(raf);
    };
  }, [enabled]);

  return hidden;
}

/** 顶栏收起/展开的过渡 class（配合 SITE_HEADER_CLASS 使用） */
export const HEADER_COLLAPSE_CLASS =
  "overflow-hidden transition-[max-height,opacity] duration-200 ease-out";
export function headerHeightClass(hidden: boolean): string {
  return hidden ? "max-h-0 opacity-0 border-transparent" : "max-h-20 opacity-100";
}

/**
 * 窗口滚动页（/goal/fitness）专用：用 transform 上移隐藏，**不折叠文档高度**。
 * 折叠高度会让 scroll anchoring 把 scrollY 拉回 52px，触发「上滚」判定 → 展开 → 再收起，形成
 * 600↔548 抖动循环。transform 不改布局，scrollY 不动，不会有这个问题。
 */
export const HEADER_SLIDE_CLASS = "transition-transform duration-200 ease-out";
export function headerSlideClass(hidden: boolean): string {
  return hidden ? "-translate-y-full" : "translate-y-0";
}
