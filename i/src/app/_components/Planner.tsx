"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SITE_HEADER_CLASS, SITE_HEADER_INNER_CLASS } from "./PageHeader";
import BackButton from "./ui/BackButton";
import { HEADER_COLLAPSE_CLASS, headerHeightClass, useScrollAway } from "./useScrollAway";
import {
  addDays,
  fromMin,
  mondayOf,
  monthDayCn,
  parseYmd,
  termWeek,
  todayYmd,
  toMin,
  weekdayCn,
} from "@/lib/date";
import { coursesOnDate } from "@/lib/schedule";
import {
  DAY_END_MIN,
  DAY_START_MIN,
  FULL_RANGE,
  KIND_META,
  buildDay,
  hoursInRange,
  snapNewStart,
  pctHeight,
  pctTop,
  type EventKind,
  type EventOverride,
  type PlanEvent,
} from "@/lib/planner";
import EventSheet, { type SheetPayload, type SheetState } from "./EventSheet";
import VoicePanel from "./VoicePanel";
import { DayColumn, DayHead } from "./DayColumn";
import { useBlockDrag, type DropResult } from "./useBlockDrag";
import { useMarqueeSelect, type MarqueeEvent } from "./useMarqueeSelect";
import { newUndoGroup, UNDO_EVENT } from "@/lib/undoClient";

/** 前后各缓冲一周：手机上左右滑动时不至于一滑就出头 */
const PAD = 7;
const TOTAL = 21;
const AXIS_W = 56; // 左侧时间轴宽度
const HEAD_H = 52; // 表头行高度
/** 每小时格子最小高度：低于这个就太挤了，宁可纵向滚动。事件少时格子会放大填满屏幕。 */
const MIN_FLEX_HOUR = 80;
/** 每小时格子最大高度：事件少、屏幕高时也不超过这个，避免一格顶满半屏 */
const MAX_HOUR = 168;
const NARROW_W = 768; // 窄于此宽度：一屏一天，左右滑动

type Layout = { w: number; h: number; narrow: boolean; sbw: number };

/** 拖拽复制的落点：还没写入，等用户选「只这一个地方」还是「这一个及以后每周」 */
type PasteOffer = {
  date: string;
  start: string;
  end: string;
  title: string;
  kind: EventKind;
  note: string;
  /** 每周重复时沿用的截止日（源 weekly 有截止且落点还在范围内） */
  until?: string;
  /** 提示文案：周一 12-21 07:00–08:00 */
  when: string;
};

function hourLabel(h: number): string {
  return `${String(h).padStart(2, "0")}:00`;
}

function hourMinLabel(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

export default function Planner() {
  const headerHidden = useScrollAway();
  const [anchor, setAnchor] = useState("");
  const [today, setToday] = useState("");
  const [nowMin, setNowMin] = useState(-1);
  const [events, setEvents] = useState<PlanEvent[]>([]);
  const [overrides, setOverrides] = useState<EventOverride[]>([]);
  const [version, setVersion] = useState(0);
  const [sheet, setSheet] = useState<SheetState | null>(null);
  /** 拖拽复制松手后的待选粘贴范围 */
  const [paste, setPaste] = useState<PasteOffer | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [layout, setLayout] = useState<Layout>({
    w: 0,
    h: 0,
    narrow: false,
    sbw: 0,
  });
  const [focusIdx, setFocusIdx] = useState(PAD);
  // overview=true：手机窄屏也缩成整周 7 列概览（双指捏合切换）；false 回到一屏一天
  const [overview, setOverview] = useState(false);

  /** 悬停在空白格上时，显示的时间提示（吸附到 5 分钟）与光标坐标 */
  const [hover, setHover] = useState<{ date: string; min: number; x: number; y: number } | null>(
    null,
  );

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const resizeObs = useRef<ResizeObserver | null>(null);
  const headRef = useRef<HTMLDivElement | null>(null);
  const didPinScroll = useRef(false);
  const didPinX = useRef(false);
  /** 当前正在看的是第几列。用 ref 而不是 state 读，尺寸变化重排时才不会把视图弹回周一 */
  const focusIdxRef = useRef(PAD);
  const wantDateRef = useRef<string | null>(null);

  // 量容器：宽度决定是否窄屏，高度决定每小时多高。
  // 用回调 ref 而不是 useLayoutEffect([])：首帧 anchor 还没值、滚动容器尚未挂载，
  // 一次性 effect 会量到 null 之后再也不会重跑。
  const attachScroll = useCallback((el: HTMLDivElement | null) => {
    scrollRef.current = el;
    resizeObs.current?.disconnect();
    if (!el) return;

    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || !h) return;
      // 纵向滚动条宽度：表头在滚动容器外，要自己留出这条缝才能和正文列对齐
      const sbw = Math.max(0, el.offsetWidth - el.clientWidth);
      setLayout((prev) => {
        const narrow = w < NARROW_W;
        if (prev.w === w && prev.h === h && prev.narrow === narrow && prev.sbw === sbw) {
          return prev;
        }
        return { w, h, narrow, sbw };
      });
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    resizeObs.current = ro;
  }, []);

  // 客户端时间：只在挂载后取，避免服务端渲染水合不一致
  useEffect(() => {
    const first = new Date();
    setToday(todayYmd(first));
    setAnchor(todayYmd(first));
    setNowMin(first.getHours() * 60 + first.getMinutes());
    const id = setInterval(() => {
      const d = new Date();
      setNowMin(d.getHours() * 60 + d.getMinutes());
      setToday(todayYmd(d));
    }, 30000);
    return () => clearInterval(id);
  }, []);

  const monday = anchor ? mondayOf(anchor) : "";

  const days = useMemo(() => {
    if (!monday) return [] as string[];
    const start = addDays(monday, -PAD);
    return Array.from({ length: TOTAL }, (_, i) => addDays(start, i));
  }, [monday]);

  // 拉取「本周 ± 1 周」范围内的日程（每周重复的会一并返回）
  useEffect(() => {
    if (!monday) return;
    let alive = true;
    const from = addDays(monday, -PAD);
    const to = addDays(monday, PAD + 6);
    fetch(`/api/events?from=${from}&to=${to}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive || !d) return;
        setEvents(Array.isArray(d.events) ? (d.events as PlanEvent[]) : []);
        setOverrides(Array.isArray(d.overrides) ? (d.overrides as EventOverride[]) : []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [monday, version]);

  // 全局撤销：库里数据被还原了，重新拉一遍本周日程（不重置滚动位置 / 当前查看的那天）
  useEffect(() => {
    const onUndo = () => setVersion((v) => v + 1);
    window.addEventListener(UNDO_EVENT, onUndo);
    return () => window.removeEventListener(UNDO_EVENT, onUndo);
  }, []);

  /** 有效窄屏：手机且不在整周概览模式时，才一屏一天横滑切天 */
  const narrow = layout.narrow && !overview;

  const colW = useMemo(() => {
    if (!layout.w) return 0;
    const inner = Math.max(0, layout.w - AXIS_W);
    return narrow ? Math.max(200, inner) : 0;
  }, [layout.w, narrow]);

  /** 桌面上只渲染本周 7 列（横滑交给手机）；手机 overview 模式下也缩成 7 列整周概览 */
  const cols = useMemo(
    () => (narrow ? days : days.slice(PAD, PAD + 7)),
    [days, narrow],
  );

  /** 时间轴固定为整天 06:00–24:00，格子高度随屏幕填满 */
  const viewRange = FULL_RANGE;
  const rangeHours = (viewRange.endMin - viewRange.startMin) / 60;

  /** 每小时格子高度：以填满屏幕为基准，但夹在 [MIN_FLEX_HOUR, MAX_HOUR] 之间 */
  const hourH = useMemo(() => {
    if (!layout.h) return MIN_FLEX_HOUR;
    return Math.min(MAX_HOUR, Math.max(MIN_FLEX_HOUR, layout.h / rangeHours));
  }, [layout.h, rangeHours]);

  const contentH = hourH * rangeHours;

  /** 时间轴整点刻度（跟着可视范围走） */
  const hours = useMemo(() => hoursInRange(viewRange), [viewRange]);

  const board = useMemo(
    () =>
      cols.map((d) => ({
        date: d,
        blocks: buildDay(d, coursesOnDate(d), events, hourH, viewRange, overrides),
      })),
    [cols, events, hourH, viewRange, overrides],
  );

  /** 框选索引：dom 块 key（`${date}|${block.key}`）→ 这个块里能删的日程。
   *  打包块展开成里面所有自己排的日程；课程块不入表（不可选）。 */
  const blockIndex = useMemo(() => {
    const map = new Map<string, MarqueeEvent[]>();
    for (const { date, blocks } of board) {
      for (const b of blocks) {
        const key = `${date}|${b.key}`;
        if (b.group) {
          const evs: MarqueeEvent[] = [];
          for (const g of b.group) if (g.event) evs.push({ date, ev: g.event });
          if (evs.length) map.set(key, evs);
        } else if (b.event) {
          map.set(key, [{ date, ev: b.event }]);
        }
      }
    }
    return map;
  }, [board]);

  const {
    items: selItems,
    count: selCount,
    hasWeekly,
    selectedKeys,
    box: marqueeBox,
    onPointerDown: marqueeDown,
    clear: clearSel,
    consumeClick: consumeMarqueeClick,
  } = useMarqueeSelect({ scroller: scrollRef, index: blockIndex });

  /** 整周最早的一个日程开始时间（用于首屏滚动定位） */
  const earliestMin = useMemo(() => {
    let m = DAY_END_MIN;
    for (const { blocks } of board) {
      for (const b of blocks) m = Math.min(m, toMin(b.start));
    }
    return m;
  }, [board]);

  const jumpTo = useCallback(
    (min: number, smooth: boolean) => {
      const el = scrollRef.current;
      if (!el) return;
      const target = Math.max(viewRange.startMin, min);
      el.scrollTo({
        top: ((target - viewRange.startMin) / 60) * hourH,
        behavior: smooth ? "smooth" : "auto",
      });
    },
    [hourH, viewRange.startMin],
  );

  // 首屏纵向定位：**只在进入页面时做一次**。
  // 手机左右滑切天是纯横向平移，绝不能在换天时改 scrollTop：
  // 这个容器是 snap-x snap-mandatory，一次纵向 scrollTo 会让浏览器重新吸附横向位置，
  // 打断正在进行的惯性滑动，表现出来就是「整个画面突然闪一下」。
  // 之后只有「今天」按钮会显式调用 jumpTo；切周走 anchor 变化，也不会在这里动滚动条。
  useEffect(() => {
    if (!layout.h || !anchor || didPinScroll.current) return;
    didPinScroll.current = true;
    const first = Number.isFinite(earliestMin) ? earliestMin : 7 * 60;
    jumpTo(Math.min(7 * 60, first - 30), false);
  }, [layout.h, anchor, earliestMin, jumpTo]);

  const syncHead = useCallback((sl: number) => {
    const h = headRef.current;
    if (h) h.style.transform = sl ? `translateX(${-sl}px)` : "";
  }, []);

  // 窄屏横向定位：只在「首屏」和「明确指定目标（今天 / 切周）」时动 scrollLeft。
  // 之前这里在任何 deps 变化（colW 变＝手机地址栏收起、旋转屏幕）时都无条件回到 PAD＝本周一，
  // 滑动中突然跳回周一，看起来就是整页被刷新了。现在一律保持当前正在看的那一天。
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !narrow || !colW) return;
    const raf = requestAnimationFrame(() => {
      const wanted = wantDateRef.current;
      // 水合后的第一帧 today 还是空串，先别定位，等下一轮拿到真实日期再落到「今天」
      if (!wanted && !didPinX.current && !today) return;
      // 首屏定位到今天；之后不管因为什么原因重跑，都保持 focusIdx 指向的那天
      const target = wanted ?? (didPinX.current ? days[focusIdxRef.current] : today);
      let i = target ? days.indexOf(target) : -1;
      if (i < 0) i = PAD;
      wantDateRef.current = null;
      didPinX.current = true;
      focusIdxRef.current = i;
      const left = i * colW;
      // 已经在正确位置就别再写 scrollLeft：惯性滑动中写一次就会把它打断
      if (Math.abs(el.scrollLeft - left) > 1) el.scrollLeft = left;
      setFocusIdx((prev) => (prev === i ? prev : i));
      syncHead(el.scrollLeft);
    });
    return () => cancelAnimationFrame(raf);
  }, [monday, narrow, colW, days, syncHead, today]);

  // 宽屏：没有横向滚动，表头别留位移
  useEffect(() => {
    if (!narrow) syncHead(0);
  }, [narrow, syncHead]);

  // 横向滚动：表头跟手平移；只在跨过一整天时才更新状态（避免每帧重渲染）
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        syncHead(el.scrollLeft);
        if (!narrow || !colW) return;
        const i = Math.max(0, Math.min(TOTAL - 1, Math.round(el.scrollLeft / colW)));
        focusIdxRef.current = i;
        setFocusIdx((prev) => (prev === i ? prev : i));
      });
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
    };
  }, [narrow, colW, syncHead]);

  const focusDate = days[focusIdx] ?? monday;

  /** 当前时间落在可视范围内时，时间轴上给一个绿标，和列里的时间线对上 */
  const nowVisible =
    !!today && cols.includes(today) && nowMin >= viewRange.startMin && nowMin < viewRange.endMin;

  const openNew = useCallback((date: string, startMin: number, title?: string) => {
    setPaste(null);
    // 默认时长 1 小时；轴尾 24:00 存不进去（<input type="time"> 不接受 "24:00"），压到 23:59
    const s = Math.max(DAY_START_MIN, Math.min(startMin, DAY_END_MIN - 2));
    const e = Math.min(s + 60, DAY_END_MIN - 1);
    setSheet({
      mode: "new",
      date,
      start: fromMin(s),
      end: fromMin(e),
      title,
    });
  }, []);

  /** 点空白新建：默认开始时间按点击处吸附到 5 分钟（和悬停提示一致，所见即所点）。
   *  刚框选完 / 刚清空选择的那一下要吃掉，别弹新建窗 */
  const handleBlank = useCallback(
    (date: string, hour: number, atMin?: number) => {
      if (consumeMarqueeClick()) return;
      openNew(date, snapNewStart(atMin ?? hour * 60));
    },
    [consumeMarqueeClick, openNew],
  );

  /** 指针在空白格上移动：把坐标吸附成 5 分钟，存下来给时间提示 / 指示线用 */
  const handleHover = useCallback(
    (date: string, atMin: number | null, x?: number, y?: number) => {
      if (atMin === null || x === undefined || y === undefined) {
        setHover(null);
        return;
      }
      setHover({ date, min: snapNewStart(atMin), x, y });
    },
    [],
  );

  /** scope.day = 只改这一天；scope.from = 从这一天起改（拆分，过去完全不动） */
  async function handleSave(p: SheetPayload, scope: { day?: string; from?: string } = {}) {
    const id = sheet?.mode === "edit" ? sheet.event.id : 0;
    const res = await fetch("/api/events", {
      method: id ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        id ? { id, ...p, scopeDate: scope.day, fromDate: scope.from, today } : p,
      ),
    });
    if (!res.ok) {
      const msg = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(msg?.error || "保存失败，请稍后重试");
    }
    setVersion((v) => v + 1);
  }

  /** date = 仅这一天隐藏；fromDate = 删这天及以后；都不带 = 整条删（weekly 已开始的只删未来） */
  async function handleDelete(id: number, opts: { date?: string; fromDate?: string } = {}) {
    const q = new URLSearchParams({ id: String(id), today });
    if (opts.date) q.set("date", opts.date);
    if (opts.fromDate) q.set("fromDate", opts.fromDate);
    const res = await fetch(`/api/events?${q}`, { method: "DELETE" });
    if (!res.ok) {
      const msg = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(msg?.error || "删除失败，请稍后重试");
    }
    setVersion((v) => v + 1);
  }

  // ── 拖拽：块拖到另一天／另一时段 ───────────────────────────
  const [toast, setToast] = useState<{ text: string; undoId?: number } | null>(null);

  /** 落点：默认复制（源块不动），按住 Shift 才是移动。
   *  复制不直接写入：先让用户选「只这一个地方」还是「这一个及以后每周」。 */
  const commitDrop = useCallback(async (r: DropResult) => {
    setPaste(null);
    setToast(null);
    const start = fromMin(r.startMin);
    // 轴尾 24:00 存不进去（TIME_RE 只认 00–23），压到 23:59
    const end = fromMin(Math.min(r.startMin + r.durMin, DAY_END_MIN - 1));
    const when = `${weekdayCn(r.date)} ${monthDayCn(r.date)} ${start}–${end}`;
    const body = {
      date: r.date,
      start,
      end,
      title: r.ev.title,
      kind: r.ev.kind,
      note: r.ev.note,
    };

    if (r.mode === "move") {
      // 每周重复：拖动只移动「这一天的 occurrence」。整条系列请用编辑弹窗的
      // 「这天及以后」（那也不会动到过去），避免拖一下把历史一起改掉。
      if (r.ev.weekly) {
        let ok = false;
        if (r.date === r.fromDate) {
          // 同一天改时间：写这一天的单日例外
          const res = await fetch("/api/events", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              id: r.ev.id,
              date: r.ev.date,
              start,
              end,
              title: r.ev.title,
              kind: r.ev.kind,
              note: r.ev.note,
              weekly: true,
              scopeDate: r.fromDate,
              today,
            }),
          });
          ok = res.ok;
        } else {
          // 换到另一天：藏掉原来这一天，再建一条单次日程
          // 两个请求带同一个撤销组：按一次 Ctrl+Z 整步还原
          const group = newUndoGroup();
          const del = await fetch(`/api/events?id=${r.ev.id}&date=${r.fromDate}`, {
            method: "DELETE",
            headers: { "X-Undo-Group": group },
          });
          if (del.ok) {
            const res = await fetch("/api/events", {
              method: "POST",
              headers: { "Content-Type": "application/json", "X-Undo-Group": group },
              body: JSON.stringify({ ...body, weekly: false }),
            });
            ok = res.ok;
          }
        }
        if (!ok) {
          setToast({ text: "移动失败，稍后再试" });
          return;
        }
        setVersion((v) => v + 1);
        setToast({ text: `已移动 ${when}` });
        return;
      }

      const res = await fetch("/api/events", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: r.ev.id, ...body, weekly: false, today }),
      });
      if (!res.ok) {
        setToast({ text: "移动失败，稍后再试" });
        return;
      }
      setVersion((v) => v + 1);
      setToast({ text: `已移动到 ${when}` });
      return;
    }

    // 复制：弹条选范围
    clearSel();
    setPaste({
      ...body,
      // 复制到截止日之后时不要沿用旧的 until，否则新系列一天都不显示
      until: r.ev.weekly && r.ev.until && r.date <= r.ev.until ? r.ev.until : undefined,
      when,
    });
  }, [clearSel, today]);

  /** 落定复制范围：weekly=false 只粘这个时间块；weekly=true 从这天起每周重复 */
  const commitPaste = useCallback(
    async (weekly: boolean) => {
      if (!paste) return;
      const p = paste;
      setPaste(null);
      const res = await fetch("/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: p.date,
          start: p.start,
          end: p.end,
          title: p.title,
          kind: p.kind,
          note: p.note,
          weekly,
          until: weekly ? p.until : undefined,
        }),
      });
      const data = res.ok ? ((await res.json()) as { id?: number }) : null;
      if (!data) {
        setToast({ text: "复制失败，稍后再试" });
        return;
      }
      setVersion((v) => v + 1);
      setToast({
        text: weekly ? `已复制 · 每${weekdayCn(p.date)} ${p.start}–${p.end}` : `已复制到 ${p.when}`,
        undoId: data.id,
      });
    },
    [paste],
  );

  // Esc 取消待选的粘贴
  useEffect(() => {
    if (!paste) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPaste(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [paste]);

  const { tip, begin: beginDrag, consumeClick } = useBlockDrag({
    range: viewRange,
    scroller: scrollRef,
    onDrop: commitDrop,
  });

  /** 稳定的回调：切天时 DayColumn 才能靠 memo 整个跳过重渲染。
   *  date = 用户点开这一块时所在的列（weekly 事件「仅这一天」要用到真实日期） */
  const openEdit = useCallback(
    (ev: PlanEvent, date: string) => {
      if (consumeClick()) return;
      setPaste(null);
      setSheet({ mode: "edit", event: ev, date });
    },
    [consumeClick],
  );

  async function undoCopy(id: number) {
    setToast(null);
    await fetch(`/api/events?id=${id}&hard=1`, { method: "DELETE" });
    setVersion((v) => v + 1);
  }

  // 提示条 4 秒自动消失
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // ── 框选多选后一键删除 ───────────────────────────────────────
  // one ：仅删这一个（weekly 只藏这一天，其他周照旧；其他日程直接删）
  // from：这个及以后（weekly 从这一天起不再出现，更早的保留；其他日程直接删）
  const deleteSelected = useCallback(
    async (scope: "one" | "from") => {
      if (!selItems.length) return;
      // 同一个日程（id）被多列选中：仅删这一个 → 按日期各删各的；
      // 这个及以后 → 只按最早的那一天切一次
      const uniq = new Map<string, { ev: PlanEvent; date: string }>();
      for (const it of selItems) {
        for (const { date, ev } of it.events) {
          const k = scope === "one" ? `${ev.id}|${date}` : String(ev.id);
          const cur = uniq.get(k);
          if (!cur || date < cur.date) uniq.set(k, { ev, date });
        }
      }

      // 一个动作 = 一组：请求逐个发（保证服务端按序归并），撤销时一步还原
      const group = newUndoGroup();
      const fire = async (q: URLSearchParams): Promise<boolean> => {
        const r = await fetch(`/api/events?${q}`, {
          method: "DELETE",
          headers: { "X-Undo-Group": group },
        }).catch(() => null);
        return !!r && r.ok;
      };

      let failed = 0;
      for (const { ev, date } of uniq.values()) {
        if (scope === "from" && ev.weekly) {
          if (date >= today) {
            if (!(await fire(new URLSearchParams({ id: String(ev.id), fromDate: date, today })))) {
              failed++;
            }
          } else {
            // 过去的 occurrence 只能单独藏：先藏这一天，再从今天起截断后面的
            // （weekly 一个周期只有这一天，两者合起来正好是「这个及以后」）
            const a = await fire(new URLSearchParams({ id: String(ev.id), date, today }));
            const b = await fire(new URLSearchParams({ id: String(ev.id), fromDate: today, today }));
            if (!(a && b)) failed++;
          }
          continue;
        }
        const q = new URLSearchParams({ id: String(ev.id), today });
        if (ev.weekly) q.set("date", date);
        if (!(await fire(q))) failed++;
      }

      clearSel();
      setVersion((v) => v + 1);
      setToast({
        text: failed
          ? `已删 ${uniq.size - failed} 个，${failed} 个失败，请重试`
          : `已删除 ${uniq.size} 个日程`,
      });
    },
    [selItems, today, clearSel],
  );

  // 切周 / 数据刷新（删、改完）后，旧的选中项已经对不上了 → 清空
  useEffect(() => {
    clearSel();
  }, [monday, version, clearSel]);

  // Delete / Backspace 删选中，Esc 取消选择
  useEffect(() => {
    if (selCount === 0) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        clearSel();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        void deleteSelected("one");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selCount, clearSel, deleteSelected]);

  /** 整周切换（触摸板双指左右滑 / 键盘左右键）：直接挪锚点到上/下一周 */
  const shiftWeek = useCallback(
    (n: number) => {
      setAnchor((prev) => addDays(mondayOf(prev || today), 7 * n));
      didPinScroll.current = false; // 新一周重新做首屏定位
    },
    [today],
  );

  // 触摸板双指左右滑：横向滚动量累计超过阈值就切周（宽屏无横向滚动，双指横滑=切周）
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let acc = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return; // 只认横向
      acc += e.deltaX;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (Math.abs(acc) > 80) shiftWeek(acc > 0 ? 1 : -1);
        acc = 0;
      }, 120);
    };
    el.addEventListener("wheel", onWheel, { passive: true });
    return () => {
      el.removeEventListener("wheel", onWheel);
      if (timer) clearTimeout(timer);
    };
  }, [shiftWeek]);

  // 触屏单指横向快滑：平板/桌面（整周视图，无横向滚动）→ 切周；手机窄屏（单日视图）交给 snap 切天，不抢
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let startX = 0;
    let startY = 0;
    let startT = 0;
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      startT = performance.now();
    };
    const onTouchEnd = (e: TouchEvent) => {
      // 窄屏（手机单日视图）不处理：横向滑动留给切天
      if (narrow) return;
      const t = e.changedTouches[0];
      if (!t) return;
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;
      const dt = performance.now() - startT;
      // 明显的横向快滑（横向位移 > 纵向，且够快/够远）
      if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.2 || dt > 400) return;
      shiftWeek(dx < 0 ? 1 : -1);
    };
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchend", onTouchEnd, { passive: true });
    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchend", onTouchEnd);
    };
  }, [shiftWeek, narrow]);

  // 双指捏合缩放：手机上在「单日视图 ↔ 整周概览」之间切换
  // 双指张开（距离变大）= 看整周概览；双指并拢（距离变小）= 回单日视图
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let initDist = 0;
    let initOverview = false;
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        initDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY,
        );
        initOverview = overview;
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 2 || initDist === 0) return;
      const d = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY,
      );
      const ratio = d / initDist;
      // 明显张开 → 概览；明显并拢 → 单日
      if (ratio > 1.25 && !initOverview) {
        initOverview = true;
        setOverview(true);
      } else if (ratio < 0.8 && initOverview) {
        initOverview = false;
        setOverview(false);
      }
    };
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: true });
    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
    };
  }, [overview]);

  // 键盘左右键切周（输入框聚焦时不抢）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        shiftWeek(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        shiftWeek(1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shiftWeek]);

  if (!monday) return <div className="h-[100dvh] bg-zinc-950" />;

  const md = parseYmd(monday);
  const weekNo = termWeek(monday);

  return (
    <div className="flex h-[100dvh] flex-col bg-zinc-950 text-zinc-100">
      {/* 顶栏：全站统一骨架 + 唯一返回箭头；向下滚内容时收起 */}
      <header className={`${SITE_HEADER_CLASS} shrink-0 ${HEADER_COLLAPSE_CLASS} ${headerHeightClass(headerHidden)}`}>
        <div className={SITE_HEADER_INNER_CLASS}>
          <BackButton hideOnMobile />
          <div className="flex min-w-0 flex-1 items-baseline gap-2">
            <span className="text-[17px] font-semibold leading-tight tracking-[-0.02em] text-zinc-100 sm:text-[22px]">
              周计划
            </span>
          </div>

          <div className="min-w-0 shrink-0 truncate text-[12px] text-zinc-400 sm:text-sm sm:text-zinc-300">
            <span className="md:hidden">
              第 {termWeek(focusDate)} 周 · {monthDayCn(focusDate)}
            </span>
            <span className="hidden md:inline">
              <span className="text-zinc-400">
                第 {weekNo} 周 {monthDayCn(monday)}–{monthDayCn(addDays(monday, 6))}
              </span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setVoiceOpen(true)}
            aria-label="语音 / 文字添加日程"
            title="语音 / 文字添加日程"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-white"
          >
            {/* lucide mic */}
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 19v3" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <rect x="9" y="2" width="6" height="13" rx="3" />
            </svg>
          </button>
        </div>
      </header>


      {/* 表头：在滚动容器之外，所以纵向永远贴顶；横向靠 translateX 跟着走 */}
      <div
        className="flex shrink-0 select-none border-b border-zinc-800 bg-zinc-950"
        style={{ height: HEAD_H }}
      >
        <div
          className="flex shrink-0 flex-col items-center justify-center border-r border-zinc-800/80"
          style={{ width: AXIS_W }}
        >
          <span className="text-[11px] leading-3 text-zinc-500">{md.getMonth() + 1}月</span>
          <span className="mt-0.5 text-[11px] leading-3 text-zinc-500">第{weekNo}周</span>
        </div>
        <div className="min-w-0 flex-1 overflow-hidden" style={{ paddingRight: layout.sbw }}>
          <div ref={headRef} className="planner-headrow flex h-full">
            {board.map(({ date }) => (
              <DayHead
                key={date}
                date={date}
                isToday={date === today}
                width={narrow ? colW : undefined}
              />
            ))}
          </div>
        </div>
      </div>

      {/* 主体：一个容器同时管纵向滚动与（窄屏的）横向滑动 */}
      <div
        ref={attachScroll}
        onPointerDown={marqueeDown}
        className={`planner-scroll min-h-0 flex-1 select-none max-sm:pb-[104px] ${
          narrow
            ? "snap-x snap-mandatory scroll-pl-14 overflow-auto"
            : "overflow-x-hidden overflow-y-auto"
        }`}
      >
        {/* 窄屏下这一行要 w-max：否则 sticky 的包含块只有一屏宽，左侧时间轴钉不住 */}
        <div
          className={`flex items-start ${narrow ? "w-max" : "w-full"}`}
          style={{ height: contentH }}
        >
          {/* 时间轴：纵向随内容、横向钉住 */}
          <aside
            className="sticky left-0 z-30 shrink-0 border-r border-zinc-800/80 bg-zinc-950"
            style={{ width: AXIS_W, height: contentH }}
          >
            {hours.map((h) => (
              <div
                key={h}
                className="absolute right-2 text-[11px] leading-none tabular-nums text-zinc-500"
                style={{ top: ((h * 60 - viewRange.startMin) / 60) * hourH + 5 }}
              >
                {hourLabel(h)}
              </div>
            ))}

            {nowVisible && (
              <div
                className="absolute right-1 -translate-y-1/2 rounded bg-emerald-500 px-1 py-px text-[11px] font-semibold leading-none tabular-nums text-zinc-950"
                style={{ top: ((nowMin - viewRange.startMin) / 60) * hourH }}
              >
                {hourMinLabel(nowMin)}
              </div>
            )}
          </aside>

          {board.map(({ date, blocks }) => (
            <DayColumn
              key={date}
              date={date}
              blocks={blocks}
              isToday={date === today}
              nowMin={nowMin}
              width={narrow ? colW : undefined}
              hourH={hourH}
              contentH={contentH}
              range={viewRange}
              hours={hours}
              draggingKey={tip ? `e:${tip.ev.id}` : null}
              selectedKeys={selectedKeys}
              hint={
                tip?.target?.date === date
                  ? {
                      top: pctTop(tip.target.startMin, viewRange),
                      height: pctHeight(
                        tip.target.startMin,
                        Math.min(tip.target.startMin + tip.durMin, DAY_END_MIN),
                        viewRange,
                      ),
                      text: `${fromMin(tip.target.startMin)}–${fromMin(
                        Math.min(tip.target.startMin + tip.durMin, DAY_END_MIN),
                      )} · ${tip.move ? "移动" : "复制"}`,
                    }
                  : null
              }
              onBlank={handleBlank}
              onEdit={openEdit}
              onBlockDown={beginDrag}
              onHover={handleHover}
              hoverMin={hover?.date === date ? hover.min : null}
            />
          ))}
        </div>
      </div>

      {sheet && (
        <EventSheet
          state={sheet}
          today={today}
          onClose={() => setSheet(null)}
          onSave={handleSave}
          onDelete={handleDelete}
        />
      )}

      {/* 语音 / 文字添加日程：解析 → 预览 → 批量执行（一次撤销） */}
      {voiceOpen && (
        <VoicePanel onClose={() => setVoiceOpen(false)} onDone={() => setVersion((v) => v + 1)} />
      )}

      {/* 拖动中的浮动小卡片：跟着指针走，内容跟源块一致 */}
      {tip && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-[60]"
          style={{ left: tip.x + 14, top: tip.y - 12 }}
        >
          <div
            className={`w-[150px] overflow-hidden rounded-[6px] border px-2 py-[3px] shadow-xl shadow-black/70 ${
              KIND_META[tip.ev.kind].bg
            } ${KIND_META[tip.ev.kind].edge}`}
          >
            <span className="block truncate text-[12px] font-semibold leading-4 text-white">
              {tip.ev.title}
            </span>
            <span className="block truncate text-[11px] leading-4 tabular-nums text-white/75">
              {fromMin(tip.target?.startMin ?? tip.origStartMin)}–
              {fromMin(Math.min((tip.target?.startMin ?? tip.origStartMin) + tip.durMin, DAY_END_MIN))}
              <span className="ml-1 text-white/70">{tip.move ? "移动" : "复制"}</span>
            </span>
          </div>
        </div>
      )}

      {/* 框选：拖出来的选框 */}
      {marqueeBox && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-[65] rounded-[2px] border border-emerald-400/80 bg-emerald-400/10"
          style={{
            left: marqueeBox.left,
            top: marqueeBox.top,
            width: marqueeBox.width,
            height: marqueeBox.height,
          }}
        />
      )}

      {/* 框选结果：已选 N 个 → 选删除范围 */}
      {selCount > 0 && (
        <div
          role="group"
          aria-label="已选日程操作"
          className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-1/2 z-[70] flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full border border-white/[0.09] bg-[#1c1c1e]/95 backdrop-blur-2xl px-3 py-1.5 text-xs text-zinc-200 shadow-lg shadow-black/40"
        >
          <span role="status" className="tabular-nums">已选 {selCount} 个</span>
          {hasWeekly ? (
            <>
              <button
                type="button"
                onClick={() => void deleteSelected("one")}
                title="每周重复的只删这一天，其他周照旧；其他日程直接删掉"
                className="min-h-9 rounded-full bg-amber-500/15 px-3 py-1.5 font-medium text-amber-300 transition-colors hover:bg-amber-500/25"
              >
                仅删这一个
              </button>
              <button
                type="button"
                onClick={() => void deleteSelected("from")}
                title="每周重复的从这一天起不再出现（更早的保留）；其他日程直接删掉"
                className="min-h-9 rounded-full bg-red-500/15 px-3 py-1.5 font-medium text-red-300 transition-colors hover:bg-red-500/25"
              >
                这个及以后
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => void deleteSelected("one")}
              className="min-h-9 rounded-full bg-red-500/15 px-3 py-1.5 font-medium text-red-300 transition-colors hover:bg-red-500/25"
            >
              删除
            </button>
          )}
          <button
            type="button"
            onClick={clearSel}
            className="min-h-9 rounded-full px-3 py-1.5 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
          >
            取消
          </button>
        </div>
      )}

      {/* 拖拽复制的落点待选：只粘这一个地方，还是这一个及以后每周 */}
      {paste && (
        <div
          role="group"
          aria-label="粘贴日程范围"
          className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-1/2 z-[70] flex w-max max-w-[calc(100vw-16px)] -translate-x-1/2 flex-wrap items-center justify-center gap-x-2 gap-y-1.5 rounded-2xl border border-white/[0.09] bg-[#1c1c1e]/95 backdrop-blur-2xl px-3 py-2 text-xs text-zinc-200 shadow-lg shadow-black/40"
        >
          <span className="tabular-nums">粘贴到 {paste.when}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void commitPaste(false)}
              title="只在这个时间块放这一个"
              className="min-h-9 rounded-full bg-zinc-100 px-3 py-1.5 font-medium text-zinc-950 transition-opacity hover:opacity-90"
            >
              只这一个
            </button>
            <button
              type="button"
              onClick={() => void commitPaste(true)}
              title={`从这天起每个${weekdayCn(paste.date)}都排上`}
              className="min-h-9 rounded-full bg-emerald-500/15 px-3 py-1.5 font-medium text-emerald-300 transition-colors hover:bg-emerald-500/25"
            >
              这个及以后每周
            </button>
            <button
              type="button"
              onClick={() => setPaste(null)}
              className="min-h-9 rounded-full px-3 py-1.5 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
            >
              取消
            </button>
          </div>
        </div>
      )}

      {/* 落地回执 + 撤销 */}
      {toast && !paste && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-1/2 z-[60] flex -translate-x-1/2 items-center gap-3 rounded-full border border-white/[0.09] bg-[#1c1c1e]/95 backdrop-blur-2xl px-4 py-1.5 text-xs text-zinc-200 shadow-lg shadow-black/40"
        >
          <span className="tabular-nums">{toast.text}</span>
          {toast.undoId ? (
            <button
              type="button"
              className="flex min-h-9 shrink-0 items-center rounded-full px-2.5 font-medium text-emerald-400 transition-colors hover:bg-emerald-400/10 hover:text-emerald-300"
              onClick={() => undoCopy(toast.undoId!)}
            >
              撤销
            </button>
          ) : null}
        </div>
      )}

      {/* 悬停在空白格：光标旁显示吸附到 5 分钟的时间（点下去就按这个时间开始） */}
      {hover && !tip && !sheet && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-[60]"
          style={{ left: hover.x + 14, top: hover.y - 14 }}
        >
          <span className="rounded-md border border-zinc-600/70 bg-zinc-900/95 px-2 py-0.5 text-[11px] font-semibold leading-4 tabular-nums text-emerald-300 shadow-lg shadow-black/50">
            {fromMin(hover.min)}
          </span>
        </div>
      )}
    </div>
  );
}
