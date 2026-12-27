"use client";

// 移动端 / 鼠标用户打开命令菜单的入口（键盘用户用 ⌘K）
export default function CommandButton() {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event("i:open-command"))}
      aria-label="打开命令菜单"
      className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-white/[0.06] px-3 text-[13px] text-zinc-400 transition-colors hover:bg-white/[0.12] hover:text-zinc-100"
    >
      <span aria-hidden="true" className="text-[15px] leading-none">
        ⌕
      </span>
      <span className="hidden font-mono text-[12px] sm:inline">⌘K</span>
    </button>
  );
}
