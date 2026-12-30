"use client";
import { addDays, monthDayCn } from "@/lib/date";

/** 紧凑周切换：塞进页头右侧，替代原来独占一行的大按钮 */
export default function WeekNav({
  monday,
  isThisWeek,
  onShift,
  onToday,
}: {
  monday: string;
  isThisWeek: boolean;
  onShift: (n: number) => void;
  onToday: () => void;
}) {
  return (
    <div className="flex items-center gap-0.5">
      <button
        type="button"
        onClick={() => onShift(-1)}
        aria-label="上一周"
        className="flex h-11 w-11 items-center justify-center rounded-xl text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
      >
        ‹
      </button>
      <button
        type="button"
        onClick={onToday}
        title={isThisWeek ? undefined : "回到本周"}
        className="flex h-11 items-center gap-1.5 rounded-xl px-2.5 transition-colors hover:bg-zinc-800/60"
      >
        <span className="text-xs font-semibold tabular-nums">
          {monthDayCn(monday)}–{monthDayCn(addDays(monday, 6))}
        </span>
        <span className={`text-[11px] ${isThisWeek ? "text-amber-400" : "text-zinc-500"}`}>
          {isThisWeek ? "本周" : "回本周"}
        </span>
      </button>
      <button
        type="button"
        onClick={() => onShift(1)}
        aria-label="下一周"
        className="flex h-11 w-11 items-center justify-center rounded-xl text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
      >
        ›
      </button>
    </div>
  );
}
