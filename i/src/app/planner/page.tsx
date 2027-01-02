import { redirect } from "next/navigation";

// 周计划已并入首页，旧路径直接跳转
export default function PlannerPage() {
  redirect("/");
}
