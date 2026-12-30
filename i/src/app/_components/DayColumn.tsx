"use client";
import { memo, useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type MouseEvent as ReactMouseEvent } from "react";
import { createPortal } from "react-dom";
import { monthDayCn, toMin, weekdayCn } from "@/lib/date";
import {
  KIND_META,
  pctTop,
  type DayBlock,
  type PlanEvent,
  type ViewRange,
} from "@/lib/planner";

/** 整点实线 + 半点虚线；随每小时高度自动缩放。
 *  线刻意压暗一档（zinc-800 / zinc-900），把对比度让给日程块。 */
export function gridBackground(hourH: number) {
  return {
    backgroundImage:
      "linear-gradient(to bottom, rgb(39 39 42) 0 1px, transparent 1px)," +
      "linear-gradient(to bottom, rgb(24 24 27) 0 1px, transparent 1px)",
    backgroundSize: `100% ${hourH}px, 100% ${hourH / 2}px`,
  };
}

/** 表头单元格：周几 + 日期，今天用实心圆点出来 */
export const DayHead = memo(function DayHead({
  date,
  isToday,
  width,
}: {
  date: string;
  isToday: boolean;
  /** 窄屏给固定宽度（一屏一天）；宽屏不给，靠 flex 均分，和正文列严格对齐 */
  width?: number;
}) {
  const wd = weekdayCn(date);
  const weekend = wd === "周六" || wd === "周日";

  return (
    <div
      className={`flex flex-col items-center justify-center gap-[3px] border-r border-zinc-800/60 ${
        width ? "shrink-0" : "min-w-0 flex-1"
      } ${isToday ? "bg-emerald-500/[0.045]" : ""}`}
      style={width ? { width } : undefined}
    >
      <span
        className={`text-[11px] leading-none ${
          isToday ? "text-emerald-400" : weekend ? "text-zinc-500" : "text-zinc-400"
        }`}
      >
        {wd}
      </span>
      <span
        className={
          isToday
            ? "flex h-[22px] min-w-[22px] items-center justify-center rounded-full bg-emerald-500 px-1.5 text-[12px] font-semibold leading-none tabular-nums text-zinc-950"
            : `text-[12px] leading-none tabular-nums ${weekend ? "text-zinc-500" : "text-zinc-400"}`
        }
      >
        {monthDayCn(date)}
      </span>
    </div>
  );
});

/** 拖动落点提示：目标列上画一个虚线框，告诉你会落在几点 */
export type DropHint = { top: number; height: number; text: string };

/** 一天的列：网格线在下、日程块在上、当前时间线压在最上。
 *  memo 很关键：手机上左右滑一天只改顶栏文字，21 列不该跟着全部 reconcile，
 *  否则滑动中会掉帧、看起来像「整页重刷」。 */
export const DayColumn = memo(function DayColumn({
  date,
  blocks,
  isToday,
  nowMin,
  width,
  hourH,
  contentH,
  range,
  hours,
  hint,
  draggingKey,
  selectedKeys,
  onBlank,
  onEdit,
  onBlockDown,
  onHover,
  hoverMin,
}: {
  date: string;
  blocks: DayBlock[];
  isToday: boolean;
  nowMin: number;
  /** 窄屏给固定宽度（一屏一天）；宽屏不给，靠 flex 均分 */
  width?: number;
  hourH: number;
  contentH: number;
  /** 可视时间范围（随当周事件自适应） */
  range: ViewRange;
  /** 可视范围内的整点刻度 */
  hours: number[];
  /** 拖动中、落点在本列时给的虚线框 */
  hint?: DropHint | null;
  /** 正在被拖走的块 key（半透明，提示「它是源」） */
  draggingKey?: string | null;
  /** 框选选中的块（`${date}|${block.key}`）；没有选择时传 null，保住 memo */
  selectedKeys?: Set<string> | null;
  /** atMin = 点击处在当天时间轴上的分钟数（算默认开始时间：点击处吸附到 5 分钟） */
  onBlank: (date: string, hour: number, atMin?: number) => void;
  /** date = 用户点开这一块时所在的列；weekly 事件的单日例外要用真实日期 */
  onEdit: (ev: PlanEvent, date: string) => void;
  onBlockDown?: (e: ReactPointerEvent<HTMLElement>, b: DayBlock, date: string) => void;
  /** 指针在空白格上移动：上报原始分钟 + 光标坐标（Planner 会吸附到 5 分钟） */
  onHover?: (date: string, atMin: number | null, x: number, y: number) => void;
  /** 悬停吸附后的分钟数（只在 hover 的那一列非空），用来画横向指示线 */
  hoverMin?: number | null;
}) {
  const spanMin = Math.max(1, range.endMin - range.startMin);
  /** 当前展开的打包块（同一列一次只展开一个） */
  const [openKey, setOpenKey] = useState<string | null>(null);

  /** 指针在空白格上移动：按列内纵向位置换算分钟；落在日程块上就清掉 */
  const handleMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!onHover) return;
    const t = e.target as HTMLElement;
    if (!t.getAttribute?.("aria-label")?.includes("点 新建日程")) {
      onHover(date, null, 0, 0);
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    if (r.height <= 0) return;
    const frac = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    onHover(date, range.startMin + frac * (range.endMin - range.startMin), e.clientX, e.clientY);
  };

  return (
    <div
      // data-date 是拖拽落点识别的锚：指针在哪个列上，就复制到哪一天
      data-date={date}
      className={`relative snap-start border-r border-zinc-800/60 ${
        width ? "shrink-0" : "min-w-0 flex-1"
      }`}
      style={{ ...(width ? { width } : {}), height: contentH, ...gridBackground(hourH) }}
      onMouseMove={handleMove}
      onMouseLeave={() => onHover?.(date, null, 0, 0)}
    >
      {isToday && <div className="pointer-events-none absolute inset-0 bg-emerald-500/[0.045]" />}

      {/* 空白格：点一下就在这个整点新建日程 */}
      {hours.map((h) => (
        <DropCell
          key={h}
          date={date}
          hour={h}
          range={range}
          spanMin={spanMin}
          onBlank={onBlank}
        />
      ))}

      {blocks.map((b) => {
        const blkKey = `${date}|${b.key}`;
        const selected = !!selectedKeys?.has(blkKey);
        return b.group ? (
          <GroupBlock
            key={b.key}
            b={b}
            blkKey={blkKey}
            selected={selected}
            hourH={hourH}
            open={openKey === b.key}
            onToggle={() => setOpenKey((k) => (k === b.key ? null : b.key))}
            onEdit={(ev) => onEdit(ev, date)}
          />
        ) : (
          <TimeBlock
            key={b.key}
            b={b}
            blkKey={blkKey}
            selected={selected}
            hourH={hourH}
            dimmed={!!draggingKey && b.key === draggingKey}
            onEdit={(ev) => onEdit(ev, date)}
            onDown={onBlockDown ? (e) => onBlockDown(e, b, date) : undefined}
          />
        );
      })}

      {/* 拖动落点：虚线框 + 目标起止时间 */}
      {hint && (
        <div
          className="pointer-events-none absolute inset-x-[2px] z-20 overflow-hidden rounded-[6px] border-2 border-dashed border-emerald-400/80 bg-emerald-400/15 px-2 py-0.5"
          style={{ top: `${hint.top}%`, height: `calc(${hint.height}% - 3px)` }}
        >
          <span className="block truncate text-[11px] font-medium leading-4 tabular-nums text-emerald-100">
            {hint.text}
          </span>
        </div>
      )}

      {/* 当前时间线 */}
      {isToday && nowMin >= range.startMin && nowMin < range.endMin && (
        <div
          className="pointer-events-none absolute inset-x-0 z-20"
          style={{ top: `${pctTop(nowMin, range)}%` }}
        >
          <div className="h-[2px] -translate-y-px bg-emerald-400" />
          <div className="absolute left-0 top-1/2 h-[9px] w-[9px] -translate-y-1/2 rounded-full bg-emerald-400" />
        </div>
      )}

      {/* 悬停指示线：指针在空白格上时，在吸附到 5 分钟的位置画一条横线 */}
      {hoverMin != null && (
        <div
          className="pointer-events-none absolute inset-x-0 z-20"
          style={{ top: `${pctTop(hoverMin, range)}%` }}
        >
          <div className="h-px bg-emerald-400/40" />
        </div>
      )}
    </div>
  );
});

/** 一个整点的空白格：点击新建日程 */
function DropCell({
  date,
  hour,
  range,
  spanMin,
  onBlank,
}: {
  date: string;
  hour: number;
  range: ViewRange;
  spanMin: number;
  onBlank: (date: string, hour: number, atMin?: number) => void;
}) {
  return (
    <button
      type="button"
      aria-label={`${date} ${hour} 点 新建日程`}
      className="absolute inset-x-0 z-0 transition-colors hover:bg-zinc-600/20 focus-visible:z-20"
      style={{ top: `${pctTop(hour * 60, range)}%`, height: `${(60 / spanMin) * 100}%` }}
      onClick={(e) => {
        // 按指针在格子里的纵向位置换算分钟：默认开始时间按「整点/半点 + 格内紧接上一条」来算
        const r = e.currentTarget.getBoundingClientRect();
        const frac = r.height > 0 ? Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) : 0;
        onBlank(date, hour, hour * 60 + frac * 60);
      }}
    />
  );
}

/** 日程块：实心色块（左侧 4px 主色条 + 四周 1px 描边）。
 *  不用半透明底——黑底上看不出边界，网格线还会穿透块内部。
 *  行数按块的实际像素高度决定，短块只留一行、长块才铺满三行。 */
function TimeBlock({
  b,
  blkKey,
  selected,
  hourH,
  dimmed,
  onEdit,
  onDown,
}: {
  b: DayBlock;
  /** 框选识别用：`${date}|${b.key}` */
  blkKey: string;
  selected?: boolean;
  hourH: number;
  /** 正在被拖走：压暗，让「源」和「落点」一眼分开 */
  dimmed?: boolean;
  onEdit: (ev: PlanEvent) => void;
  onDown?: (e: ReactPointerEvent<HTMLElement>) => void;
}) {
  const meta = KIND_META[b.kind];
  const px = ((toMin(b.end) - toMin(b.start)) / 60) * hourH;
  const w = 100 / b.cols;
  const ev = b.event;

  const oneLine = px < 38;
  const showSub = px >= 60;
  const showAll = px >= 82;

  return (
    <button
      type="button"
      // 只有自己排的日程能拖；课程块（ev == null）拖了也没有可复制的记录
      onPointerDown={ev ? onDown : undefined}
      onClick={ev ? () => onEdit(ev) : undefined}
      // 框选靠它认块：课程块不可选（库里没有它）
      data-blk={ev ? blkKey : undefined}
      title={`${b.title} · ${b.start}–${b.end}${b.sub ? ` · ${b.sub}` : ""}`}
      className={`absolute overflow-hidden rounded-[6px] border pl-[10px] pr-2 py-[3px] text-left transition-opacity focus-visible:z-20 ${
        selected ? "z-[15] ring-2 ring-emerald-400 ring-offset-1 ring-offset-zinc-950" : "z-10"
      } ${meta.bg} ${meta.edge} ${ev ? "cursor-grab active:cursor-grabbing" : "cursor-default"} ${
        dimmed ? "opacity-30" : ""
      }`}
      style={{
        top: `${b.top}%`,
        height: `calc(${b.height}% - 3px)`,
        left: `calc(${b.col * w}% + 2px)`,
        width: `calc(${w}% - 4px)`,
      }}
    >
      {/* 左侧主色条：独立元素，被块的圆角裁剪，比 border-left 更可控 */}
      <span className={`pointer-events-none absolute inset-y-0 left-0 w-[4px] ${meta.dot}`} />

      {oneLine ? (
        <span className="flex items-baseline gap-1.5 overflow-hidden text-[11px] leading-4">
          <span className="truncate font-semibold text-white">{b.title}</span>
          <span className="shrink-0 tabular-nums text-white/70">
            {b.start}–{b.end}
          </span>
        </span>
      ) : (
        <>
          <span className="block truncate text-[12px] font-semibold leading-4 text-white">
            {b.title}
          </span>
          <span className="block truncate text-[11px] leading-4 tabular-nums text-white/70">
            {b.start}–{b.end}
            {showAll && b.weeks ? ` · ${b.weeks}` : ""}
          </span>
          {showSub && b.sub && (
            <span className="block truncate text-[11px] leading-4 text-white/60">{b.sub}</span>
          )}
        </>
      )}
    </button>
  );
}

/** 打包块：同一时段重叠 ≥3 个日程时收成一个块。
 *  点一下展开一张卡片，**盖在这个块自己身上**（不往下挤、不弹全局面板），再点一次收起。
 *  卡片用 portal + position:fixed 定位，所以能横向溢出到相邻日期列、纵向盖住其他日程，
 *  只受视口边界约束。 */
function GroupBlock({
  b,
  blkKey,
  selected,
  hourH,
  open,
  onToggle,
  onEdit,
}: {
  b: DayBlock;
  /** 框选识别用：`${date}|${b.key}` */
  blkKey: string;
  selected?: boolean;
  hourH: number;
  open: boolean;
  onToggle: () => void;
  onEdit: (ev: PlanEvent) => void;
}) {
  const meta = KIND_META[b.kind];
  const items = b.group ?? [];
  const hasEvent = items.some((it) => it.event);
  const px = ((toMin(b.end) - toMin(b.start)) / 60) * hourH;
  const oneLine = px < 38;

  const btnRef = useRef<HTMLButtonElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const wasOpen = useRef(false);
  const [pos, setPos] = useState<{
    left: number;
    top: number;
    width: number;
    maxH: number;
    minH: number;
  } | null>(null);

  /** 贴着块的顶部对齐 → 卡片直接压在这个块上；块靠边时钳进视口内。
   *  高度下限 = 块本身的高度，保证整个打包块被盖住、不漏边。 */
  const measure = useCallback(() => {
    const el = btnRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // 手机上一天占满整屏时，块本身就接近全宽 —— 卡片干脆贴边铺满，别留一条不对称的缝
    const nearFull = r.width > vw * 0.7;
    const width = nearFull ? vw - 4 : Math.min(Math.max(340, r.width + 10), vw - 12);
    // 估算卡片高度：头部 54 + 每行 48
    const estH = 54 + items.length * 48;
    const maxH = Math.min(Math.max(estH, r.height + 8), vh - 88);
    const minH = Math.min(r.height, maxH);
    let left = nearFull ? 2 : r.left + r.width / 2 - width / 2;
    if (!nearFull) {
      left = Math.max(12, Math.min(left, vw - width - 12));
      // 横向也必须盖住这个块：居中会露出块的左右边，必要时贴着视口边挪过去
      left = Math.max(2, Math.min(left, r.left, vw - width - 2));
      if (left + width < r.right) left = Math.max(2, Math.min(r.right - width, vw - width - 2));
    }
    // 和块顶对齐（覆盖它），但不许顶进页面顶部那条 header
    let top = Math.max(64, r.top);
    top = Math.max(64, Math.min(top, vh - maxH - 12));
    setPos({ left, top, width, maxH, minH });
  }, [items.length]);

  useEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    measure();
    // 滚动/旋屏时跟着块走（capture 才能收到内层滚动容器的 scroll）
    const onMove = () => measure();
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [open, measure]);

  /** 点卡片外面 / 按 Esc 也收起，省得还得回头找那个「收起」 */
  useEffect(() => {
    if (!open) return;
    const onDown = (e: Event) => {
      const card = cardRef.current;
      if (!card || card.contains(e.target as Node)) return;
      const btn = btnRef.current;
      if (btn && btn.contains(e.target as Node)) return;
      onToggle();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onToggle();
    };
    // 延后一帧再挂，避免把「刚打开的这一下 pointerdown」当成点外部
    const t = window.setTimeout(() => {
      document.addEventListener("pointerdown", onDown, true);
      document.addEventListener("keydown", onKey);
    }, 0);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onToggle]);

  /** 展开后把焦点交给卡片里的「收起」，关闭后还给块本身：键盘/读屏用户不会丢位置 */
  useEffect(() => {
    if (open && pos) {
      if (!wasOpen.current) {
        wasOpen.current = true;
        closeBtnRef.current?.focus();
      }
    } else if (!open && wasOpen.current) {
      wasOpen.current = false;
      btnRef.current?.focus();
    }
  }, [open, pos]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={onToggle}
        title={`${items.length} 个日程，点击展开`}
        data-blk={hasEvent ? blkKey : undefined}
        className={`absolute overflow-hidden rounded-[6px] border pl-[10px] pr-2 py-[3px] text-left focus-visible:z-20 ${
          selected
            ? "z-[15] ring-2 ring-emerald-400 ring-offset-1 ring-offset-zinc-950"
            : `z-10 ${open ? "ring-1 ring-white/50" : ""}`
        } ${meta.bg} ${meta.edge}`}
        style={{
          top: `${b.top}%`,
          height: `calc(${b.height}% - 3px)`,
          left: "2px",
          width: "calc(100% - 4px)",
        }}
      >
        <span className={`pointer-events-none absolute inset-y-0 left-0 w-[4px] ${meta.dot}`} />

        {oneLine ? (
          <span className="flex items-baseline gap-1.5 overflow-hidden text-[11px] leading-4">
            <span className="truncate font-semibold text-white">{b.count} 个日程</span>
            <span className="shrink-0 tabular-nums text-white/70">
              {b.start}–{b.end}
            </span>
          </span>
        ) : (
          <>
            <span className="flex items-baseline gap-1.5 overflow-hidden">
              <span className="truncate text-[12px] font-semibold leading-4 text-white">
                {b.count} 个日程
              </span>
              <span className="shrink-0 text-[11px] leading-4 text-white/70">点开</span>
            </span>
            <span className="block truncate text-[11px] leading-4 tabular-nums text-white/70">
              {b.start}–{b.end}
            </span>
            {px >= 60 && b.sub && (
              <span className="block truncate text-[11px] leading-4 text-white/60">{b.sub}</span>
            )}
          </>
        )}
      </button>

      {open && pos
        ? createPortal(
            <div
              ref={cardRef}
              role="dialog"
              aria-label={`${items.length} 个日程详情`}
              className="fixed z-[80] flex flex-col overflow-hidden rounded-[10px] border border-zinc-600 bg-zinc-900 shadow-2xl shadow-black/90"
              style={{
                left: pos.left,
                top: pos.top,
                width: pos.width,
                minHeight: pos.minH,
                maxHeight: pos.maxH,
                animation: "fadein 120ms ease-out",
              }}
            >
              <div className="flex items-center justify-between gap-2 border-b border-zinc-800 px-3 py-2">
                <span className="truncate text-[11px] tabular-nums text-zinc-400">
                  {b.start}–{b.end} · {items.length} 个
                </span>
                <button
                  ref={closeBtnRef}
                  type="button"
                  onClick={onToggle}
                  className="flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-lg px-2 text-[11px] text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
                >
                  收起
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto" style={{ maxHeight: pos.maxH - 53 }}>
                {items.map((it) => (
                  <button
                    key={it.key}
                    type="button"
                    onClick={
                      it.event
                        ? () => {
                            // 先收起卡片再开编辑面板，否则卡片(z-80)会盖在编辑面板(z-50)上面
                            onToggle();
                            onEdit(it.event!);
                          }
                        : undefined
                    }
                    className={`flex min-h-11 w-full items-start gap-2 px-3 py-2 text-left focus-visible:-outline-offset-2 ${
                      it.event ? "hover:bg-zinc-800/70" : "cursor-default"
                    }`}
                  >
                    <span
                      className={`mt-[5px] h-2 w-2 shrink-0 rounded-full ${KIND_META[it.kind].dot}`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[12px] font-medium leading-4 text-zinc-100 [overflow-wrap:anywhere]">
                        {it.title}
                      </span>
                      <span className="block text-[11px] leading-4 tabular-nums text-zinc-400 [overflow-wrap:anywhere]">
                        {it.start}–{it.end}
                        {it.weeks ? ` · ${it.weeks}` : ""}
                        {it.sub ? ` · ${it.sub}` : ""}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
