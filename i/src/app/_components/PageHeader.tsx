import type { ReactNode } from "react";
import BackButton from "./ui/BackButton";

/**
 * 全站唯一页头骨架（Apple HIG 大标题导航栏 + regular 玻璃材质）。
 * SITE_HEADER_* 也供 /planner、/goal/fitness 这类自带复杂顶栏内容的页面复用，
 * 保证背景、边框、材质、高度、左右内边距完全一致，不会再出现「每个页面一个样」。
 */
export const SITE_HEADER_CLASS =
  "sticky top-0 z-40 border-b border-white/[0.06] bg-black/70 backdrop-blur-2xl";
/** 顶栏通栏、箭头贴屏幕最左（不再居中收窄把箭头挤到 x=83） */
export const SITE_HEADER_INNER_CLASS =
  "flex min-h-14 w-full flex-wrap items-center gap-3 px-2";
/** 内容区统一容器：顶栏通栏，正文居中同一宽度 */
export const SITE_PAGE_CLASS = "mx-auto w-full max-w-6xl px-4 sm:px-6";

export default function PageHeader({
  title,
  sub,
  backHref = "/",
  backHiddenOnMobile = false,
  right,
}: {
  title: string;
  sub?: ReactNode;
  backHref?: string;
  /** 一级 tab 页（有底部导航）在手机上隐藏返回箭头 */
  backHiddenOnMobile?: boolean;
  right?: ReactNode;
}) {
  return (
    <header className={SITE_HEADER_CLASS}>
      <div className={SITE_HEADER_INNER_CLASS}>
        <BackButton href={backHref} hideOnMobile={backHiddenOnMobile} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[22px] font-semibold leading-tight tracking-[-0.02em] text-zinc-100">
            {title}
          </h1>
          {sub && <div className="truncate text-[13px] text-zinc-500">{sub}</div>}
        </div>
        {right && <div className="ml-auto flex shrink-0 items-center gap-2">{right}</div>}
      </div>
    </header>
  );
}
