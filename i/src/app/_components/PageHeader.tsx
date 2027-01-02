"use client";

import type { ReactNode } from "react";
import BackButton from "./ui/BackButton";
import { HEADER_COLLAPSE_CLASS, headerHeightClass, useScrollAway } from "./useScrollAway";

/**
 * 全站唯一页头骨架（Apple HIG 大标题导航栏 + regular 玻璃材质）。
 * - 手机：单行紧凑（52px 高、17px 标题、隐藏副标题），给下面内容让位；
 * - 桌面（≥sm）：原来的 56px 高 + 22px 标题 + 副标题 + 通栏箭头贴最左（px-2）。
 * SITE_HEADER_* 也供 /planner、/goal/fitness 这类自带复杂顶栏内容的页面复用。
 */
export const SITE_HEADER_CLASS =
  "relative z-40";
/** 手机贴边 px-4、紧凑 52px；桌面通栏 px-2、箭头贴屏幕最左 */
export const SITE_HEADER_INNER_CLASS =
  "flex min-h-[52px] w-full flex-wrap items-center gap-2 px-4 sm:min-h-14 sm:gap-3 sm:px-2";
/** 内容型页面的页头内层：与 SITE_PAGE_CLASS 同宽对齐，头和内容连成一体 */
export const SITE_HEADER_PAGE_INNER_CLASS =
  "mx-auto flex min-h-[52px] w-full max-w-6xl flex-wrap items-center gap-2 px-4 sm:min-h-14 sm:gap-3 sm:px-6";
/** 内容区统一容器：顶栏通栏，正文居中同一宽度 */
export const SITE_PAGE_CLASS = "mx-auto w-full max-w-6xl px-4 sm:px-6";

export default function PageHeader({
  title,
  sub,
  backHref = "/",
  backHiddenOnMobile = false,
  collapseOnScroll = false,
  right,
}: {
  title: string;
  sub?: ReactNode;
  backHref?: string;
  /** 一级 tab 页（有底部导航）在手机上隐藏返回箭头 */
  backHiddenOnMobile?: boolean;
  /** 一级 tab 页：内容向下滚动时顶栏收起，给内容让位（向上滚/回顶再出现） */
  collapseOnScroll?: boolean;
  right?: ReactNode;
}) {
  const hidden = useScrollAway(collapseOnScroll);

  return (
    <header
      className={`${SITE_HEADER_CLASS} ${
        collapseOnScroll ? `${HEADER_COLLAPSE_CLASS} ${headerHeightClass(hidden)}` : ""
      }`}
    >
      <div className={SITE_HEADER_PAGE_INNER_CLASS}>
        <BackButton href={backHref} hideOnMobile={backHiddenOnMobile} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[17px] font-semibold leading-tight tracking-[-0.02em] text-zinc-100 sm:text-[22px]">
            {title}
          </h1>
          {sub && <div className="hidden truncate text-[13px] text-zinc-500 sm:block">{sub}</div>}
        </div>
        {right && <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">{right}</div>}
      </div>
    </header>
  );
}
