// 健身引擎单元测试
// 运行：node --experimental-strip-types --test tests/fitness.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  generateFitnessPlan,
  groupSameSets,
  isCardioMove,
  isAssistedMove,
  listAllMoves,
  loadKindOf,
  movesByPart,
  movesByPartEquip,
  rankMovesByFreq,
  setVolume,
  weightFieldLabel,
  weightDisplay,
  PARTS,
  type FitnessInput,
} from "../src/lib/fitness.ts";

// 以江洋真实数据为基准的输入
function baseInput(overrides: Partial<FitnessInput> = {}): FitnessInput {
  return {
    targets: ["增肌"],
    parts: ["胸", "背", "腿"],
    places: ["健身房", "家里"],
    gymPoints: [
      { point: "家", distance: "1-3km" },
      { point: "学校", distance: "很近（1km内）" },
    ],
    weekdays: ["周一", "周三", "周六"],
    daySlots: { 周一: "傍晚", 周三: "傍晚", 周六: "暂定" },
    equipment: ["哑铃", "单双杠", "徒手", "杠铃", "坐姿器械"],
    profile: {
      gender: "男",
      age: "23",
      height: "172",
      weight: "60",
      bodyFat: "19.7",
      goalWeight: "68",
      exp: "新手（<6个月）",
    },
    ...overrides,
  };
}

test("周排期：7 天完整，训练日 = 用户选的天，其余休息", () => {
  const p = generateFitnessPlan(baseInput());
  assert.equal(p.schedule.length, 7);
  const training = p.schedule.filter((d) => d.exercises.length > 0);
  assert.deepEqual(training.map((d) => d.day), ["周一", "周三", "周六"]);
  const rest = p.schedule.filter((d) => d.exercises.length === 0);
  assert.equal(rest.length, 4);
  rest.forEach((d) => assert.equal(d.type, "休息"));
});

test("部位顺序：用户点击顺序 = 每周训练顺序", () => {
  const p = generateFitnessPlan(baseInput());
  assert.equal(p.schedule[0].type, "胸日"); // 周一
  assert.equal(p.schedule[2].type, "背日"); // 周三
  assert.equal(p.schedule[5].type, "腿日"); // 周六
  assert.equal(p.overview.splitName, "自选部位分化");
});

test("混合场地：大肌群日去健身房，小肌群日在家", () => {
  const p = generateFitnessPlan(baseInput());
  assert.equal(p.schedule[0].place, "健身房"); // 胸日 推3 → 健身房
  assert.equal(p.schedule[2].place, "家里"); // 背日 拉3 → 家里
  assert.equal(p.schedule[5].place, "健身房"); // 腿日 蹲2髋2 → 健身房
  assert.equal(p.overview.gymDays, 2);
  assert.equal(p.overview.homeDays, 1);
});

test("只选健身房 → 全部训练日在健身房", () => {
  const p = generateFitnessPlan(baseInput({ places: ["健身房"] }));
  p.schedule
    .filter((d) => d.exercises.length > 0)
    .forEach((d) => assert.equal(d.place, "健身房"));
});

test("时段透传：选了就用，没选/暂定就显示暂定", () => {
  const p = generateFitnessPlan(baseInput());
  assert.equal(p.schedule[0].slot, "傍晚");
  assert.equal(p.schedule[5].slot, "暂定");
  const noSlots = generateFitnessPlan(baseInput({ daySlots: {} }));
  assert.equal(noSlots.schedule[0].slot, "暂定");
});

test("每个动作五要素齐全：起始重量 / 组次 / 休息 / 要点 / 肌群", () => {
  const p = generateFitnessPlan(baseInput());
  for (const d of p.schedule) {
    for (const e of d.exercises) {
      assert.ok(e.name, "动作名");
      assert.ok(e.startWeight && e.startWeight !== "NaNkg", `起始重量: ${e.name}`);
      assert.match(e.setsReps, /\d+\s*[×x]/, `组次: ${e.name}`);
      assert.ok(e.rest.includes("秒"), `休息: ${e.name}`);
      assert.ok(e.cue.length >= 6, `动作要点: ${e.name}`);
      assert.ok(e.muscle, `肌群: ${e.name}`);
    }
  }
});

test("每个训练日以核心动作收尾（周一胸日专属模板除外，另行断言）", () => {
  const p = generateFitnessPlan(baseInput());
  const mondaySpecial = (d: { day: string; type: string; exercises: { name: string }[] }) =>
    d.day === "周一" && d.type.includes("胸") && d.exercises[0]?.name.includes("上斜固定夹胸器");
  p.schedule
    .filter((d) => d.exercises.length > 0 && !mondaySpecial(d))
    .forEach((d) => {
      const last = d.exercises[d.exercises.length - 1];
      assert.ok(
        /平板|悬垂|卷腹|支撑|挺身/.test(last.name),
        `最后动作应是核心训练：实际 ${last.name}`,
      );
    });
});

test("周一胸日：无自选时启用专属 4 动作模板 + 专属热身", () => {
  const p = generateFitnessPlan(baseInput());
  const mon = p.schedule[0];
  assert.equal(mon.day, "周一");
  assert.equal(mon.type, "胸日");
  assert.equal(mon.exercises.length, 4);
  assert.ok(mon.exercises[0].name.includes("上斜固定夹胸器"), mon.exercises[0].name);
  assert.ok(mon.exercises[mon.exercises.length - 1].name.includes("平夹"));
  assert.match(mon.exercises[0].setsReps, /力竭激活/);
  assert.equal(mon.warmup.length, 3);
  assert.ok(mon.warmup[0].includes("泡沫轴"), "周一胸日热身应为泡沫轴专属版");
  // 非周一胸日（周三背日）热身用通用版
  const wed = p.schedule[2];
  assert.ok(wed.warmup[0].includes("提升心率"), "其他训练日热身应为通用版");
});

test("起始重量合理：60kg 新手男的哑铃平板卧推在 5-12.5kg/只 区间", () => {
  // 让胸日落在周三（避开周一胸日专属模板，验证通用引擎）
  const p = generateFitnessPlan(baseInput({ parts: ["背", "胸", "腿"] }));
  const chest = p.schedule.find((d) => d.type === "胸日");
  assert.ok(chest, "应存在胸日");
  const bench = chest!.exercises.find((e) => e.name === "哑铃平板卧推");
  assert.ok(bench, "胸日应含哑铃平板卧推");
  const kg = parseFloat(bench!.startWeight);
  assert.ok(kg >= 5 && kg <= 12.5, `实际 ${bench!.startWeight}`);
  assert.ok(bench!.startWeight.includes("/ 只"), "哑铃标注每只重量");
});

test("营养：有体脂率走 Katch-McArdle，增肌 +250", () => {
  const p = generateFitnessPlan(baseInput());
  // BMR = 370 + 21.6 × 60 × (1 - 0.197) ≈ 1411
  assert.ok(Math.abs(p.macros.bmr - 1411) <= 2, `BMR ${p.macros.bmr}`);
  // 3 天/周 → 活动系数 1.375
  assert.equal(p.macros.tdee, Math.round(p.macros.bmr * 1.375));
  assert.equal(p.macros.targetKcal, p.macros.tdee + 250);
  assert.equal(p.macros.protein, 120); // 60 × 2.0
});

test("营养：碳水按体重封顶 4g/kg（不让余量把赤字吃光），脂肪 ≥45g", () => {
  const p = generateFitnessPlan(baseInput());
  assert.equal(p.macros.carb, 240); // min(余量 320, 60×4)
  assert.equal(p.macros.carbRest, 180); // 60×3
  assert.ok(p.macros.fat >= 45 && p.macros.fat === 48); // 60×0.8

  // 55kg 本人数据：蛋白 110 / 碳水 220 / 脂肪 45（对齐已定方案）
  const me = generateFitnessPlan(
    baseInput({
      targets: ["增肌", "减脂"],
      weekdays: ["周一", "周二", "周四", "周六"],
      profile: { ...baseInput().profile, weight: "55", height: "175", bodyFat: "18.3" },
    }),
  );
  assert.equal(me.macros.protein, 110);
  assert.equal(me.macros.carb, 220);
  assert.equal(me.macros.fat, 45);
  assert.equal(me.macros.carbRest, 165);
});

test("营养：减脂 -350，无体脂率回退 Mifflin-St Jeor", () => {
  const p = generateFitnessPlan(
    baseInput({ targets: ["减脂"], profile: { ...baseInput().profile, bodyFat: "" } }),
  );
  // Mifflin: 10×60 + 6.25×172 - 5×23 + 5 = 1565
  assert.equal(p.macros.bmr, 1565);
  assert.equal(p.macros.targetKcal, p.macros.tdee - 350);
});

test("健身餐：练前/练后/四餐/采购/渠道/厨具全齐", () => {
  const p = generateFitnessPlan(baseInput());
  assert.ok(p.meals.preWorkout.items.length >= 3);
  assert.ok(p.meals.postWorkout.when.includes("30 分钟"));
  assert.equal(p.meals.meals.length, 4);
  assert.ok(p.meals.shopping.length >= 12);
  assert.equal(p.meals.channels.length, 4);
  assert.equal(p.meals.gear.length, 6);
  // 鸡胸周量与蛋白目标挂钩（120g 蛋白 → 约 1.6kg/周）
  assert.match(p.meals.shopping[0].amount, /1\.\d+kg/);
});

test("目标体重周期：60→68kg 增肌约 32 周", () => {
  const p = generateFitnessPlan(baseInput());
  assert.match(p.overview.timeline, /60kg → 68kg/);
  assert.match(p.overview.timeline, /3[0-9] 周/);
});

test("notes 情境触发：学校出发点 + 体脂率建议", () => {
  const p = generateFitnessPlan(baseInput());
  assert.ok(p.notes.some((n) => n.includes("学校")));
  assert.ok(p.notes.some((n) => n.includes("19.7%")));
});

test("不选部位 → 自动分化（3 天 = 全身 A/B/C）", () => {
  const p = generateFitnessPlan(baseInput({ parts: [] }));
  assert.equal(p.overview.splitName, "全身三分化（A/B/C）");
  const types = p.schedule.filter((d) => d.exercises.length > 0).map((d) => d.type);
  assert.ok(types[0].includes("全身"));
});

test("预估时长合理：训练日 40-90 分钟", () => {
  const p = generateFitnessPlan(baseInput());
  p.schedule
    .filter((d) => d.exercises.length > 0)
    .forEach((d) => {
      assert.ok(d.minutes >= 40 && d.minutes <= 90, `${d.day} ${d.minutes}min`);
    });
});

test("v4 动作库：总数 ≥80，按热度排序", () => {
  const all = listAllMoves();
  assert.ok(all.length >= 80, `实际 ${all.length} 个动作`);
  // 验证 popularity 字段都存在且按热度降序返回
  for (let i = 1; i < all.length; i++) {
    assert.ok(
      all[i - 1].popularity >= all[i].popularity,
      `${all[i - 1].name}(${all[i - 1].popularity}) 应在前 ${all[i].name}(${all[i].popularity})`,
    );
  }
});

test("v4 动作库：每个核心肌群覆盖 ≥10 个动作", () => {
  const groups: Record<string, RegExp[]> = {
    胸: [/胸/, /前锯/],
    背: [/背/, /斜方/, /竖脊/, /后束/],
    腿: [/股四头/, /腘绳/, /臀/],
    肩: [/束/, /肩/, /斜方/],
    手臂: [/二头/, /三头/, /前臂/],
    核心: [/核心/, /腹直肌/, /下腹/],
  };
  const all = listAllMoves();
  for (const [name, pats] of Object.entries(groups)) {
    const count = all.filter((m) => pats.some((p) => p.test(m.muscle))).length;
    assert.ok(count >= 10, `${name} 只有 ${count} 个动作`);
  }
});

test("v4 动作库：所有复合动作起始重量含 kg 或自重标识", () => {
  const p = generateFitnessPlan(
    baseInput({
      userPicks: {
        胸: ["杠铃平板卧推", "哑铃平板卧推", "坐姿推胸", "双杠臂屈伸（胸）"],
      },
    }),
  );
  const mon = p.schedule[0];
  for (const e of mon.exercises) {
    const hasKg = e.startWeight.includes("kg");
    const isSelf =
      e.startWeight === "自重" ||
      e.startWeight === "弹力带辅助起步" ||
      e.startWeight.startsWith("自重") ||
      e.startWeight.includes("弹力带");
    assert.ok(hasKg || isSelf, `${e.name} 起始重量异常: ${e.startWeight}`);
  }
});

test("userPicks 优先：用户勾选的动作按勾选顺序排入当日", () => {
  const p = generateFitnessPlan(
    baseInput({
      userPicks: {
        胸: ["杠铃平板卧推", "哑铃飞鸟", "双杠臂屈伸（胸）"],
        背: ["杠铃划船", "高位下拉"],
        腿: ["杠铃深蹲", "保加利亚分腿蹲", "哑铃直腿硬拉"],
      },
    }),
  );
  // 周一=胸日，3 个自选动作 + 核心收尾
  const mon = p.schedule[0];
  assert.equal(mon.type, "胸日");
  assert.equal(mon.exercises[0].name, "杠铃平板卧推");
  assert.equal(mon.exercises[1].name, "哑铃飞鸟");
  assert.equal(mon.exercises[2].name, "双杠臂屈伸（胸）");
  // 顶部变 "用户自定义"
  assert.equal(p.overview.splitName, "用户自定义");
  assert.equal(p.overview.customPicks, true);
  // 周三=背日
  const wed = p.schedule[2];
  assert.equal(wed.exercises[0].name, "杠铃划船");
  assert.equal(wed.exercises[1].name, "高位下拉");
});

test("userPicks 部分部位有自选 → 该部位用自选，其他部位用引擎兜底", () => {
  const p = generateFitnessPlan(
    baseInput({
      userPicks: {
        胸: ["杠铃平板卧推", "哑铃飞鸟"],
      },
    }),
  );
  // 周一胸日用自选
  assert.equal(p.schedule[0].exercises[0].name, "杠铃平板卧推");
  // 周三背日走兜底（不是自选）
  assert.equal(p.schedule[2].type, "背日");
  // 兜底也包含起始重量/组次/休息/要点
  for (const e of p.schedule[2].exercises) {
    assert.ok(e.startWeight && e.startWeight !== "NaNkg");
  }
});

test("周二背日：无自选时启用专属 5 动作模板 + 专属热身（健身房）", () => {
  const p = generateFitnessPlan(
    baseInput({ weekdays: ["周一", "周二", "周三"], parts: ["胸", "背", "肩"], daySlots: { 周一: "清晨", 周二: "清晨", 周三: "清晨" } }),
  );
  const tue = p.schedule[1];
  assert.equal(tue.day, "周二");
  assert.equal(tue.type, "背日");
  assert.equal(tue.place, "健身房");
  assert.equal(tue.exercises.length, 5);
  assert.equal(tue.exercises[0].name, "反手高位下拉");
  assert.ok(tue.exercises[0].setsReps.includes("5-6"));
  assert.equal(tue.exercises[4].name, "直臂下压");
  assert.ok(tue.warmup[0].includes("跪姿"), "周二热身应为肩胛激活专属版");
});

test("userPicks 为空/完全没传 → 走引擎兜底（与 v3 行为兼容）", () => {
  const a = generateFitnessPlan(baseInput());
  const b = generateFitnessPlan(baseInput({ userPicks: undefined }));
  assert.equal(a.overview.splitName, b.overview.splitName);
  assert.equal(a.schedule[0].exercises.length, b.schedule[0].exercises.length);
});

test("动作库补齐坐姿推肩：哑铃 / 器械 / 史密斯三个版本都在肩部位", () => {
  const all = listAllMoves();
  const names = all.map((m) => m.name);
  for (const n of ["哑铃坐姿推肩", "器械坐姿推肩", "史密斯坐姿推肩"]) {
    assert.ok(names.includes(n), `动作库缺少 ${n}`);
  }
  const shoulder = movesByPart()["肩"].map((m) => m.name);
  for (const n of ["哑铃坐姿推肩", "器械坐姿推肩", "史密斯坐姿推肩"]) {
    assert.ok(shoulder.includes(n), `肩部位缺少 ${n}`);
  }
  // 器械筛选「哑铃」时能直接看到坐姿推肩
  const dumbbellSeated = all.find((m) => m.name === "哑铃坐姿推肩")!;
  assert.equal(dumbbellSeated.equipment, "哑铃");
  const shoulderDumbbell = movesByPartEquip("肩", "哑铃");
  assert.ok(shoulderDumbbell.some((m) => m.name === "哑铃坐姿推肩"));
  assert.ok(shoulderDumbbell.every((m) => m.equipment === "哑铃"));
});

test("常用动作排序：练得多的在前，其次按热度；无统计时保持热度序", () => {
  const all = listAllMoves();
  const ranked = rankMovesByFreq(all, { 器械坐姿推肩: 30, 哑铃侧平举: 20 });
  assert.equal(ranked[0].name, "器械坐姿推肩");
  assert.equal(ranked[1].name, "哑铃侧平举");

  // 没有统计 → 和 listAllMoves 的热度顺序一致
  const plain = rankMovesByFreq(all, {});
  assert.deepEqual(
    plain.slice(0, 5).map((m) => m.name),
    all.slice(0, 5).map((m) => m.name),
  );
});

test("组折叠：相同重量次数合成一组（不相邻也合并），indices 保留真实下标", () => {
  const rows = [
    { weight: "10", reps: "10" },
    { weight: "10", reps: "10" },
    { weight: "10", reps: "10" },
    { weight: "5", reps: "10" },
    { weight: "5", reps: "10" },
    { weight: "10", reps: "10" }, // 和前面 10kg 不相邻，仍归到同一组
  ];
  const groups = groupSameSets(rows);
  assert.deepEqual(
    groups.map((g) => ({
      weight: g.weight,
      reps: g.reps,
      count: g.rows.length,
      start: g.start,
      indices: g.indices,
    })),
    [
      { weight: "10", reps: "10", count: 4, start: 0, indices: [0, 1, 2, 5] },
      { weight: "5", reps: "10", count: 2, start: 3, indices: [3, 4] },
    ],
  );
});

test("组折叠：重量或次数不同不合并，空组也不粘在一起", () => {
  const rows = [
    { weight: "10", reps: "10" },
    { weight: "10", reps: "12" },
    { weight: "10", reps: "12" },
    { weight: "", reps: "" },
    { weight: "", reps: "" },
  ];
  const groups = groupSameSets(rows);
  assert.deepEqual(
    groups.map((g) => [g.weight, g.reps, g.rows.length]),
    [
      ["10", "10", 1],
      ["10", "12", 2],
      ["", "", 1],
      ["", "", 1],
    ],
  );
});

test("有氧：独立部位、按器械筛选，且有氧动作能被识别", () => {
  assert.ok(PARTS.includes("有氧"));
  const cardio = movesByPart()["有氧"];
  assert.ok(cardio.length >= 10, `有氧动作只有 ${cardio.length} 个`);
  assert.ok(cardio.every((m) => m.part === "有氧"));
  assert.ok(isCardioMove("跑步机（爬坡快走）"));
  assert.ok(isCardioMove("跳绳"));
  assert.equal(isCardioMove("高位下拉"), false);

  const machines = movesByPartEquip("有氧", "有氧");
  assert.ok(machines.some((m) => m.name.includes("跑步机")));
  assert.ok(machines.every((m) => m.equipment === "有氧器械"));
});

test("背部动作更细：高位下拉有反手/窄距/对握/单臂等版本", () => {
  const back = movesByPart()["背"].map((m) => m.name);
  for (const name of [
    "高位下拉",
    "反手高位下拉",
    "窄距高位下拉（V 把）",
    "中距离对握高位下拉",
    "单臂高位下拉",
    "潘德利划船",
    "反手坐姿划船",
    "引体向上（窄握）",
  ]) {
    assert.ok(back.includes(name), `背部缺少 ${name}`);
  }
});

// ── 负重语义：普通负重 / 自重 / 辅助 / 有氧 ─────────────────────
test("负重语义：辅助器械的数字是辅助配重，不算负重", () => {
  assert.equal(loadKindOf("辅助引体向上（器械）"), "assisted");
  assert.equal(loadKindOf("辅助双杠臂屈伸（器械）"), "assisted");
  assert.equal(loadKindOf("辅助引体向上"), "assisted"); // 动作库外按关键词兜底
  assert.equal(isAssistedMove("辅助引体向上（器械）"), true);
});

test("负重语义：自重 / 普通负重 / 有氧分别识别", () => {
  assert.equal(loadKindOf("引体向上（宽握）"), "bodyweight");
  assert.equal(loadKindOf("双杠臂屈伸（胸）"), "bodyweight");
  assert.equal(loadKindOf("俯卧撑"), "bodyweight");
  assert.equal(loadKindOf("杠铃平板卧推"), "weight");
  assert.equal(loadKindOf("坐姿划船"), "weight");
  assert.equal(loadKindOf("跑步机（爬坡快走）"), "cardio");
});

test("容量：辅助 40kg × 10 次 = 0；自重只算额外加重", () => {
  assert.equal(setVolume("辅助引体向上（器械）", "40", "10"), 0);
  assert.equal(setVolume("引体向上（宽握）", "", "10"), 0);
  assert.equal(setVolume("引体向上（宽握）", "10", "10"), 100);
  assert.equal(setVolume("杠铃平板卧推", "40", "10"), 400);
  assert.equal(setVolume("跑步机（爬坡快走）", "30", ""), 0);
});

test("表头/显示文案：列头统一「重量kg」，无加号，0 = 自重", () => {
  assert.equal(weightFieldLabel("辅助引体向上（器械）"), "辅助kg");
  assert.equal(weightFieldLabel("引体向上（宽握）"), "重量kg");
  assert.equal(weightFieldLabel("臀桥"), "重量kg");
  assert.equal(weightFieldLabel("杠铃平板卧推"), "重量kg");
  assert.equal(weightFieldLabel("跑步机（爬坡快走）"), "时长min");

  assert.equal(weightDisplay("辅助引体向上（器械）", "40"), "40"); // 标题旁已有「辅助」徽标，重量列只显示数字
  assert.equal(weightDisplay("辅助引体向上（器械）", "0"), "0"); // 辅助不受 0→自重 影响
  assert.equal(weightDisplay("辅助引体向上（器械）", ""), "—");
  assert.equal(weightDisplay("引体向上（宽握）", ""), "自重");
  assert.equal(weightDisplay("引体向上（宽握）", "0"), "自重");
  assert.equal(weightDisplay("引体向上（宽握）", "10"), "10"); // 不再有 +
  assert.equal(weightDisplay("杠铃平板卧推", "40"), "40");
  assert.equal(weightDisplay("杠铃平板卧推", "0"), "自重");
  assert.equal(weightDisplay("杠铃平板卧推", ""), "自重");
});

test("辅助器械动作进对应部位，起始重量提示不说成负重", () => {
  assert.ok(movesByPart()["背"].some((m) => m.name === "辅助引体向上（器械）"));
  assert.ok(movesByPart()["胸"].some((m) => m.name === "辅助双杠臂屈伸（器械）"));
  const p = generateFitnessPlan(
    baseInput({
      userPicks: {
        背: ["辅助引体向上（器械）"],
      },
    }),
  );
  const hits = p.schedule
    .flatMap((d) => d.exercises)
    .filter((e) => e.name === "辅助引体向上（器械）");
  for (const e of hits) {
    assert.ok(e.startWeight.includes("辅助"), `起始重量提示异常: ${e.startWeight}`);
  }
});
