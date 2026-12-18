"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { PlanEvent } from "@/lib/planner";

/** 块里的一个日程（date = 所在那一列的真实日期） */
export type MarqueeEvent = { date: string; ev: PlanEvent };
/** 一个被选中的可视块（单个日程块，或打包块里的全部日程） */
export type MarqueeItem = { key: string; events: MarqueeEvent[] };

type Box = { left: number; top: number; width: number; height: number };
type Drag = {
  /** 起点固定在内容坐标系里（＋scrollTop/scrollLeft）：自动滚动时选框跟着内容走，已扫过的块不会漏掉 */
  cx0: number;
  cy0: number;
  /** 按下时的视口坐标（只用来判断「拖开了没有」） */
  x0: number;
  y0: number;
  /** 当前指针位置（视口坐标，靠边自动滚动用） */
  x: number;
  y: number;
  active: boolean;
  /** 按下前已有的选择，Esc 取消时用来还原 */
  before: MarqueeItem[];
};

/** 超过这个像素才算「拖」，否则当成普通点击（点空白新建日程） */
const START_PX = 5;
/** 靠边自动滚动触发带（px） */
const EDGE = 48;
/** 松手后这段时间内的 click 视为框选的收尾，不再触发「新建日程」 */
const CLICK_GUARD_MS = 320;

/**
 * 周计划框选：鼠标从空白处按下并拖动 → 画选框 → 扫到的日程块高亮选中。
 * 只认鼠标（touch / pen 不参与，手机上的横滑留给切天手势）。
 * 日程块自己的拖拽在 pointerdown 时 stopPropagation 了，所以从块上按下仍是「拖走/复制」。
 */
export function useMarqueeSelect({
  scroller,
  index,
}: {
  scroller: React.RefObject<HTMLDivElement | null>;
  /** domKey（`${date}|${block.key}`）→ 该块的日程；课程块 / 纯装饰不入表 */
  index: Map<string, MarqueeEvent[]>;
}) {
  const indexRef = useRef(index);
  useEffect(() => {
    indexRef.current = index;
  }, [index]);

  const [items, setItems] = useState<MarqueeItem[]>([]);
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const [box, setBox] = useState<Box | null>(null);
  const drag = useRef<Drag | null>(null);
  const raf = useRef(0);
  const scrollRaf = useRef(0);
  const guardUntil = useRef(0);
  const offs = useRef<Array<() => void>>([]);

  /** 按当前指针位置重算选框和命中的块 */
  const apply = useCallback(() => {
    const d = drag.current;
    const el = scroller.current;
    if (!d || !d.active || !el) return;
    const sr = el.getBoundingClientRect();
    // 内容坐标下的两点 → 选框
    const curX = d.x - sr.left + el.scrollLeft;
    const curY = d.y - sr.top + el.scrollTop;
    const left = Math.min(d.cx0, curX);
    const right = Math.max(d.cx0, curX);
    const top = Math.min(d.cy0, curY);
    const bottom = Math.max(d.cy0, curY);
    // 换回视口坐标（画框 + 和 DOM 的 getBoundingClientRect 比较，两边都基于当前滚动量，等价）
    const vLeft = left - el.scrollLeft + sr.left;
    const vTop = top - el.scrollTop + sr.top;
    const vRight = right - el.scrollLeft + sr.left;
    const vBottom = bottom - el.scrollTop + sr.top;
    setBox((prev) =>
      prev && prev.left === vLeft && prev.top === vTop && prev.width === vRight - vLeft && prev.height === vBottom - vTop
        ? prev
        : { left: vLeft, top: vTop, width: vRight - vLeft, height: vBottom - vTop },
    );
    const picked: MarqueeItem[] = [];
    // 命中判定按「列」算：框横向扫到的每一列里，纵向相交的块都算选中。
    // 不按块自己的矩形求交——一列里日程和课程重叠时会被挤成左右半列，
    // 竖着拖一条时间线时会从两半之间 2px 的缝里穿过去，看上去「框到了却没选上」。
    for (const col of el.querySelectorAll<HTMLElement>("[data-date]")) {
      const cr = col.getBoundingClientRect();
      if (cr.right < vLeft || cr.left > vRight) continue;
      for (const n of col.querySelectorAll<HTMLElement>("[data-blk]")) {
        const r = n.getBoundingClientRect();
        if (r.bottom < vTop || r.top > vBottom) continue;
        const key = n.dataset.blk;
        const evs = key ? indexRef.current.get(key) : undefined;
        if (key && evs && evs.length) picked.push({ key, events: evs });
      }
    }
    setItems((prev) =>
      prev.length === picked.length && prev.every((p, i) => p.key === picked[i].key) ? prev : picked,
    );
  }, [scroller]);

  /** 拖到边缘自动滚动（纵向 + 窄屏横向），跟块拖拽同一套手感 */
  // eslint-disable-next-line react-hooks/immutability -- 与 useBlockDrag 同一做法：直接驱动滚动容器
  const tick = useCallback(() => {
    const d = drag.current;
    const el = scroller.current;
    if (!d || !d.active || !el) {
      scrollRaf.current = 0;
      return;
    }
    const r = el.getBoundingClientRect();
    let dx = 0;
    let dy = 0;
    if (d.y < r.top + EDGE) dy = -Math.min(18, (r.top + EDGE - d.y) / 2);
    else if (d.y > r.bottom - EDGE) dy = Math.min(18, (d.y - (r.bottom - EDGE)) / 2);
    if (d.x < r.left + EDGE) dx = -Math.min(18, (r.left + EDGE - d.x) / 2);
    else if (d.x > r.right - EDGE) dx = Math.min(18, (d.x - (r.right - EDGE)) / 2);
    if (dx || dy) {
      // eslint-disable-next-line react-hooks/immutability -- 同上：滚动容器就是要被这样写的
      el.scrollTop += dy;
      el.scrollLeft += dx;
      apply();
    }
    // eslint-disable-next-line react-hooks/immutability -- rAF 自引用递归
    scrollRaf.current = requestAnimationFrame(tick);
  }, [apply, scroller]);

  const end = useCallback((commit: boolean) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    for (const off of offs.current) off();
    offs.current = [];
    if (raf.current) {
      cancelAnimationFrame(raf.current);
      raf.current = 0;
    }
    if (scrollRaf.current) {
      cancelAnimationFrame(scrollRaf.current);
      scrollRaf.current = 0;
    }
    document.body.style.cursor = "";
    setBox(null);

    if (d.active) {
      // 真拖过：吃掉紧接着的 click，别顺手弹出「新建日程」
      guardUntil.current = performance.now() + CLICK_GUARD_MS;
      if (!commit) setItems(d.before);
      return;
    }
    // 只是点了一下空白：有选择就清掉，并挡掉这次「新建」
    if (d.before.length > 0) {
      guardUntil.current = performance.now() + CLICK_GUARD_MS;
      setItems([]);
    }
  }, []);

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      if (drag.current) return;
      const target = e.target as HTMLElement | null;
      // 只从某一天的列里起手（左侧时间轴、滚动条不算）
      if (!target?.closest?.("[data-date]")) return;
      const el = scroller.current;
      if (!el) return;
      const sr = el.getBoundingClientRect();

      drag.current = {
        cx0: e.clientX - sr.left + el.scrollLeft,
        cy0: e.clientY - sr.top + el.scrollTop,
        x0: e.clientX,
        y0: e.clientY,
        x: e.clientX,
        y: e.clientY,
        active: false,
        before: itemsRef.current,
      };

      const schedule = () => {
        if (!raf.current) {
          raf.current = requestAnimationFrame(() => {
            raf.current = 0;
            apply();
          });
        }
      };
      const onMove = (evt: PointerEvent) => {
        const d = drag.current;
        if (!d) return;
        d.x = evt.clientX;
        d.y = evt.clientY;
        if (!d.active) {
          if (Math.abs(d.x - d.x0) + Math.abs(d.y - d.y0) < START_PX) return;
          d.active = true;
          document.body.style.cursor = "crosshair";
          if (!scrollRaf.current) scrollRaf.current = requestAnimationFrame(tick);
        }
        schedule();
      };
      const onUp = () => end(true);
      const onCancel = () => end(false);
      const onKey = (evt: KeyboardEvent) => {
        if (evt.key === "Escape") {
          evt.preventDefault();
          end(false);
        }
      };
      const onScroll = () => schedule();

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      window.addEventListener("keydown", onKey);
      el.addEventListener("scroll", onScroll, { passive: true });
      offs.current.push(() => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("keydown", onKey);
        el.removeEventListener("scroll", onScroll);
      });
    },
    [apply, end, scroller, tick],
  );

  /** 框选收尾后紧跟着的那次 click 要忽略 */
  const consumeClick = useCallback(() => {
    if (performance.now() < guardUntil.current) {
      guardUntil.current = 0;
      return true;
    }
    return false;
  }, []);

  const clear = useCallback(() => setItems([]), []);

  const selectedKeys = useMemo(
    () => (items.length ? new Set(items.map((i) => i.key)) : null),
    [items],
  );

  const count = useMemo(() => items.reduce((n, i) => n + i.events.length, 0), [items]);
  const hasWeekly = useMemo(
    () => items.some((i) => i.events.some((x) => x.ev.weekly)),
    [items],
  );

  /** 卸载兜底 */
  useEffect(
    () => () => {
      drag.current = null;
      for (const off of offs.current) off();
      offs.current = [];
      if (raf.current) cancelAnimationFrame(raf.current);
      if (scrollRaf.current) cancelAnimationFrame(scrollRaf.current);
    },
    [],
  );

  return { items, count, hasWeekly, selectedKeys, box, onPointerDown, clear, consumeClick };
}
