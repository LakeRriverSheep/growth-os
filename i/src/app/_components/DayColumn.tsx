"use client";
import { memo, useState, type PointerEvent as ReactPointerEvent } from "react";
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
          isToday ? "text-emerald-400" : weekend ? "text-zinc-600" : "text-zinc-500"
        }`}
      >
        {wd}
      </span>
      <span
        className={
          isToday
            ? "flex h-[22px] min-w-[22px] items-center justify-center rounded-full bg-emerald-500 px-1.5 text-[12px] font-semibold leading-none tabular-nums text-zinc-950"
            : `text-[12px] leading-none tabular-nums ${weekend ? "text-zinc-600" : "text-zinc-400"}`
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
  onBlank,
  onEdit,
  onBlockDown,
  onDrop,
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
  onBlank: (date: string, hour: number, title?: string) => void;
  onEdit: (ev: PlanEvent) => void;
  onBlockDown?: (e: ReactPointerEvent<HTMLElement>, b: DayBlock, date: string) => void;
  onDrop?: (date: string, hour: number, text: string) => void;
}) {
  const spanMin = Math.max(1, range.endMin - range.startMin);
  /** 当前展开的打包块（同一列一次只展开一个） */
  const [openKey, setOpenKey] = useState<string | null>(null);

  return (
    <div
      // data-date 是拖拽落点识别的锚：指针在哪个列上，就复制到哪一天
      data-date={date}
      className={`relative snap-start border-r border-zinc-800/60 ${
        width ? "shrink-0" : "min-w-0 flex-1"
      }`}
      style={{ ...(width ? { width } : {}), height: contentH, ...gridBackground(hourH) }}
    >
      {isToday && <div className="pointer-events-none absolute inset-0 bg-emerald-500/[0.045]" />}

      {/* 空白格：点一下就在这个整点新建；拖待办过来落到这里 */}
      {hours.map((h) => (
        <DropCell
          key={h}
          date={date}
          hour={h}
          range={range}
          spanMin={spanMin}
          onBlank={onBlank}
          onDrop={onDrop}
        />
      ))}

      {blocks.map((b) =>
        b.group ? (
          <GroupBlock
            key={b.key}
            b={b}
            hourH={hourH}
            contentH={contentH}
            open={openKey === b.key}
            onToggle={() => setOpenKey((k) => (k === b.key ? null : b.key))}
            onEdit={onEdit}
          />
        ) : (
          <TimeBlock
            key={b.key}
            b={b}
            hourH={hourH}
            dimmed={!!draggingKey && b.key === draggingKey}
            onEdit={onEdit}
            onDown={onBlockDown ? (e) => onBlockDown(e, b, date) : undefined}
          />
        ),
      )}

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
    </div>
  );
});

/** 一个整点的空白格：点击新建；拖拽待办落下时高亮并生成带标题的日程 */
function DropCell({
  date,
  hour,
  range,
  spanMin,
  onBlank,
  onDrop,
}: {
  date: string;
  hour: number;
  range: ViewRange;
  spanMin: number;
  onBlank: (date: string, hour: number, title?: string) => void;
  onDrop?: (date: string, hour: number, text: string) => void;
}) {
  const [dragOver, setDragOver] = useState(false);
  return (
    <button
      type="button"
      aria-label={`${date} ${hour} 点 新建日程`}
      className={`absolute inset-x-0 z-0 transition-colors ${
        dragOver ? "bg-emerald-500/25 ring-1 ring-inset ring-emerald-400/60" : "hover:bg-zinc-600/20"
      }`}
      style={{ top: `${pctTop(hour * 60, range)}%`, height: `${(60 / spanMin) * 100}%` }}
      onClick={() => onBlank(date, hour)}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("text/plain")) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          setDragOver(true);
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const text = e.dataTransfer.getData("text/plain");
        if (text && onDrop) onDrop(date, hour, text);
      }}
    />
  );
}

/** 日程块：实心色块（左侧 4px 主色条 + 四周 1px 描边）。
 *  不用半透明底——黑底上看不出边界，网格线还会穿透块内部。
 *  行数按块的实际像素高度决定，短块只留一行、长块才铺满三行。 */
function TimeBlock({
  b,
  hourH,
  dimmed,
  onEdit,
  onDown,
}: {
  b: DayBlock;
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
      className={`absolute z-10 overflow-hidden rounded-[6px] border pl-[10px] pr-2 py-[3px] text-left transition-opacity ${meta.bg} ${
        meta.edge
      } ${ev ? "cursor-grab active:cursor-grabbing" : "cursor-default"} ${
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
          <span className="shrink-0 tabular-nums text-white/55">
            {b.start}–{b.end}
          </span>
        </span>
      ) : (
        <>
          <span className="block truncate text-[12px] font-semibold leading-4 text-white">
            {b.title}
          </span>
          <span className="block truncate text-[11px] leading-4 tabular-nums text-white/60">
            {b.start}–{b.end}
            {showAll && b.weeks ? ` · ${b.weeks}` : ""}
          </span>
          {showSub && b.sub && (
            <span className="block truncate text-[11px] leading-4 text-white/45">{b.sub}</span>
          )}
        </>
      )}
    </button>
  );
}

/** 打包块：同一时段重叠 ≥3 个日程时收成一个块。
 *  点一下在**原地**展开一张卡片（覆盖下面的日程，不弹全局面板），再点同一个块收起。
 *  卡片优先向下展开，底部放不下就翻到块上方。 */
function GroupBlock({
  b,
  hourH,
  contentH,
  open,
  onToggle,
  onEdit,
}: {
  b: DayBlock;
  hourH: number;
  contentH: number;
  open: boolean;
  onToggle: () => void;
  onEdit: (ev: PlanEvent) => void;
}) {
  const meta = KIND_META[b.kind];
  const items = b.group ?? [];
  const px = ((toMin(b.end) - toMin(b.start)) / 60) * hourH;
  const oneLine = px < 38;

  // 估算展开卡高度，判断往哪边展开
  const estH = 46 + items.length * 52;
  const bottomPx = ((b.top + b.height) / 100) * contentH;
  const openUp = bottomPx + estH > contentH - 8 && b.top > 12;
  const cardMax = Math.min(estH, contentH * 0.72);

  return (
    <>
      <button
        type="button"
        onClick={onToggle}
        title={`${items.length} 个日程，点击展开`}
        className={`absolute z-10 overflow-hidden rounded-[6px] border pl-[10px] pr-2 py-[3px] text-left ${meta.bg} ${
          meta.edge
        } ${open ? "ring-1 ring-white/50" : ""}`}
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
            <span className="shrink-0 tabular-nums text-white/55">
              {b.start}–{b.end}
            </span>
          </span>
        ) : (
          <>
            <span className="flex items-baseline gap-1.5 overflow-hidden">
              <span className="truncate text-[12px] font-semibold leading-4 text-white">
                {b.count} 个日程
              </span>
              <span className="shrink-0 text-[11px] leading-4 text-white/50">点开</span>
            </span>
            <span className="block truncate text-[11px] leading-4 tabular-nums text-white/60">
              {b.start}–{b.end}
            </span>
            {px >= 60 && b.sub && (
              <span className="block truncate text-[11px] leading-4 text-white/45">{b.sub}</span>
            )}
          </>
        )}
      </button>

      {open && (
        <div
          className="absolute inset-x-[2px] z-40 overflow-hidden rounded-[8px] border border-zinc-600 bg-zinc-900 shadow-2xl shadow-black/80"
          style={{
            ...(openUp
              ? { bottom: `calc(${100 - b.top}% + 2px)` }
              : { top: `calc(${b.top + b.height}% + 2px)` }),
            maxHeight: cardMax,
            animation: "fadein 120ms ease-out",
          }}
        >
          <div className="flex items-center justify-between border-b border-zinc-800 px-2 py-1.5">
            <span className="text-[11px] tabular-nums text-zinc-400">
              {b.start}–{b.end} · {items.length} 个
            </span>
            <button
              type="button"
              onClick={onToggle}
              className="shrink-0 text-[11px] text-zinc-500 transition-colors hover:text-zinc-200"
            >
              收起
            </button>
          </div>
          <div className="overflow-y-auto" style={{ maxHeight: cardMax - 34 }}>
            {items.map((it) => (
              <button
                key={it.key}
                type="button"
                onClick={it.event ? () => onEdit(it.event!) : undefined}
                className={`flex w-full items-start gap-2 px-2 py-1.5 text-left ${
                  it.event ? "hover:bg-zinc-800/70" : "cursor-default"
                }`}
              >
                <span className={`mt-[5px] h-2 w-2 shrink-0 rounded-full ${KIND_META[it.kind].dot}`} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-medium leading-4 text-zinc-100">
                    {it.title}
                  </span>
                  <span className="block truncate text-[11px] leading-4 tabular-nums text-zinc-500">
                    {it.start}–{it.end}
                    {it.weeks ? ` · ${it.weeks}` : ""}
                    {it.sub ? ` · ${it.sub}` : ""}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
