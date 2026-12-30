// 宽距高位下拉：背部「器械」类动作，可作为力量动作记录重量
// 运行：node --experimental-strip-types --test tests/wide-grip-pulldown.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadKindOf, movesByPart, movesByPartEquip } from "../src/lib/fitness.ts";

test("背部动作含宽距高位下拉，归在器械大类下、按负重记录", () => {
  const back = movesByPart()["背"];
  const move = back.find((m) => m.name === "宽距高位下拉");
  assert.ok(move, "背部缺少 宽距高位下拉");
  assert.equal(move.part, "背");
  assert.equal(move.pattern, "拉");
  assert.ok(movesByPartEquip("背", "器械").some((m) => m.name === "宽距高位下拉"));
  assert.ok(!movesByPartEquip("背", "哑铃").some((m) => m.name === "宽距高位下拉"));
  assert.equal(loadKindOf("宽距高位下拉"), "weight");
});
