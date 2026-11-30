import TrainingLog from "./TrainingLog";

export const metadata = { title: "健身 · I" };

// 只做记录：动作 / 重量 / 次数 / 组数 + 组间休息倒计时。
// 原来的「填问卷 → AI 生成训练计划」已下线（FitnessForm / PlanView 已删除，需要时从 git 历史捞回）。
export default function FitnessPage() {
  return <TrainingLog />;
}
