"use client";
import React, { useEffect, useMemo, useRef, useState } from "react";

// 轻量 Markdown 渲染：支持标题、粗体、斜体、行内代码、代码块、引用、列表、链接、分隔线。
// 输出 React 元素（已做 HTML 转义，防 XSS）。

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// 链接只放行 http(s)/mailto 和站内相对地址；javascript:、data: 等一律按纯文本显示。
// 入参是 escapeHtml 之后的文本，这里把 & 还原，其余保持转义状态由 React 输出时再转义。
function safeHref(raw: string): { href: string; external: boolean } | null {
  const url = raw.trim().replace(/&amp;/g, "&");
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return { href: url, external: true };
  if (/^mailto:/i.test(url)) return { href: url, external: false };
  if (/^(\/(?!\/)|#|\.{1,2}\/)/.test(url)) return { href: url, external: false };
  return null;
}

// 行内语法：粗体 **x**、斜体 *x*、行内代码 `x`、链接 [text](url)
function renderInline(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // 先转义，再在安全字符串上匹配
  const esc = escapeHtml(text);
  // 用占位方式处理：先处理链接，再处理其他
  const regex =
    /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]*\]\([^)]*\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let idx = 0;
  while ((m = regex.exec(esc)) !== null) {
    if (m.index > last) nodes.push(esc.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith("**")) {
      nodes.push(<strong key={idx++}>{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith("`")) {
      nodes.push(
        <code key={idx++} className="rounded bg-zinc-800 px-1 py-0.5 font-mono text-[0.85em]">
          {tok.slice(1, -1)}
        </code>,
      );
    } else if (tok.startsWith("*")) {
      nodes.push(<em key={idx++}>{tok.slice(1, -1)}</em>);
    } else {
      // 链接
      const lm = /^\[([^\]]*)\]\(([^)]*)\)$/.exec(tok);
      const link = lm ? safeHref(lm[2]) : null;
      if (lm && link) {
        nodes.push(
          <a
            key={idx++}
            href={link.href}
            target={link.external ? "_blank" : undefined}
            rel={link.external ? "noopener noreferrer" : undefined}
            className="text-sky-400 underline underline-offset-2 hover:text-sky-300"
          >
            {lm[1]}
          </a>,
        );
      } else {
        nodes.push(tok);
      }
    }
    last = m.index + tok.length;
  }
  if (last < esc.length) nodes.push(esc.slice(last));
  return nodes;
}

export function Markdown({ source }: { source: string }) {
  const html = useMemo(() => render(source), [source]);
  return <div className="markdown-body space-y-3 text-zinc-200">{html}</div>;
}

function render(source: string): React.ReactNode[] {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const out: React.ReactNode[] = [];
  let i = 0;
  let idx = 0;

  while (i < lines.length) {
    const line = lines[i];

    // 代码块
    if (line.trim().startsWith("```")) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        buf.push(lines[i]);
        i++;
      }
      i++; // 跳过结尾 ```
      out.push(
        <pre key={idx++} className="overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 text-[13px] leading-6 text-zinc-300">
          <code>{escapeHtml(buf.join("\n"))}</code>
        </pre>,
      );
      continue;
    }

    const trimmed = line.trim();

    // 空行
    if (trimmed === "") {
      i++;
      continue;
    }

    // 分隔线
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      out.push(<hr key={idx++} className="border-zinc-800" />);
      i++;
      continue;
    }

    // 标题
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const level = h[1].length;
      const text = h[2];
      const cls: Record<number, string> = {
        1: "text-xl font-bold",
        2: "text-lg font-bold",
        3: "text-base font-semibold",
        4: "text-sm font-semibold",
        5: "text-sm font-medium",
        6: "text-xs font-medium text-zinc-400",
      };
      out.push(
        React.createElement(`h${level}`, { key: idx++, className: cls[level] }, renderInline(text)),
      );
      i++;
      continue;
    }

    // 无序列表
    if (/^[-*+]\s+/.test(line)) {
      const items: React.ReactNode[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i])) {
        items.push(<li key={idx++}>{renderInline(lines[i].replace(/^[-*+]\s+/, ""))}</li>);
        i++;
      }
      out.push(<ul key={idx++} className="list-disc space-y-1 pl-5">{items}</ul>);
      continue;
    }

    // 有序列表
    if (/^\d+\.\s+/.test(line)) {
      const items: React.ReactNode[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
        items.push(<li key={idx++}>{renderInline(lines[i].replace(/^\d+\.\s+/, ""))}</li>);
        i++;
      }
      out.push(<ol key={idx++} className="list-decimal space-y-1 pl-5">{items}</ol>);
      continue;
    }

    // 引用
    if (line.startsWith(">")) {
      const buf: string[] = [];
      while (i < lines.length && lines[i].startsWith(">")) {
        buf.push(lines[i].replace(/^>\s?/, ""));
        i++;
      }
      out.push(
        <blockquote key={idx++} className="border-l-2 border-zinc-600 pl-3 text-zinc-400">
          {buf.map((b, bi) => (
            <p key={bi}>{renderInline(b)}</p>
          ))}
        </blockquote>,
      );
      continue;
    }

    // 普通段落（合并连续的非空、非特殊行）
    const para: string[] = [line];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^(#{1,6})\s+/.test(lines[i]) &&
      !/^[-*+]\s+/.test(lines[i]) &&
      !/^\d+\.\s+/.test(lines[i]) &&
      !lines[i].startsWith(">") &&
      !lines[i].trim().startsWith("```") &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim())
    ) {
      para.push(lines[i]);
      i++;
    }
    out.push(<p key={idx++} className="leading-7">{renderInline(para.join(" "))}</p>);
  }

  return out;
}

// 飞书式无边框编辑器：直接打字，无文字框。
// 顶部一行「编辑/预览」切换；编辑态是无边框 textarea，预览态是无边框的 Markdown 渲染。
// fill=true 时撑满父容器剩余高度（内容多了内部滚动）；否则自动增高、随页面滚动。
export function MarkdownEditor({
  value,
  onChange,
  onBlur,
  placeholder,
  autoFocus,
  fill,
  summarizeKind,
  summarizeDate,
  initialSummary,
  onSummarySaved,
}: {
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  autoFocus?: boolean;
  fill?: boolean;
  summarizeKind?: string;
  /** 传了日期就把总结按「日期 + summarizeKind」落库，重开/周视图都能看到 */
  summarizeDate?: string;
  /** 打开时带回已保存的总结 */
  initialSummary?: string;
  /** 总结保存成功后通知父组件，切 tab 回来时 initialSummary 不会还是旧的 */
  onSummarySaved?: (summary: string) => void;
}) {
  const [mode, setMode] = useState<"edit" | "preview">("edit");
  const [summary, setSummary] = useState<string | null>(initialSummary?.trim() || null);
  const [summarizing, setSummarizing] = useState(false);
  const [summarizeError, setSummarizeError] = useState<string | null>(null);
  const taRef = useRef<HTMLTextAreaElement | null>(null);

  // 父组件从库里重新拉到总结（全局撤销还原 / 重新打开）时同步过来
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 同步父组件重新拉到的总结（撤销还原）
    setSummary(initialSummary?.trim() || null);
  }, [initialSummary]);

  // 非 fill：自动增高，内容撑开，不出现内部滚动条，整页随之滚动
  useEffect(() => {
    if (fill) return;
    const ta = taRef.current;
    if (!ta || mode !== "edit") return;
    ta.style.height = "auto";
    ta.style.height = `${ta.scrollHeight}px`;
  }, [value, mode, fill]);

  // fill：父容器是 flex-col 且高度由 flex-1 分配（computed height 是 auto），
  // 所以子元素不能用 h-full（百分比高度对 auto 父级不生效，会退化成一行），
  // 要用 flex-1 把剩余高度真正吃掉，整块空白区域才都能点进去打字。
  const textareaCls = fill
    ? "min-h-0 w-full flex-1 resize-none bg-transparent text-base leading-7 text-zinc-100 placeholder-zinc-500 outline-none"
    : "min-h-[40dvh] w-full resize-none overflow-hidden bg-transparent text-base leading-7 text-zinc-100 placeholder-zinc-500 outline-none";

  async function handleSummarize() {
    const text = value.trim();
    if (!text) {
      setSummary(null);
      setSummarizeError("还没有内容，先写点什么再总结");
      return;
    }
    setSummarizing(true);
    setSummarizeError(null);
    try {
      const res = await fetch("/api/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: value,
          kind: summarizeKind,
          date: summarizeDate,
          type: summarizeKind,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        summary?: string;
        error?: string;
      } | null;
      if (!res.ok || !data?.summary) {
        throw new Error(data?.error || "总结失败");
      }
      setSummary(data.summary);
      onSummarySaved?.(data.summary);
    } catch (e) {
      setSummary(null);
      setSummarizeError(e instanceof Error ? e.message : "总结失败");
    } finally {
      setSummarizing(false);
    }
  }

  return (
    <div className={fill ? "flex min-h-0 flex-1 flex-col" : ""}>
      <div className="mb-1 flex shrink-0 items-center justify-end gap-1">
        <button
          type="button"
          onClick={() => setMode("edit")}
          aria-pressed={mode === "edit"}
          className={`inline-flex min-h-11 items-center rounded-lg px-3 text-xs transition-colors ${
            mode === "edit" ? "bg-zinc-800 text-zinc-100" : "text-zinc-500 hover:text-zinc-300"
          }`}
        >
          编辑
        </button>
        <button
          type="button"
          onClick={() => setMode("preview")}
          aria-pressed={mode === "preview"}
          className={`inline-flex min-h-11 items-center rounded-lg px-3 text-xs transition-colors ${
            mode === "preview" ? "bg-zinc-800 text-zinc-100" : "text-zinc-500 hover:text-zinc-300"
          }`}
        >
          预览
        </button>
        <button
          type="button"
          onClick={handleSummarize}
          disabled={summarizing}
          aria-busy={summarizing}
          className={`inline-flex min-h-11 items-center rounded-lg px-3 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
            summarizing
              ? "text-amber-400"
              : "text-amber-400 hover:bg-zinc-800 hover:text-amber-300"
          }`}
        >
          {summarizing ? "总结中…" : "AI 总结"}
        </button>
      </div>

      {summary && (
        <div className="mb-2 shrink-0 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
          <div className="mb-1 flex items-center justify-between">
            <p className="text-xs font-semibold text-amber-400">✨ AI 总结</p>
            <button
              type="button"
              onClick={() => setSummary(null)}
              aria-label="关闭 AI 总结"
              className="-my-1.5 -mr-1 flex h-9 items-center rounded-lg px-2 text-xs text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
            >
              关闭
            </button>
          </div>
          <div className="max-h-[40vh] overflow-y-auto">
            <Markdown source={summary} />
          </div>
        </div>
      )}
      {summarizeError && (
        <div
          role="alert"
          className="mb-2 shrink-0 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2 text-xs text-red-400"
        >
          {summarizeError}
        </div>
      )}
      {mode === "edit" ? (
        <textarea
          ref={taRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          placeholder={placeholder}
          aria-label={placeholder || "正文"}
          autoFocus={autoFocus}
          rows={fill ? undefined : 1}
          className={textareaCls}
        />
      ) : (
        <div className={fill ? "min-h-0 flex-1 overflow-y-auto" : "min-h-[40dvh] w-full"}>
          {value.trim() ? (
            <Markdown source={value} />
          ) : (
            <p className="text-sm text-zinc-500">（还没有内容）</p>
          )}
        </div>
      )}
    </div>
  );
}
