import { NextRequest, NextResponse } from "next/server";
import { aiText } from "@/lib/ai";
import { safeJson, strField, isDateStr, jsonErr } from "@/lib/http";
import { isEntryType } from "@/lib/entries";
import { upsertEntrySummary } from "@/lib/entrySummary";
import {
  SUMMARIZE_SYSTEM,
  summarizeUserPrompt,
  localSummarize,
  cleanSummary,
} from "@/lib/summarize";
import { withUndo } from "@/lib/undo";

// 「AI 总结」：规划/反思/想法三个自由填写区点「AI 总结」时调用。
// POST /api/summarize  body { text, kind?, date?, type? } → { summary, source, saved }
// 带了合法 date+type 就顺手落库（entry_summaries），重新打开/周视图都能看到。
// 没配 AI key 或调用失败时走本地降级（与项目「不填 key 也能跑」的约定一致）。
async function handlePOST(req: NextRequest) {
  const body = await safeJson(req);
  if (!body) return jsonErr("请求体必须是 JSON 对象");

  const text = strField(body.text, 20000).trim();
  if (!text) return jsonErr("text 不能为空");

  const kind = typeof body.kind === "string" ? body.kind.slice(0, 16) : "";
  const date = strField(body.date, 10);
  const type = typeof body.type === "string" ? body.type : "";

  const res = await aiText(SUMMARIZE_SYSTEM, summarizeUserPrompt(text, kind), {
    maxTokens: 600,
    temperature: 0.3,
  });

  let source: "ai" | "local" = "local";
  let summary = "";
  if (res.ok) {
    summary = cleanSummary(res.text);
    if (summary) source = "ai";
  }
  if (!summary) summary = localSummarize(text);

  // date+type 合法才落库；存失败要让前端知道，避免“看着有总结、重开就没了”
  let saved = false;
  if (isDateStr(date) && isEntryType(type)) {
    try {
      await upsertEntrySummary(date, type, summary);
      saved = true;
    } catch {
      return jsonErr("总结已生成，但保存失败，请重试", 500);
    }
  }

  return NextResponse.json({ summary, source, saved });
}

// 全局撤销：成功后记一步（见 lib/undo.ts）
export const POST = withUndo("保存 AI 总结", handlePOST);
