"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

// 「我」页 · 思想卡片分区
// 数据来自 /api/me/cards（与旧 cards.html 同源、只读），包含加载/空/错误态与键盘可达的展开交互
type Card = { id: string; kind?: string; title?: string; date?: string; updated?: number } & Record<
  string,
  unknown
>;

const KIND: Record<string, { label: string; tone: string }> = {
  reflection: { label: "反思", tone: "text-[#0a84ff] bg-[rgba(10,132,255,0.14)]" },
  rule: { label: "规则", tone: "text-[#ff9f0a] bg-[rgba(255,159,10,0.14)]" },
  principle: { label: "思想", tone: "text-[#bf5af2] bg-[rgba(191,90,242,0.14)]" },
  thought: { label: "一句话", tone: "text-[#30d158] bg-[rgba(48,209,88,0.14)]" },
};

const LABELS: Record<string, string> = {
  event: "事情经过",
  rule: "规则",
  trigger: "触发点",
  fact: "事实",
  scene: "场景",
  why: "为什么",
  essence: "核心",
  detail: "细节",
  source: "来源",
  content: "内容",
  text: "正文",
  note: "备注",
};

const SKIP = new Set(["id", "kind", "title", "date", "created", "updated", "reviews", "baseCount", "dismissed", "seed"]);

function fields(c: Card): [string, string][] {
  return Object.entries(c)
    .filter(([k, v]) => !SKIP.has(k) && typeof v === "string" && (v as string).trim())
    .map(([k, v]) => [LABELS[k] ?? k, String(v)] as [string, string]);
}

export default function CardsSection() {
  const [cards, setCards] = useState<Card[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    setState("loading");
    try {
      const r = await fetch("/api/me/cards");
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { cards?: Card[] };
      setCards(j.cards ?? []);
      setState("ready");
    } catch {
      setState("error");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const c of cards) m[c.kind ?? "other"] = (m[c.kind ?? "other"] ?? 0) + 1;
    return m;
  }, [cards]);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return cards;
    return cards.filter((c) =>
      [c.title, ...fields(c).map(([, v]) => v)].join(" ").toLowerCase().includes(s),
    );
  }, [cards, q]);

  if (state === "loading") {
    return (
      <div className="space-y-2" aria-label="加载思想卡片中" role="status">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-14 animate-pulse rounded-xl bg-white/[0.04]" />
        ))}
      </div>
    );
  }

  if (state === "error") {
    return (
      <div className="flex flex-col items-start gap-3 rounded-xl bg-white/[0.03] px-4 py-6">
        <p className="text-[14px] text-zinc-400">卡片读取失败</p>
        <button
          type="button"
          onClick={() => void load()}
          className="h-11 rounded-xl bg-white/[0.08] px-4 text-[14px] font-medium text-zinc-100 transition-colors hover:bg-white/[0.14]"
        >
          重试
        </button>
      </div>
    );
  }

  if (cards.length === 0) {
    return (
      <div className="rounded-xl bg-white/[0.03] px-5 py-8 text-center">
        <p className="text-[15px] font-medium text-zinc-200">还没有思想卡片</p>
        <p className="mt-1.5 text-[13px] text-zinc-500">
          旧卡片库的内容会自动出现在这里，无需迁移
        </p>
        <a
          href="/cards.html"
          className="mt-4 inline-flex h-11 items-center rounded-xl bg-[#0a84ff] px-4 text-[14px] font-medium text-white transition-opacity hover:opacity-90"
        >
          打开旧卡片库
        </a>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {Object.entries(KIND).map(([k, v]) => (
          <span key={k} className={`rounded-full px-2.5 py-1 text-[12px] ${v.tone}`}>
            {v.label} {counts[k] ?? 0}
          </span>
        ))}
        <span className="ml-auto text-[12px] text-zinc-500">共 {cards.length} 张</span>
      </div>

      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="搜索卡片内容…"
        aria-label="搜索卡片内容"
        className="mb-3 h-11 w-full rounded-xl border border-white/10 bg-black/40 px-3.5 text-[14px] text-zinc-100 outline-none placeholder:text-zinc-500 focus:border-[#0a84ff]"
      />

      <ul className="divide-y divide-white/[0.07]">
        {list.map((c) => {
          const meta = KIND[c.kind ?? ""] ?? { label: c.kind ?? "卡片", tone: "text-zinc-400 bg-white/[0.06]" };
          const fs = fields(c);
          const expanded = open === c.id;
          return (
            <li key={c.id}>
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setOpen(expanded ? null : c.id)}
                className="flex w-full items-center gap-3 py-3 text-left transition-colors hover:bg-white/[0.03]"
              >
                <span className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] ${meta.tone}`}>
                  {meta.label}
                </span>
                <span className="min-w-0 flex-1 truncate text-[15px] text-zinc-100">
                  {c.title || "（无标题）"}
                </span>
                {c.date && (
                  <span className="hidden shrink-0 text-[12px] tabular-nums text-zinc-500 sm:inline">
                    {c.date}
                  </span>
                )}
                <span aria-hidden="true" className="shrink-0 text-[13px] text-zinc-500">
                  {expanded ? "−" : "+"}
                </span>
              </button>
              {expanded && (
                <dl className="space-y-3 rounded-xl bg-white/[0.03] px-4 py-4">
                  {fs.length === 0 && <p className="text-[13px] text-zinc-500">这张卡片没有正文</p>}
                  {fs.map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                        {k}
                      </dt>
                      <dd className="mt-1 whitespace-pre-wrap text-[14px] leading-7 text-zinc-300">
                        {v}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </li>
          );
        })}
        {list.length === 0 && (
          <li className="py-8 text-center text-[14px] text-zinc-500">没有匹配的卡片</li>
        )}
      </ul>
    </div>
  );
}
