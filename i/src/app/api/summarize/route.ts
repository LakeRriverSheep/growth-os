import { NextRequest, NextResponse } from "next/server";
import { aiText } from "@/lib/ai";
import { safeJson, strField, jsonErr } from "@/lib/http";
import {
  SUMMARIZE_SYSTEM,
  summarizeUserPrompt,
  localSummarize,
  cleanSummary,
} from "@/lib/summarize";

// 「AI 总结」：规划/反思/想法三个自由填写区点「AI 总结」时调用。
// POST /api/summarize  body { text, kind? } → { summary, source }
// 没配 AI key 或调用失败时走本地降级（与项目「不填 key 也能跑」的约定一致）。
export async function POST(req: NextRequest) {
  const body = await safeJson(req);
  if (!body) return jsonErr("请求体必须是 JSON 对象");

  const text = strField(body.text, 20000).trim();
  if (!text) return jsonErr("text 不能为空");

  const kind = typeof body.kind === "string" ? body.kind.slice(0, 16) : "";

  const res = await aiText(SUMMARIZE_SYSTEM, summarizeUserPrompt(text, kind), {
    maxTokens: 400,
    temperature: 0.3,
  });

  if (!res.ok) {
    return NextResponse.json({ summary: localSummarize(text), source: "local" });
  }

  const summary = cleanSummary(res.text);
  if (!summary) {
    return NextResponse.json({ summary: localSummarize(text), source: "local" });
  }
  return NextResponse.json({ summary, source: "ai" });
}
