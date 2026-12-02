// 规划反思板块类型与反思问题模板

export type EntryType = "plan" | "reflect" | "idea";

export const ENTRY_TYPES: EntryType[] = ["plan", "reflect", "idea"];

export const ENTRY_LABELS: Record<EntryType, string> = {
  plan: "规划",
  reflect: "反思",
  idea: "想法",
};

export const ENTRY_EMOJI: Record<EntryType, string> = {
  plan: "📋",
  reflect: "🔍",
  idea: "💡",
};

export type DailyEntry = {
  id: number;
  date: string; // YYYY-MM-DD
  type: EntryType;
  content: string;
  /** AI 总结（Markdown 要点列表）；没总结过为空字符串 */
  summary?: string;
  updated_at: string;
};

export function isEntryType(v: unknown): v is EntryType {
  return typeof v === "string" && ENTRY_TYPES.includes(v as EntryType);
}

// 反思区的固定引导问题模板（逐条回答，按维度分组）
export type ReflectQuestion = {
  key: string;
  label: string;
  hint: string;
};

export const REFLECT_QUESTIONS: ReflectQuestion[] = [
  { key: "sleep", label: "睡眠", hint: "睡得够吗？一整天困不困？精神状态怎么样？" },
  { key: "study", label: "学习", hint: "学了多久？效率如何？学完满足吗、开心吗？" },
  { key: "fitness", label: "健身", hint: "练了多久？状态怎么样？有没有不舒服？练完开心吗？" },
  { key: "diet", label: "饮食", hint: "三餐吃了什么？吃够了吗？有没有乱吃、情绪化进食？" },
  { key: "best", label: "做得最好", hint: "今天做得最好的一件事是什么？" },
  { key: "improve", label: "最该改", hint: "今天最该改的一件事是什么？" },
  { key: "tomorrow", label: "明天", hint: "明天最重要的一件事是什么？" },
];
