import { NextResponse } from "next/server";
import { dbAll } from "@/lib/db";
import { jsonErr } from "@/lib/http";

// 动作使用统计：历史训练里每个动作出现在多少天、总共多少组。
// 「添加动作」用它把常练的动作排在前面，并生成顶部的「常用」快捷入口。
export async function GET() {
  try {
    const rows = await dbAll<{ exercise_name: string; day_count: number; set_count: number }>(
      "SELECT exercise_name, COUNT(DISTINCT date) AS day_count, COUNT(*) AS set_count " +
        "FROM exercise_sets GROUP BY exercise_name ORDER BY day_count DESC, set_count DESC LIMIT 200",
    );
    return NextResponse.json(
      rows.map((r) => ({
        name: String(r.exercise_name ?? ""),
        days: Number(r.day_count ?? 0),
        sets: Number(r.set_count ?? 0),
      })),
    );
  } catch {
    return jsonErr("读取动作统计失败", 500);
  }
}
