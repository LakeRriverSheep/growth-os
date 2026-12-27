import Link from "next/link";
import type { ReactNode } from "react";

// 全站统一页头（Apple HIG · 大标题导航栏 + regular 玻璃材质）
// 返回按钮 44pt 触控目标；焦点环由全局 :focus-visible 提供
export default function PageHeader({
  title,
  sub,
  backHref = "/",
  backLabel = "返回",
  right,
}: {
  title: string;
  sub?: ReactNode;
  backHref?: string;
  backLabel?: string;
  right?: ReactNode;
}) {
  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-black/70 backdrop-blur-2xl">
      <div className="mx-auto flex w-full max-w-6xl items-center gap-3 px-4 py-3 sm:px-6">
        <Link
          href={backHref}
          aria-label={backLabel}
          className="flex h-11 shrink-0 items-center gap-1 rounded-xl px-3 text-[15px] text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
        >
          <span aria-hidden="true" className="text-xl leading-none">
            ‹
          </span>
          <span className="hidden sm:inline">{backLabel}</span>
        </Link>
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
