// 「AI 总结」：把规划/反思/想法里一段自由写的内容，浓缩成一眼能看完的要点列表。
// 纯文本任务，DeepSeek 即可；没配 key 时走本地降级（提取列表项/标题/每段首句）。
// 输出约定为 Markdown 无序列表，前端直接用 <Markdown> 渲染。

export const SUMMARIZE_SYSTEM = `你是高效的个人助理，擅长把一段文字浓缩成一眼能看完的要点。

任务：阅读用户给出的内容，输出一份「简洁、高效、一眼看到要点」的总结。

要求：
1. 用 Markdown 无序列表输出（每行一条「- 」开头），共 3-6 条，每条尽量不超过 20 字。
2. 只提炼关键信息：结论、待办、问题、状态、感受；不啰嗦、不评价、不客套。
3. 内容偏「计划」就突出要做什么；偏「反思/想法」就突出结论与感受。
4. 不编造原文没有的内容；原文太短或没有实质内容时，只输出一行：- 内容太少，暂无要点。
5. 只输出列表本身，不要标题、开场白、结尾或任何解释。`;

export function summarizeUserPrompt(text: string, kind: string): string {
  const label =
    kind === "plan" ? "计划" : kind === "reflect" ? "反思" : kind === "idea" ? "想法" : "内容";
  return `以下是用户写的「${label}」原文：\n\n${text}`;
}

/** 在句子/分句/空格边界处截断，避免切在词中间；超长时补「…」 */
function clip(s: string, max = 60): string {
  const text = s.replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  let cut = -1;
  for (const ch of ["。", "！", "？", "；", "，", "、", " ", "|"]) {
    const i = text.lastIndexOf(ch, max);
    if (i > cut) cut = i;
  }
  // 截点太靠前就不用（否则半句话只剩几个字）
  const end = cut > max * 0.4 ? cut + 1 : max;
  return text.slice(0, end).trim() + "…";
}

/** 取第一句（到 。！？； 为止）；没有句末标点就整段交给 clip 处理 */
function firstSentence(p: string): string {
  const line = p.split(/\n/)[0];
  const m = /^(.+?[。！？；])/.exec(line);
  return m ? m[1] : line;
}

/** 本地降级（无 AI 时）：优先收集已有的列表项/标题，不够就用每段首句补足 */
export function localSummarize(text: string): string {
  const normalized = text.replace(/\r\n/g, "\n");
  const lines = normalized
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return "- 内容太少，暂无要点";

  const points: string[] = [];
  const push = (p: string) => {
    const clean = clip(p.replace(/[*_`>#[\]]/g, "").trim(), 60);
    if (clean && !points.includes(clean)) points.push(clean);
  };

  // 已有的列表项 / 标题本来就是在写“要点”
  for (const l of lines) {
    const m = /^(?:[-*+]\s+|\d+[.、）)]\s*|#{1,6}\s+)(.*)$/.exec(l);
    if (m && m[1].trim()) push(m[1]);
    if (points.length >= 6) break;
  }

  // 列表项不够 3 条时，用每段首句补足
  if (points.length < 3) {
    const paras = normalized
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);
    for (const p of paras) {
      if (points.length >= 6) break;
      push(firstSentence(p));
    }
  }

  const list = points.slice(0, 6).map((p) => `- ${p}`).join("\n");
  return list || "- 内容太少，暂无要点";
}

/** 清洗模型输出：去掉代码块包裹与首尾空行，确保是可渲染的 Markdown */
export function cleanSummary(raw: string): string {
  return raw
    .replace(/^\uFEFF/, "")
    .replace(/^```(?:markdown|md)?\s*/i, "")
    .replace(/```\s*$/, "")
    .trim();
}
