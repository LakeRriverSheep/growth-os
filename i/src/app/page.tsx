import Link from "next/link";

// 首页 = I 的入口：所有板块统一成完全相同的卡片尺寸与结构，6 张卡片一样大，不长短不一。
const sections = [
  {
    href: "/planner",
    emoji: "🗓",
    title: "今日 · 周计划",
    desc: "一周全见，点空格排日程",
  },
  {
    href: "/goal/fitness",
    emoji: "💪",
    title: "健身",
    desc: "吃练计划 · 打卡",
  },
  {
    href: "/diet",
    emoji: "🍚",
    title: "饮食",
    desc: "三餐记录 · 每周回顾",
  },
  {
    href: "/write",
    emoji: "📝",
    title: "规划反思",
    desc: "每天写一点 · 每周回顾",
  },
  {
    href: "/cards.html",
    emoji: "🃏",
    title: "思想卡片",
    desc: "反思 · 浓缩 · 内化",
  },
  {
    href: "/me",
    emoji: "🧭",
    title: "我",
    desc: "想成为的人 · 该做的 · 不该做的",
  },
];

// 统一卡片：固定高度 + 顶部标题行（emoji + 标题 + 箭头）+ 底部说明行
// 说明文字强制单行省略，标题单行，确保任何内容下都严格等高
const cardCls =
  "flex h-28 flex-col justify-between overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4 transition-colors hover:border-zinc-600";

const titleCls = "truncate text-base font-semibold";
const descCls = "mt-0.5 truncate text-[11px] leading-5 text-zinc-500";

export default function Home() {
  return (
    <div className="flex min-h-screen flex-col bg-zinc-950 text-zinc-100">
      {/* 顶部标识 */}
      <header className="flex items-baseline gap-3 px-6 pt-6 pb-1">
        <h1 className="text-3xl font-bold tracking-tight">I</h1>
        <p className="text-xs text-zinc-500">电子版的自己</p>
      </header>

      <main className="flex-1 px-5 pb-10 pt-4">
        {/* 统一网格：所有板块卡片等大，2 列（移动）/ 3 列（桌面） */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {sections.map((s) => (
            <Link key={s.title} href={s.href} className={cardCls}>
              <div className="flex items-start justify-between">
                <span className="text-2xl">{s.emoji}</span>
                <span className="text-xs text-zinc-600">→</span>
              </div>
              <div>
                <h2 className={titleCls}>{s.title}</h2>
                <p className={descCls}>{s.desc}</p>
              </div>
            </Link>
          ))}
        </div>
      </main>

      <footer className="px-5 pb-5 pt-2 text-center text-[11px] leading-5 text-zinc-600">
        <a
          href="https://beian.miit.gov.cn/"
          target="_blank"
          rel="noopener noreferrer"
          className="transition-colors hover:text-zinc-400"
        >
          湘ICP备2026064534号
        </a>
      </footer>
    </div>
  );
}
