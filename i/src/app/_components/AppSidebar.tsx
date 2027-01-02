"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  IconCalendar,
  IconDumbbell,
  IconNotebookPen,
  IconUser,
  IconUtensils,
} from "./ui/navIcons";

// 桌面端左侧可收缩选择栏（手机端隐藏，走底部液态玻璃导航）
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

export default function AppSidebar() {
  const pathname = usePathname();
  const [open, setOpen] = useState(true);

  useEffect(() => {
    if (localStorage.getItem("i-sidebar") === "0") setOpen(false);
  }, []);

  const toggle = () => {
    setOpen((v) => {
      localStorage.setItem("i-sidebar", v ? "0" : "1");
      return !v;
    });
  };

  return (
    <aside
      className={`glass sticky top-0 hidden h-dvh shrink-0 flex-col rounded-[22px] p-3 transition-[width] duration-300 sm:flex ${
        open ? "w-60" : "w-[72px]"
      }`}
      aria-label="板块选择栏"
    >
      <Link
        href="/"
        className="flex h-12 items-center gap-2.5 rounded-xl px-2 transition-colors hover:bg-white/[0.06]"
        title="周计划"
      >
        <span className="glass-title w-8 shrink-0 text-center text-[24px] font-bold leading-none">
          I
        </span>
        {open && <span className="truncate text-[12px] text-zinc-500">电子版的自己</span>}
      </Link>

      <nav className="mt-3 flex min-h-0 flex-1 flex-col gap-1">
        {NAV.map((n) => {
          const active = n.match(pathname);
          return (
            <Link
              key={n.href}
              href={n.href}
              title={n.label}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-11 items-center gap-3 rounded-xl px-3 text-[14px] transition-colors ${
                open ? "" : "justify-center px-0"
              } ${
                active
                  ? "bg-white/[0.12] font-medium text-white"
                  : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
              }`}
            >
              <span className="shrink-0" aria-hidden="true">
                {n.icon}
              </span>
              {open && <span className="truncate">{n.label}</span>}
            </Link>
          );
        })}
      </nav>

      <div className="flex flex-col items-start gap-1">
        {open && (
          <a
            href="https://beian.miit.gov.cn/"
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 text-[11px] leading-4 text-zinc-600 transition-colors hover:text-zinc-400"
          >
            湘ICP备2026064534号
          </a>
        )}
        <button
          type="button"
          onClick={toggle}
          aria-label={open ? "收起选择栏" : "展开选择栏"}
          title={open ? "收起" : "展开"}
          className="flex min-h-11 w-full items-center justify-center rounded-xl text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
        >
          <span aria-hidden="true" className={`text-lg leading-none transition-transform duration-300 ${open ? "" : "rotate-180"}`}>
            ‹
          </span>
        </button>
      </div>
    </aside>
  );
}
