"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  IconCalendar,
  IconDumbbell,
  IconNotebookPen,
  IconUser,
  IconUtensils,
} from "./ui/navIcons";

const NAV = [
  {
    href: "/",
    label: "周计划",
    icon: <IconCalendar />,
    match: (p: string) => p === "/" || p.startsWith("/planner"),
  },
  { href: "/goal/fitness", label: "健身", icon: <IconDumbbell />, match: (p: string) => p.startsWith("/goal") },
  { href: "/diet", label: "饮食", icon: <IconUtensils />, match: (p: string) => p.startsWith("/diet") },
  { href: "/write", label: "规划反思", icon: <IconNotebookPen />, match: (p: string) => p === "/write" || p.startsWith("/write/") },
  { href: "/me", label: "我", icon: <IconUser />, match: (p: string) => p.startsWith("/me") },
];

const HIDE_DELAY = 500;

/** 桌面端悬浮岛导航（竖向液态玻璃）：
 *  平时完全收起、不占布局；鼠标贴近屏幕左缘才浮出，悬停内容上方（不同平面）。
 *  手机端不渲染，走底部液态玻璃导航。 */
export default function AppSidebar() {
  const pathname = usePathname();
  const [show, setShow] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelHide = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);
  const scheduleHide = useCallback(() => {
    cancelHide();
    timer.current = setTimeout(() => setShow(false), HIDE_DELAY);
  }, [cancelHide]);

  useEffect(() => () => cancelHide(), [cancelHide]);

  // Esc 也能收起
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShow(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      {/* 左缘感应条：鼠标贴近屏幕最左侧时唤出悬浮岛；点击可切换（触屏板兜底） */}
      <div
        className="fixed left-0 top-0 z-40 hidden h-dvh w-5 sm:block"
        onMouseEnter={() => {
          cancelHide();
          setShow(true);
        }}
        onMouseLeave={scheduleHide}
        onClick={() => setShow((v) => !v)}
        aria-hidden="true"
      />

      <nav
        aria-label="板块选择栏"
        style={{
          top: "50%",
          transform: show ? "translate(0, -50%)" : "translate(-3rem, -50%)",
        }}
        className={`glass glass-sheen fixed left-2 z-50 hidden flex-col items-center gap-1 rounded-[26px] px-2 py-3 transition-[transform,opacity] duration-300 sm:flex ${
          show ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
        onMouseEnter={cancelHide}
        onMouseLeave={scheduleHide}
      >
        <Link
          href="/"
          title="周计划"
          className="glass-title flex h-10 w-10 items-center justify-center text-[22px] font-bold leading-none"
        >
          I
        </Link>
        <span className="my-1 h-px w-7 bg-white/10" aria-hidden="true" />

        {NAV.map((n) => {
          const active = n.match(pathname);
          return (
            <Link
              key={n.href}
              href={n.href}
              title={n.label}
              aria-label={n.label}
              aria-current={active ? "page" : undefined}
              className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                active
                  ? "bg-white/[0.14] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
                  : "text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100"
              }`}
            >
              {n.icon}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
