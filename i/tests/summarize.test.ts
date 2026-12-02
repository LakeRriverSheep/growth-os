// 「AI 总结」本地降级单元测试
// 运行：node --experimental-strip-types --test tests/summarize.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { localSummarize, cleanSummary } from "../src/lib/summarize.ts";

test("空内容：给出「内容太少」提示", () => {
  assert.equal(localSummarize(""), "- 内容太少，暂无要点");
  assert.equal(localSummarize("   \n\n  "), "- 内容太少，暂无要点");
});

test("已有无序列表：直接提炼列表项（去掉 Markdown 符号）", () => {
  const text = "- 上午练胸\n- 下午背单词\n- 晚上写代码";
  const out = localSummarize(text);
  assert.ok(out.includes("上午练胸"));
  assert.ok(out.includes("下午背单词"));
  assert.ok(out.includes("晚上写代码"));
  assert.ok(!out.includes("**"));
});

test("标题当要点：提取标题行", () => {
  const text = "## 今天完成了\n# 健身\n### 饮食控制";
  const out = localSummarize(text);
  assert.ok(out.includes("今天完成了"));
  assert.ok(out.includes("健身"));
  assert.ok(out.includes("饮食控制"));
});

test("无列表无标题：用每段首句补足", () => {
  const text = "今天整体状态不错，训练到位。\n\n下午学了两小时英语，效率还行。\n\n晚上早点睡。";
  const out = localSummarize(text);
  assert.ok(out.includes("今天整体状态不错"));
  assert.ok(out.includes("下午学了两小时英语"));
  assert.ok(out.includes("晚上早点睡"));
});

test("一段多句只取第一句，不会把整段塞进一条", () => {
  const out = localSummarize("今天状态不错。下午学了英语。晚上早睡。");
  assert.ok(out.includes("今天状态不错。"));
  assert.ok(!out.includes("下午学了英语"));
});

test("超长无标点：在边界截断并补省略号，不硬切到词中间", () => {
  const long = "我想成为高能力高认知高精力的人 ".repeat(10).trim();
  const out = localSummarize(long);
  assert.ok(out.includes("…"), "超长内容应有省略号");
  // 每条不超过 65 字（60 + 省略号 + 容差）
  for (const line of out.split("\n")) {
    assert.ok(line.length <= 65, `单条过长：${line}`);
  }
});

test("cleanSummary 剥掉 markdown 代码块包裹", () => {
  assert.equal(cleanSummary("```markdown\n- a\n- b\n```"), "- a\n- b");
  assert.equal(cleanSummary("```\n- a\n```"), "- a");
  assert.equal(cleanSummary("- a"), "- a");
});
