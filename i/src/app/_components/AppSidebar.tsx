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

/** 桌面端悬浮岛导航（竖向液态玻璃，视觉语言对齐手机端 GlassNav）：
 *  平时完全收起、不占布局；鼠标贴近屏幕左缘浮出，悬停内容上方。
 *  选中项是一枚「透镜圈」（内高光 + 落影），图标更大、间距更松。 */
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShow(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      {/* 左缘感应条：鼠标贴近屏幕最左侧唤出悬浮岛；点击可切换（触屏板兜底） */}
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
          transform: show ? "translate(0, -50%)" : "translate(-4.5rem, -50%)",
        }}
        className={`glass glass-sheen fixed left-2.5 z-50 hidden w-[68px] flex-col items-center gap-1.5 rounded-[30px] py-4 transition-[transform,opacity] duration-300 sm:flex ${
          show ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
        onMouseEnter={cancelHide}
        onMouseLeave={scheduleHide}
      >
        <Link
          href="/"
          title="周计划"
          className="glass-title flex h-12 w-12 items-center justify-center text-[26px] font-bold leading-none"
        >
          I
        </Link>
        <span className="my-2.5 h-px w-8 bg-white/10" aria-hidden="true" />

        {NAV.map((n) => {
          const active = n.match(pathname);
          return (
            <Link
              key={n.href}
              href={n.href}
              title={n.label}
              aria-label={n.label}
              aria-current={active ? "page" : undefined}
              className={`relative flex h-12 w-12 items-center justify-center [&_svg]:h-[22px] [&_svg]:w-[22px] transition-colors ${
                active ? "text-white" : "text-zinc-400 hover:text-zinc-100"
              }`}
            >
              {/* 选中透镜圈：内高光 + 落影（对齐手机端 GlassNav 选中态） */}
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-0 rounded-full bg-white/[0.16] shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_10px_24px_-10px_rgba(0,0,0,0.7)]"
                />
              )}
              <span className="relative" aria-hidden="true">
                {n.icon}
              </span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
