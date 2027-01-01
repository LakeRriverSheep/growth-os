"use client";

import { useEffect, useRef, useState } from "react";
import { newUndoGroup } from "@/lib/undoClient";
import type { VoiceOp } from "@/lib/voice";

/**
 * 语音/文字添加日程 · 预览确认面板（MVP 第一步：文本输入）。
 * 流程：输入一句中文 → /api/voice 解析成 ops → 用户确认 → 串行复用现有写接口，
 * 整批带 X-Undo-Group，撤销条一次全撤。
 */
export default function VoicePanel({
  onClose,
  onDone,
}: {
  onClose: () => void;
  /** 批量执行成功后让页面重新拉数据 */
  onDone: () => void;
}) {
  const [text, setText] = useState("");
  const [ops, setOps] = useState<VoiceOp[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const boxRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    boxRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  /** 能直接执行的条目：没有 problem；del 必须已匹配到 eventId */
  const valid = (ops ?? []).filter(
    (o) => !o.problem && (o.action === "add" || (typeof o.eventId === "number" && o.eventId > 0)),
  );

  async function parse() {
    if (busy || !text.trim()) return;
    setBusy(true);
    setErr(null);
    setOps(null);
    try {
      const r = await fetch("/api/voice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const j = (await r.json().catch(() => null)) as { ops?: VoiceOp[]; error?: string } | null;
      if (!r.ok) {
        setErr(j?.error ?? `解析失败（${r.status}）`);
        return;
      }
      const list = j?.ops ?? [];
      setOps(list);
      if (list.length === 0) {
        setErr("没解析出日程，换个说法试试（例：明天早上6点做仰卧起坐，做到6点半）");
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "网络错误");
    } finally {
      setBusy(false);
    }
  }

  async function run() {
    if (busy || valid.length === 0) return;
    setBusy(true);
    setErr(null);
    const group = newUndoGroup();
    let ok = 0;
    try {
      for (const o of valid) {
        let res: Response;
        if (o.action === "add") {
          res = await fetch("/api/events", {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-Undo-Group": group },
            body: JSON.stringify({
              date: o.date,
              start: o.start,
              end: o.end,
              title: o.title,
              ...(o.kind ? { kind: o.kind } : {}),
            }),
          });
        } else {
          res = await fetch(`/api/events?id=${o.eventId}`, {
            method: "DELETE",
            headers: { "X-Undo-Group": group },
          });
        }
        if (res.ok) ok += 1;
      }
      if (ok > 0) {
        setDone(true);
        onDone();
        setTimeout(onClose, 1100);
      } else {
        setErr("一条都没执行成功，请稍后再试");
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "网络错误");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {/* 遮罩：点外面关闭 */}
      <div className="fixed inset-0 z-[65] bg-black/55" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-label="语音添加日程"
        className="pointer-events-none fixed inset-x-0 z-[70] flex justify-center"
        style={{ bottom: "calc(96px + env(safe-area-inset-bottom))" }}
      >
        <div className="pointer-events-auto w-[min(420px,calc(100vw-24px))] rounded-2xl border border-zinc-800 bg-zinc-900/95 p-3 shadow-2xl shadow-black/70 backdrop-blur-xl">
          <p className="mb-2 text-[13px] font-semibold text-zinc-200">语音 / 文字添加日程</p>
          <textarea
            ref={boxRef}
            value={text}
            rows={2}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void parse();
              }
            }}
            placeholder="例：明天早上6点做仰卧起坐，做到6点半"
            className="w-full resize-y rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-[14px] leading-6 text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-[#0a84ff]"
          />

          {ops && (
            <ul className="mt-2 max-h-52 space-y-1.5 overflow-y-auto">
              {ops.map((o, i) => {
                const bad = !!o.problem;
                const runnable =
                  !bad && (o.action === "add" || (typeof o.eventId === "number" && o.eventId > 0));
                return (
                  <li
                    key={i}
                    className={`rounded-lg bg-zinc-950/50 px-2.5 py-2 ${bad ? "opacity-60" : ""}`}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          o.action === "add"
                            ? "bg-emerald-500/15 text-emerald-400"
                            : "bg-red-500/15 text-red-400"
                        }`}
                      >
                        {o.action === "add" ? "＋ 新增" : "－ 删除"}
                      </span>
                      <span className="shrink-0 text-[12px] tabular-nums text-zinc-400">
                        {o.date.slice(5)} {o.start ? `${o.start}${o.end ? `–${o.end}` : ""}` : ""}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[13px] text-zinc-200">
                        {o.title || "（无标题）"}
                      </span>
                      <span
                        className={`shrink-0 text-[10px] ${
                          bad ? "text-red-400" : runnable ? "text-zinc-600" : "text-amber-400"
                        }`}
                      >
                        {bad ? "有问题" : runnable ? "就绪" : "未匹配"}
                      </span>
                    </div>
                    {o.problem && <p className="mt-1 text-[11px] text-red-400">{o.problem}</p>}
                  </li>
                );
              })}
            </ul>
          )}

          {err && <p className="mt-2 text-[12px] text-red-400">{err}</p>}
          {done && <p className="mt-2 text-[12px] text-emerald-400">已执行，可一次撤销 ↩</p>}

          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => void parse()}
              disabled={busy || !text.trim()}
              className="min-h-10 flex-1 rounded-xl bg-zinc-800 px-3 text-[13px] font-medium text-zinc-100 transition-colors hover:bg-zinc-700 disabled:opacity-40"
            >
              {busy && !ops ? "解析中…" : ops ? "重新解析" : "解析"}
            </button>
            {ops && (
              <button
                type="button"
                onClick={() => void run()}
                disabled={busy || valid.length === 0 || done}
                className="min-h-10 flex-1 rounded-xl bg-emerald-500 px-3 text-[13px] font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-40"
              >
                {busy ? "执行中…" : `执行 ${valid.length} 条`}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="min-h-10 rounded-xl px-3 text-[13px] text-zinc-400 transition-colors hover:text-zinc-100"
            >
              关闭
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
