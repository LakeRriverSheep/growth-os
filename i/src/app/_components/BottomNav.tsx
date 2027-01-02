"use client";

import { usePathname, useRouter } from "next/navigation";
import type { CSSProperties, ReactNode } from "react";
import { GlassNav, type GlassNavItem } from "@zakisheriff/liquid-glass";
import { IconCalendar, IconDumbbell, IconUtensils, IconNotebookPen, IconUser } from "./ui/navIcons";
import "@zakisheriff/liquid-glass/styles.css";

/**
 * 手机端常驻底部导航（Apple iOS 26 Liquid Glass 风格，GlassNav）。
 * - 只在 5 个一级板块显示：周计划 / 健身 / 饮食 / 反思 / 我；二级页（如 /write/[date]）不显示。
 * - 桌面 ≥640px 完全隐藏（sm:hidden），桌面仍走原首页 + 页内导航。
 * - 图标路径取自 lucide-static v1.98.0（ISC），不引运行时图标依赖。
 */

const TABS: { href: string; label: string; icon: ReactNode }[] = [
  { href: "/", label: "周计划", icon: <IconCalendar /> },
  { href: "/goal/fitness", label: "健身", icon: <IconDumbbell /> },
  { href: "/diet", label: "饮食", icon: <IconUtensils /> },
  { href: "/write", label: "反思", icon: <IconNotebookPen /> },
  { href: "/me", label: "我", icon: <IconUser /> },
];

const NAV_ITEMS: GlassNavItem[] = TABS.map((t) => ({ label: t.label, icon: t.icon }));

export default function BottomNav() {
  const pathname = usePathname();
  const router = useRouter();
  // 只在一级板块页显示；/write/[date] 这类二级页有自己的返回头，不叠底栏
  const idx = TABS.findIndex((t) => t.href === pathname || (t.href === "/" && pathname.startsWith("/planner")));
  if (idx < 0) return null;

  return (
    <div
      data-theme="dark"
      className="pointer-events-none fixed inset-x-0 z-50 flex justify-center sm:hidden"
      style={{ bottom: "calc(12px + env(safe-area-inset-bottom))" }}
    >
      <div className="pointer-events-auto">
        <GlassNav
          items={NAV_ITEMS}
          activeIndex={idx}
          onChange={(i) => {
            const next = TABS[i];
            if (next && next.href !== pathname) router.push(next.href);
          }}
          aria-label="主导航"
          // 纯图标：去掉中文标签后 5 个图标等分居中，选中圈的透镜里也只有图标（label 仍作无障碍名）
          showLabels={false}
          // 库默认 --lg-item-w:68px，会把 5 列撑到 348px（超过 320 的栏宽 → CSS 列宽和 JS 算的选中圈不对齐）。
          // 压到 44px 后列宽 = 1fr = (栏宽-8)/5，与库里 JS 的 slot 完全一致，选中圈才真正罩住图标。
          style={{ "--lg-item-w": "44px" } as CSSProperties}
          className="w-[min(320px,calc(100vw-32px))]"
        />
      </div>
    </div>
  );
}
