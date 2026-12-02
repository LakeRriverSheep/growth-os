import { todayYmd, mondayOf } from "@/lib/date";
import PageHeader from "@/app/_components/PageHeader";
import MealLogView from "./_components/MealLogView";

export const metadata = { title: "饮食 · I" };
export const dynamic = "force-dynamic";

export default function DietPage() {
  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-zinc-950 text-zinc-100">
      <PageHeader title="饮食" sub="三餐记录 · 每周回顾" />
      <MealLogView today={todayYmd()} initialMonday={mondayOf(todayYmd())} />
    </div>
  );
}
