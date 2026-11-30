import TrainingLog from "./TrainingLog";

export const metadata = { title: "健身 · I" };

// 只做记录，一组一行：同一个动作可以有多组、每组重量次数各不同，
// 做完一组点「完成这组」→ 这一组下面直接接上组间休息倒计时。
// 原来的「填问卷 → AI 生成训练计划」已下线（FitnessForm / PlanView 已删除，需要时从 git 历史捞回）。
export default function FitnessPage() {
  return <TrainingLog />;
}
