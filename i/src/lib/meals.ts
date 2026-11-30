// 饮食记录（三餐）类型与校验

export type MealKey = "breakfast" | "lunch" | "dinner";

export const MEAL_KEYS: MealKey[] = ["breakfast", "lunch", "dinner"];

export const MEAL_LABELS: Record<MealKey, string> = {
  breakfast: "早餐",
  lunch: "中餐",
  dinner: "晚餐",
};

export type MealLog = {
  id: number;
  date: string; // YYYY-MM-DD
  meal: MealKey;
  images: string[]; // base64 data URL
  note: string; // 感受/文字记录
  updated_at: string;
};

export function isMealKey(v: unknown): v is MealKey {
  return typeof v === "string" && MEAL_KEYS.includes(v as MealKey);
}
