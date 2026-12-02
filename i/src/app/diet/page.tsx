import { todayYmd, mondayOf } from "@/lib/date";
import MealLogView from "./_components/MealLogView";

export const metadata = { title: "饮食 · I" };
export const dynamic = "force-dynamic";

export default function DietPage() {
  return <MealLogView today={todayYmd()} initialMonday={mondayOf(todayYmd())} />;
}
