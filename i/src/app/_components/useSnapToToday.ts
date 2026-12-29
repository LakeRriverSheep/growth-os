"use client";
import { useEffect, type RefObject } from "react";

/** 窄屏「按天吸附」横向容器的首屏定位：落到今天那一列。
 *
 *  - 容器要有 `snap-x snap-mandatory`（桌面用 `sm:snap-none` 关掉）；
 *  - 每个子列带 `data-date="YYYY-MM-DD"` 且自身是 `snap-start`；
 *  - 这里只做「首屏一次」，之后左右滑动完全交给浏览器 CSS scroll-snap，
 *    不监听 scroll、不改 scrollTop —— 和周计划同样的约束，避免惯性滑动被打断。
 */
export function useSnapToToday(
  ref: RefObject<HTMLElement | null>,
  today: string,
  ready = true,
  /** 周标识：切周 / 点「本周」时传 monday，重新定位到那一周 */
  key?: string,
) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !ready || !today) return;
    const raf = requestAnimationFrame(() => {
      // 桌面（≥sm）没有按天吸附，别动横向滚动条（饮食桌面本来就能横滑看 7 天）
      if (window.matchMedia("(min-width: 640px)").matches) return;
      const cells = el.querySelectorAll<HTMLElement>("[data-date]");
      if (!cells.length) return;
      // 本周落今天；切到别的周没有今天，就退回那一周的第一天
      const cell = el.querySelector<HTMLElement>(`[data-date="${today}"]`) ?? cells[0];
      // getBoundingClientRect 差值 + 当前 scrollLeft = 目标列的精确偏移，
      // 不依赖 offsetParent，容器有 padding / 嵌套定位时也不会算错。
      const left =
        cell.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
      if (Math.abs(el.scrollLeft - left) > 1) el.scrollLeft = left;
    });
    return () => cancelAnimationFrame(raf);
  }, [ref, today, ready, key]);
}
