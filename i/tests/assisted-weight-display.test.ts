// 回归：任何动作的重量列都只显示数字/自重/—，绝不再出现「辅助」前缀
// 运行：node --experimental-strip-types --test tests/assisted-weight-display.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { listAllMoves, weightDisplay } from "../src/lib/fitness.ts";

test("所有动作的重量显示都不带「辅助」二字", () => {
  for (const m of listAllMoves()) {
    for (const v of ["40", "0", ""]) {
      const out = weightDisplay(m.name, v);
      assert.ok(!out.includes("辅助"), `${m.name} (${v || "空"}) → ${out}`);
    }
  }
});
