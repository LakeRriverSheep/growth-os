import Link from "next/link";

/**
 * 全站唯一的返回控件：一个左箭头，不带任何文字。
 * 44×44 触控目标（Apple HIG），视觉 token 与页头骨架共用 SITE_HEADER_*。
 * 任何页面要返回，只能用这个组件，不要自己写 ‹ / 「返回」/ SVG。
 */
export default function BackButton({
  href = "/",
  hideOnMobile = false,
}: {
  href?: string;
  /** 一级 tab 页有底部导航时手机隐藏它（桌面不受影响）；二级页保持显示 */
  hideOnMobile?: boolean;
}) {
  return (
    <Link
      href={href}
      aria-label="返回"
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white ${
        hideOnMobile ? "max-sm:hidden" : ""
      }`}
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {/* lucide-icons/lucide · icons/chevron-left.svg（26.8k stars）原路径，避免自己随手画 */}
        <path d="m15 18-6-6 6-6" />
      </svg>
    </Link>
  );
}
