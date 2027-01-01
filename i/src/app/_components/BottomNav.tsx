"use client";

import { usePathname, useRouter } from "next/navigation";
import type { CSSProperties, ReactNode } from "react";
import { GlassNav, type GlassNavItem } from "@zakisheriff/liquid-glass";
import "@zakisheriff/liquid-glass/styles.css";

/**
 * 手机端常驻底部导航（Apple iOS 26 Liquid Glass 风格，GlassNav）。
 * - 只在 5 个一级板块显示：周计划 / 健身 / 饮食 / 反思 / 我；二级页（如 /write/[date]）不显示。
 * - 桌面 ≥640px 完全隐藏（sm:hidden），桌面仍走原首页 + 页内导航。
 * - 图标路径取自 lucide-static v1.98.0（ISC），不引运行时图标依赖。
 */

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

function IconCalendar() {
  return (
    <Svg>
      <path d="M8 2v3" />
      <path d="M16 2v3" />
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M3 9h18" />
      <path d="M8 13h.01" />
      <path d="M12 13h.01" />
      <path d="M16 13h.01" />
      <path d="M8 17h.01" />
      <path d="M12 17h.01" />
      <path d="M16 17h.01" />
    </Svg>
  );
}

function IconDumbbell() {
  return (
    <Svg>
      <path d="M17.596 12.768a2 2 0 1 0 2.829-2.829l-1.768-1.767a2 2 0 0 0 2.828-2.829l-2.828-2.828a2 2 0 0 0-2.829 2.828l-1.767-1.768a2 2 0 1 0-2.829 2.829z" />
      <path d="m2.5 21.5 1.4-1.4" />
      <path d="m20.1 3.9 1.4-1.4" />
      <path d="M5.343 21.485a2 2 0 1 0 2.829-2.828l1.767 1.768a2 2 0 1 0 2.829-2.829l-6.364-6.364a2 2 0 1 0-2.829 2.829l1.768 1.767a2 2 0 0 0-2.828 2.829z" />
      <path d="m9.6 14.4 4.8-4.8" />
    </Svg>
  );
}

function IconUtensils() {
  return (
    <Svg>
      <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2" />
      <path d="M7 2v20" />
      <path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2zm0 0v7" />
    </Svg>
  );
}

function IconNotebookPen() {
  return (
    <Svg>
      <path d="M13.4 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7.4" />
      <path d="M2 6h4" />
      <path d="M2 10h4" />
      <path d="M2 14h4" />
      <path d="M2 18h4" />
      <path d="M21.378 5.626a1 1 0 1 0-3.004-3.004l-5.01 5.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506z" />
    </Svg>
  );
}

function IconUser() {
  return (
    <Svg>
      <circle cx="12" cy="8" r="5" />
      <path d="M20 21a8 8 0 0 0-16 0" />
    </Svg>
  );
}

const TABS: { href: string; label: string; icon: ReactNode }[] = [
  { href: "/planner", label: "周计划", icon: <IconCalendar /> },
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
  const idx = TABS.findIndex((t) => t.href === pathname);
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
