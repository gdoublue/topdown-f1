import assert from "node:assert/strict";
import { RaceSim } from "../core/sim.js";
import { conn } from "../../src/net/connection.js";
import { startNetRace, stopNetRace, updateNetRace, bindNetRaceHandlers, netrace } from "../../src/net/netrace.js";
import { predictContact } from "../../src/net/remoteSync.js";

// 驱动真实消息处理、插值和本地碰撞。只替换消息入口及单调时钟，运行时不需要服务器。
let now = 1000;
Object.defineProperty(performance, "now", { value: () => now });
const receive = {};
conn.on = (type, fn) => { receive[type] = fn; };
bindNetRaceHandlers();
const roster = { raceId: "test", trackId: "dragstrip", laps: 3, cars: [{ id: "a" }, { id: "b" }] };
const row = (i, st) => ({ i, st, x: st * 0.06, y: 80, a: 0, v: 60, lap: 1, rd: st * 0.06, b: 0 });
function snapshot(tick, cars, raceId = "test") {
  receive.snapshot({ raceId, tick, ts: now, state: "racing", cars });
}
function bundle(rows, raceId = "test") {
  receive.peers_bundle({ raceId, c: rows.map(r => [r.i, r.st, r.x, r.y, r.a, r.v]) });
}

{
  const sim = new RaceSim({ ...roster, maxPlayers: 2, fillAI: false }, [
    { sid: "a", nickname: "A", carId: "apex-hunter" },
  ]);
  const g = sim.ghosts.get("a");
  const { x, y } = g.car;
  const state = { raceId: sim.raceId, st: 1034, x: x + 2, y, speed: 60, b: 2 };
  assert.equal(sim.snapshot().raceId, sim.raceId);
  assert.equal(sim.setPlayerState("a", state, now), true);
  for (const old of [{ st: 1017 }, { st: 1034 }, { st: 0 }, { st: 1100, raceId: "other" }]) {
    assert.equal(sim.setPlayerState("a", { ...state, ...old, x, b: 0 }, now + 20), false);
  }
  assert.deepEqual([g.st, g.car.x, g.car.inBrake, g.lastAt], [1034, x + 2, 2, now]);
  sim.reportFinish("a", { raceId: sim.raceId, totalMs: 90000, bestLapMs: 90000, laps: 1 });
  sim.setPlayerState("a", { ...state, st: 1067 }, now + 33);
  assert.equal(g.car.finished, true);
  assert.equal(g.car.total, 90000);
}

{
  const [a] = startNetRace(roster, "observer");
  snapshot(100, [{ ...row("a", 1500), lap: 2, b: 2, rd: 500 }]);
  snapshot(99, [row("a", 1467)]);
  snapshot(101, [row("a", 1600)], "other");
  assert.deepEqual([a.lap, a.inBrake, a.raceDist], [2, 2, 500]);
  receive.race_end({ raceId: "other", results: [] });
  assert.equal(netrace.results, null);
  receive.race_end({ raceId: "test", results: [{ sessionId: "a", finished: true, laps: 3 }] });
  snapshot(102, [row("a", 1650)]);
  assert.equal(a.finished, true);
  stopNetRace();

  // 新局的 tick 和发送方时钟可以从更小的值开始。
  const [next] = startNetRace({ ...roster, raceId: "next" }, "observer");
  snapshot(0, [row("a", 50)], "next");
  snapshot(103, [row("a", 1800)]);
  assert.equal(next.raceDist, 3);
  stopNetRace();
}

// 216 km/h，60Hz 合包、30Hz 快照。第 4 秒起有车断流，服务端仍会重复转发旧位置。
function replay(hz, frozen, senderHz = 60, cutLink = false) {
  const [a, b] = startNetRace(roster, "observer");
  let peakDelay = 0, previousX = 0, lagAt10;
  for (let k = 0; k <= 20 * hz; k++) {
    const t = k * 1000 / hz;
    now = 1000 + t;
    const st = 1000 + Math.floor(k * senderHz / hz) * 1000 / senderHz;
    const paused = t >= 4000 && t < 4600;
    const last = 5000 - 1000 / senderHz;
    const rows = [row("a", paused && frozen === 2 ? last : st), row("b", paused && frozen ? last : st)];
    if (!cutLink || !paused) {
      bundle(rows);
      if (k % (hz / 30) === 0) snapshot(k, rows);
    }
    if (k === hz * 3) {
      bundle([row("a", st - 500)]);
      bundle([row("a", st + 2000)], "old");
    }
    updateNetRace(1 / hz, {}, now, null);
    const stats = netrace.stats;
    if (t > 3500) peakDelay = Math.max(peakDelay, stats.delayMs);
    if (t === 10000) lagAt10 = Math.round(now - a.x / 0.06);
    if (t > 2000 && frozen < 2) {
      assert.ok(a.x > previousX && a.x - previousX < 1.2 * 60 / hz, "正常车发生跳变");
      assert.equal(stats.cars[0].extrap, 0);
    }
    if (cutLink) assert.ok(a.x >= previousX, "整条链路中断时播放时钟倒退");
    previousX = a.x;
  }
  const stats = netrace.stats;
  assert.equal(stats.appliedMs, 50);
  assert.ok(stats.cars[1].extra <= 5 && Math.abs(a.x - b.x) < 0.1);
  if (frozen === 2) assert.ok(peakDelay > 80);
  else assert.ok(peakDelay <= 66);
  console.log({ hz, senderHz, frozen, cutLink, peakDelay, lagAt10 });
  stopNetRace();
  return lagAt10;
}
assert.equal(replay(60, 0), replay(60, 1));
replay(60, 2);
replay(60, 2, 60, true);
replay(30, 1, 30);
replay(120, 1, 60);

// 客户端交替遇到长短帧时，匀速直行的对手不能跟着忽快忽慢。
{
  const [a] = startNetRace(roster, "observer");
  const speeds = [];
  now = 1000;
  for (let i = 0; i < 300; i++) {
    const ms = [8, 16, 30, 12][i % 4];
    now += ms;
    const st = 1000 + Math.floor((now - 1000) / 16) * 16;
    const r = row("a", st);
    bundle([r]);
    if (i % 2 === 0) snapshot(i, [r]);
    const x = a.x;
    updateNetRace(ms / 1000, {}, now, null);
    if (i > 200) speeds.push((a.x - x) * 1000 / ms);
  }
  const variation = (Math.max(...speeds) - Math.min(...speeds)) / 60;
  assert.ok(variation < 0.15, "变帧率速度波动 " + variation);
  stopNetRace();
}

// 旋转跨过 ±π 时保持小角度，断层和陈旧样本不参与碰撞。
const poses = [{ t: 0, x: 1, y: 0, a: Math.PI - 0.01, v: 50 },
  { t: 20, x: 0, y: 0, a: -Math.PI + 0.01, v: 50 }];
const arc = predictContact(poses, 70);
assert.ok(Math.abs(arc.angle + Math.PI - 0.06) < 0.001 && arc.y < 0);
assert.ok(Math.abs(arc.yawRate - 1) < 0.001 && Math.abs(arc.slipAngle) < 0.001);
// 车头正向右偏，质心仍在直行。预测若直接跟车头走会凭空产生侧撞速度。
const drift = predictContact([{ t: 0, x: 0, y: 0, a: 0.12, v: 60 },
  { t: 20, x: 1.2, y: 0, a: 0.12, v: 60 }], 50);
assert.ok(Math.abs(drift.slipAngle - 0.12) < 1e-6 && Math.abs(drift.y) < 1e-6);
assert.equal(predictContact(poses, 150), null);
assert.equal(predictContact([poses[0], { ...poses[1], x: 25 }], 30), null);

// 在真实物理更新中检查：车影已重叠，但前车实际已离开时不罚速，不推车。
function contact(gap, stale = false, lateral = 0) {
  const [me] = startNetRace(roster, "a");
  now = 2000;
  const r = { ...row("b", now), x: me.x + gap - 2, y: me.y + lateral, v: 20 };
  snapshot(1, [r]);
  now += 100;
  snapshot(2, [{ ...r, st: now, x: r.x + 2 }]);
  if (stale) now += 150;
  me.speed = 40;
  updateNetRace(0.001, {}, now, {});
  stopNetRace();
  return [me.x, me.speed, me.y];
}
const free = contact(15);
assert.deepEqual(contact(6.5), free);
assert.deepEqual(contact(4.5, true), free);
const hit = contact(4.5);
assert.ok(hit[0] < free[0] && hit[1] < free[1]);
const side = contact(1, false, 1.8);
assert.equal(side[0], free[0]);
assert.ok(side[2] < free[2]);
assert.equal(contact(-3)[1], free[1], "被追尾的前车不应扣速");

// 同样的远端车，跟在正后方比相邻车道加速快。重复旧时间戳不能延续尾流。
function follow(lateral) {
  const [me, lead] = startNetRace(roster, "a");
  now = 3000;
  me.speed = 70;
  const input = { up: true, brake: 0, steer: 0 };
  const fx = { addSkid() {}, addDust() {} };
  let front;
  for (let k = 1; k <= 30; k++) {
    now += 1000 / 60;
    front = { ...row("b", now), x: me.x + 24, y: me.y + lateral, v: 70, rd: me.trackS + 24 };
    snapshot(k, [front]);
    updateNetRace(1 / 60, input, now, fx);
  }
  assert.equal(me.slipstream > 0, lateral === 0);
  assert.equal(lead.speed, 70);
  const speed = me.speed;
  now += 150;
  snapshot(31, [front]);
  updateNetRace(1 / 60, input, now, fx);
  assert.equal(me.slipstream, 0);
  stopNetRace();
  return speed;
}
assert.ok(follow(0) > follow(3));

// 服务端补位车使用真人上报的位置，掉线后即使最后一帧的速度很高也不再减阻。
{
  const sim = new RaceSim({ ...roster, maxPlayers: 2, fillAI: true }, [
    { sid: "a", nickname: "A", carId: "apex-hunter" },
  ]);
  sim.race.state = "racing";
  const ai = sim.aiEntries[0].car;
  ai.speed = 70;
  sim.setPlayerState("a", { st: now, x: ai.x + 20, y: ai.y, speed: 70 }, now);
  sim.tick(1 / 30, now + 33);
  assert.ok(ai.slipstream > 0);
  assert.equal(sim.ghosts.get("a").car.speed, 70);
  sim.tick(1 / 30, now + 150);
  assert.equal(ai.slipstream, 0);
}
// 玩家从内侧蹭到 AI 后轴，服务端只解算 AI 的失稳，过期车影不能再撞车。
for (const stale of [false, true]) {
  const sim = new RaceSim({ ...roster, maxPlayers: 2, fillAI: true }, [
    { sid: "a", nickname: "A", carId: "ferrari-sf24" },
  ]);
  sim.race.state = "racing";
  const ai = sim.aiEntries[0].car;
  ai.speed = 70;
  const state = { st: now, x: ai.x + 70 / 30 - 3.5, y: ai.y + 1.99, angle: -0.05, speed: 70 };
  sim.setPlayerState("a", state, now);
  sim.tick(1 / 30, now + (stale ? 150 : 33));
  assert.equal(ai.axleSlipRef != null, !stale);
  if (!stale) {
    assert.ok(ai.contactYaw > 0.1);
    sim.tick(1 / 30, now + 67);
    assert.ok(ai.slipAngle > 0.01);
  }
  const human = sim.ghosts.get("a").car;
  assert.equal(human.x, state.x);
  assert.equal(human.y, state.y);
  assert.equal(human.speed, state.speed);
  assert.equal(human.axleSlipRef, null);
}
console.log("net race sync OK");
