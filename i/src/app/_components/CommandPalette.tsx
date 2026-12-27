"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

// 全局命令菜单（参考 Linear 键盘优先）：Cmd/Ctrl+K 打开、G 序列跳转、? 快捷键表
// 纯导航层，不读写任何业务数据；遵循 APG combobox/listbox 键盘模式与焦点归还
type Item = { key: string; href: string; title: string; desc: string };

const ITEMS: Item[] = [
  { key: "h", href: "/", title: "首页", desc: "所有板块入口" },
  { key: "p", href: "/planner", title: "今日 · 周计划", desc: "一周日程" },
  { key: "f", href: "/goal/fitness", title: "健身", desc: "训练记录与打卡" },
  { key: "d", href: "/diet", title: "饮食", desc: "三餐记录" },
  { key: "w", href: "/write", title: "规划反思", desc: "每天写一点" },
  { key: "m", href: "/me", title: "我", desc: "身份层与思想卡片" },
];

export default function CommandPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [help, setHelp] = useState(false);
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastFocused = useRef<HTMLElement | null>(null);
  const gAt = useRef(0);

  const list = useMemo(
    () => ITEMS.filter((i) => (i.title + i.desc + i.key).toLowerCase().includes(q.toLowerCase())),
    [q],
  );

  const close = useCallback(() => {
    setOpen(false);
    setQ("");
    setIdx(0);
    lastFocused.current?.focus?.();
  }, []);

  const go = useCallback(
    (item: Item) => {
      close();
      router.push(item.href);
    },
    [close, router],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing =
        !!t &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.tagName === "SELECT" ||
          t.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        lastFocused.current = document.activeElement as HTMLElement;
        setHelp(false);
        setOpen((o) => !o);
        return;
      }
      if (e.key === "Escape" && open) {
        e.preventDefault();
        close();
        return;
      }
      if (typing || open || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "?") {
        e.preventDefault();
        lastFocused.current = document.activeElement as HTMLElement;
        setHelp(true);
        setOpen(true);
        return;
      }
      if (e.key.toLowerCase() === "g") {
        gAt.current = Date.now();
        return;
      }
      if (gAt.current && Date.now() - gAt.current < 1200) {
        const item = ITEMS.find((i) => i.key === e.key.toLowerCase());
        gAt.current = 0;
        if (item) {
          e.preventDefault();
          router.push(item.href);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close, router]);

  useEffect(() => {
    const onOpen = () => {
      lastFocused.current = document.activeElement as HTMLElement;
      setHelp(false);
      setOpen(true);
    };
    window.addEventListener("i:open-command", onOpen);
    return () => window.removeEventListener("i:open-command", onOpen);
  }, []);

  useEffect(() => {
    if (open && !help) inputRef.current?.focus();
  }, [open, help]);

  useEffect(() => {
    setIdx(0);
  }, [q]);

  if (!open) return null;

  const onInputKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setIdx((i) => Math.min(i + 1, list.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && list[idx]) {
      e.preventDefault();
      go(list[idx]);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center bg-black/60 px-4 pt-[12vh] backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={help ? "键盘快捷键" : "命令菜单"}
        className="w-full max-w-[520px] overflow-hidden rounded-2xl border border-white/[0.09] bg-[#1c1c1e] shadow-2xl shadow-black/70"
      >
        {help ? (
          <div className="p-5">
            <h2 className="text-[17px] font-semibold text-zinc-100">键盘快捷键</h2>
            <p className="mt-1 text-[13px] text-zinc-500">全局可用，输入框内不触发</p>
            <dl className="mt-4 space-y-2.5 text-[14px]">
              {[
                ["⌘ / Ctrl + K", "打开命令菜单"],
                ["G 然后 H / P / F / D / W / M", "跳转到对应板块"],
                ["?", "显示快捷键表"],
                ["↑ ↓", "在命令菜单中移动"],
                ["Enter", "打开选中项"],
                ["Esc", "关闭"],
                ["⌘ / Ctrl + Z", "撤销上一步"],
              ].map(([k, v]) => (
                <div key={k} className="flex items-center justify-between gap-4">
                  <dt className="shrink-0 rounded-lg bg-white/[0.06] px-2.5 py-1 font-mono text-[12px] text-zinc-300">
                    {k}
                  </dt>
                  <dd className="text-right text-zinc-400">{v}</dd>
                </div>
              ))}
            </dl>
            <button
              type="button"
              onClick={close}
              className="mt-5 h-11 w-full rounded-xl bg-white/[0.06] text-[15px] font-medium text-zinc-200 transition-colors hover:bg-white/[0.12]"
            >
              知道了
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3 border-b border-white/[0.06] px-4">
              <span aria-hidden="true" className="text-[15px] text-zinc-500">
                ⌕
              </span>
              <input
                ref={inputRef}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={onInputKey}
                placeholder="搜索板块…"
                aria-label="搜索板块"
                role="combobox"
                aria-expanded="true"
                aria-controls="cmd-list"
                aria-activedescendant={list[idx] ? `cmd-${list[idx].key}` : undefined}
                className="h-14 w-full bg-transparent text-[16px] text-zinc-100 outline-none placeholder:text-zinc-600"
              />
              <kbd className="shrink-0 rounded-md bg-white/[0.06] px-2 py-1 font-mono text-[11px] text-zinc-500">
                Esc
              </kbd>
            </div>
            <ul id="cmd-list" role="listbox" aria-label="板块" className="max-h-[320px] overflow-y-auto p-2">
              {list.length === 0 && (
                <li className="px-3 py-8 text-center text-[14px] text-zinc-500">没有匹配的板块</li>
              )}
              {list.map((i, n) => (
                <li key={i.key} id={`cmd-${i.key}`} role="option" aria-selected={n === idx}>
                  <button
                    type="button"
                    onMouseEnter={() => setIdx(n)}
                    onClick={() => go(i)}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                      n === idx ? "bg-white/[0.09]" : "hover:bg-white/[0.05]"
                    }`}
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] font-mono text-[12px] uppercase text-zinc-400">
                      {i.key}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium text-zinc-100">
                        {i.title}
                      </span>
                      <span className="block truncate text-[12px] text-zinc-500">{i.desc}</span>
                    </span>
                    <span aria-hidden="true" className="text-[13px] text-zinc-600">
                      ↵
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between border-t border-white/[0.06] px-4 py-2.5 text-[12px] text-zinc-600">
              <span>↑ ↓ 移动 · Enter 打开 · ? 快捷键</span>
              <span>⌘K</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
