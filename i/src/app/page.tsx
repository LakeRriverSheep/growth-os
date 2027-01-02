import { headers } from "next/headers";
import { redirect } from "next/navigation";
import IosGroup, { type IosItem } from "./_components/ui/IosGroup";
import SiteFooter from "./_components/SiteFooter";

// 当日日期属于情境信息，不能固化在构建产物里
export const dynamic = "force-dynamic";

function dateLabel(): string {
  const d = new Date();
  const fmt = (o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", ...o }).format(d);
  return `${fmt({ month: "long", day: "numeric" })} ${fmt({ weekday: "long" })}`;
}

const daily: IosItem[] = [
  {
    href: "/planner",
    icon: "计",
    tone: "blue",
    title: "今日 · 周计划",
    desc: "一周全见，点空格排日程",
  },
  {
    href: "/goal/fitness",
    icon: "练",
    tone: "teal",
    title: "健身",
    desc: "吃练计划 · 打卡",
  },
  {
    href: "/diet",
    icon: "食",
    tone: "orange",
    title: "饮食",
    desc: "三餐记录 · 每周回顾",
  },
];

const growth: IosItem[] = [
  {
    href: "/write",
    icon: "写",
    tone: "purple",
    title: "规划反思",
    desc: "每天写一点 · 每周回顾",
  },
  {
    href: "/me",
    icon: "我",
    tone: "green",
    title: "我",
    desc: "想成为的人 · 思想卡片 · 每日目标",
  },
];

/** 手机端（含新出的 UA-CH 提示）访问 `/` 直接落到周计划；桌面仍显示 5 板块入口 */
async function isMobileRequest(): Promise<boolean> {
  const h = await headers();
  const ua = h.get("user-agent") ?? "";
  if (h.get("sec-ch-ua-mobile") === "?1") return true;
  return /Android|iPhone|iPod|Windows Phone|Mobile/i.test(ua);
}

export default async function Home() {
  if (await isMobileRequest()) redirect("/planner");
  return (
    <div className="ios-screen flex min-h-screen flex-col">
      <main className="ios-page flex-1">
        <header>
          <p className="ios-eyebrow">{dateLabel()}</p>
          <h1 className="ios-large-title glass-title">I</h1>
          <p className="ios-subtitle">电子版的自己</p>
        </header>

        <IosGroup label="日常" items={daily} />
        <IosGroup label="成长" items={growth} />
      </main>
      <div className="ios-page">
        <SiteFooter />
      </div>
    </div>
  );
}
