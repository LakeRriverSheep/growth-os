import { todayYmd, mondayOf } from "@/lib/date";
import PageHeader from "@/app/_components/PageHeader";
import EntryWeekView from "./_components/EntryWeekView";

export const metadata = { title: "规划反思 · I" };
export const dynamic = "force-dynamic";

export default function WritePage() {
  return (
    <div className="min-h-[100dvh] bg-zinc-950 text-zinc-100">
      <PageHeader title="规划反思" sub="每天写一点 · 每周回顾" />
      <EntryWeekView today={todayYmd()} initialMonday={mondayOf(todayYmd())} />
    </div>
  );
}
