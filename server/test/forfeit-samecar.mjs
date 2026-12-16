import assert from "node:assert";
import { RaceSim } from "../core/sim.js";
import { getRandomPartLivery, CAR_LIVERIES } from "../../src/car/render.js";
import { AI_CONFIGS } from "../../src/game/carConfigs.js";

console.log("======================================================");
console.log("测试 1: 同款车涂装颜色必须跟随品牌色（不随机换色）");
console.log("======================================================");

{
  // 模拟同一款车 4 辆车
  for (const cfg of AI_CONFIGS) {
    const base = CAR_LIVERIES[cfg.livery];
    assert.ok(base, `${cfg.id} 缺少品牌涂装 ${cfg.livery}`);
    assert.strictEqual(base.color, cfg.color, `${cfg.id} 品牌涂装主色必须与 carConfigs.color 一致`);
    const liveries = [0, 1, 2, 3].map(i => getRandomPartLivery(i, null, `seed-${i}`, cfg.livery));
    for (const l of liveries) {
      assert.strictEqual(l.color, cfg.color, `${cfg.id} 同款车颜色必须保持品牌色`);
      assert.deepStrictEqual(l.grad, base.grad, `${cfg.id} 车身渐变必须保持品牌涂装`);
      assert.strictEqual(l.wing, base.wing, `${cfg.id} 尾翼颜色必须保持品牌涂装`);
    }
    console.log(`${cfg.team} 品牌色 ${cfg.color} ✓`);
  }
  const a = getRandomPartLivery(0, null, "seed-a", "ferrari");
  const b = getRandomPartLivery(1, null, "seed-b", "ferrari");
  assert.notStrictEqual(a.num, b.num, "同款车仅通过车号区分");
  console.log("✓ 同款车品牌色一致性校验通过！");
}

console.log("\n======================================================");
console.log("测试 2: 多人房间比赛中认输判定与结算排名沉底");
console.log("======================================================");

{
  const room = {
    id: "multi-room",
    trackId: "dragstrip",
    laps: 1,
    fillAI: false,
    maxPlayers: 2,
    sameCar: true,
  };
  const humans = [
    { sid: "human-1", nickname: "PlayerA", carId: "ferrari-sf24" },
    { sid: "human-2", nickname: "PlayerB", carId: "ferrari-sf24" },
  ];
  const sim = new RaceSim(room, humans);

  // 开赛
  sim.race.state = "racing";
  sim.race.raceStart = performance.now();

  // 比赛中途：PlayerA 主动认输退出
  sim.forfeitPlayer("human-1");

  // PlayerB 正常跑完上报完赛
  sim.reportFinish("human-2", {
    totalMs: 65000,
    bestLapMs: 65000,
    laps: 1,
  });

  // 执行一次 tick 触发终局检查
  sim.tick(0.033, performance.now());

  // 验证：比赛已提前正常结束，不需要等待 150 秒超时！
  assert.strictEqual(sim.ended, true, "PlayerA 认输且 PlayerB 完赛后，比赛必须立即正常结束！");

  const results = sim.results();
  console.log("比赛结果排名:");
  for (const r of results) {
    console.log(`  P${r.rank}: ${r.nickname} (forfeited=${r.forfeited}, finished=${r.finished}, total=${(r.totalMs/1000).toFixed(1)}s)`);
  }

  // 验证：PlayerB 获得 P1，PlayerA 认输获得 P2 且沉底
  assert.strictEqual(results[0].sessionId, "human-2", "正常完赛的 PlayerB 必须排名第一");
  assert.strictEqual(results[1].sessionId, "human-1", "认输的 PlayerA 必须排名垫底");
  assert.strictEqual(results[1].forfeited, true, "PlayerA 必须带 forfeited 标记");
  console.log("✓ 多人对战认输提前终局与排名沉底测试通过！");
}

console.log("\n======================================================");
console.log("所有新增功能专项测试全绿通过 ✅");
console.log("======================================================");
