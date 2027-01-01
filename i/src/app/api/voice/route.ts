import { NextRequest, NextResponse } from "next/server";
import { dbAll, type Row } from "@/lib/db";
import { isDateStr, jsonErr, safeJson, strField } from "@/lib/http";
import { addDays, todayYmd, weekdayCn } from "@/lib/date";
import { aiJson, aiRuntime } from "@/lib/ai";
import { matchDelEvents, normalizeVoiceOps, voiceSystemPrompt, type VoiceOp } from "@/lib/voice";

// 语音/文字添加日程 · 解析接口（只读，不写库，所以不套 withUndo）
// POST /api/voice  body { text, today? } → { ops: VoiceOp[], ai: "DeepSeek" }
//   ops 里的 del 已在服务端匹配到现有日程 id；add 由前端逐条 POST /api/events（带 X-Undo-Group）。
// 没配 AI key → 503；模型输出不合法 → 502。

function shNow(): string {
  // 容器时区未必是东八区，跟页面一样按 Asia/Shanghai 取当前 HH:MM
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date());
}

function toLite(r: Row) {
  return {
    id: Number(r.id),
    date: (r.date as string) ?? "",
    start: (r.start as string) ?? "",
    end: (r.end as string) ?? "",
    title: (r.title as string) ?? "",
    weekly: !!r.weekly,
  };
}

export async function POST(req: NextRequest) {
  const body = await safeJson(req);
  if (!body) return jsonErr("请求体不是合法 JSON");

  const text = strField(body.text, 500).trim();
  if (!text) return jsonErr("先说点什么吧");

  const todayRaw = strField(body.today, 10);
  const today = isDateStr(todayRaw) ? todayRaw : todayYmd();

  const rt = aiRuntime();
  if (!rt) return jsonErr("未配置 AI key，语音解析暂时不可用", 503);

  const { data, error } = await aiJson<unknown>(
    voiceSystemPrompt(today, weekdayCn(today), shNow()),
    text,
    [],
    { maxTokens: 900, timeoutMs: 45_000 },
  );
  if (!data) return jsonErr(error ?? "解析失败", 502);

  let ops: VoiceOp[] = normalizeVoiceOps(data, today);

  if (ops.some((o) => o.action === "del")) {
    const dates = ops.map((o) => o.date).filter(isDateStr);
    const min = dates.length ? dates.reduce((a, b) => (a < b ? a : b)) : today;
    const max = dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : today;
    try {
      const rows = await dbAll<Row>(
        "SELECT * FROM events WHERE weekly = 1 OR (date >= ? AND date <= ?)",
        addDays(min, -7),
        addDays(max, 7),
      );
      const events = rows.map((r) => {
        const e = toLite(r);
        return { ...e, kind: "life" as const, note: "", until: "" };
      });
      ops = matchDelEvents(ops, events);
    } catch {
      // 查库失败就让 del 停在「没匹配」状态，前端照样能预览/执行 add
    }
  }

  return NextResponse.json({ ops, ai: rt.label });
}
