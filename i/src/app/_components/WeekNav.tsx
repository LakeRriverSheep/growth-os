"use client";
import { addDays, monthDayCn } from "@/lib/date";

/** 紧凑周切换：塞进页头右侧。
 *  手机更紧凑（窄箭头 + 只留日期范围，非本周日期用琥珀色提示可点回本周）；桌面（≥sm）保持原样。 */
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
        className="flex h-11 w-8 items-center justify-center rounded-lg text-[15px] text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-100 sm:w-11 sm:rounded-xl"
      >
        ‹
      </button>
      <button
        type="button"
        onClick={onToday}
        aria-label={isThisWeek ? "本周" : "回到本周"}
        title={isThisWeek ? undefined : "回到本周"}
        className="flex h-11 items-center gap-1.5 rounded-lg px-1.5 transition-colors hover:bg-zinc-800/60 sm:rounded-xl sm:px-2.5"
      >
        <span
          className={`text-[12px] font-semibold tabular-nums sm:text-xs ${
            isThisWeek ? "" : "text-amber-300 sm:text-zinc-100"
          }`}
        >
          {monthDayCn(monday)}–{monthDayCn(addDays(monday, 6))}
        </span>
        <span
          className={`hidden text-[11px] sm:inline ${isThisWeek ? "text-amber-400" : "text-zinc-500"}`}
        >
          {isThisWeek ? "本周" : "回本周"}
        </span>
      </button>
      <button
        type="button"
        onClick={() => onShift(1)}
        aria-label="下一周"
        className="flex h-11 w-8 items-center justify-center rounded-lg text-[15px] text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-100 sm:w-11 sm:rounded-xl"
      >
        ›
      </button>
    </div>
  );
}
