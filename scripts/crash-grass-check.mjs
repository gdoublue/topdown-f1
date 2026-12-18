// node --test scripts/crash-grass-check.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createCar, stepCar, stepLongitudinal } from "../src/car/physics.js";
import { applyCarContact, carContact } from "../src/car/contact.js";
import { canRollOnWheels, rollPivot } from "../src/car/crash.js";
import { drivenSpeed, showRemoteSpin } from "../src/car/grassTraction.js";
import { applyCarConfig, AI_CONFIGS } from "../src/game/ai.js";
import { switchTrack, pts } from "../src/track/geometry.js";
import { sampleRemote, predictContact } from "../src/net/remoteSync.js";
import * as fx from "../src/game/effects.js";

switchTrack("dragstrip");
const origin = pts[300];
const coast = { up: false, steer: 0, brake: 0, manual: true };
function start(offset, speed = 80, degrees = 0) {
  return Object.assign(createCar(), {
    x: origin.x, y: origin.y + offset, nearIdx: 300, speed, angle: degrees * Math.PI / 180,
  });
}

function launch(c, seconds, throttle, steer = 0, hz = 120) {
  const input = { ...coast, up: throttle > 0, throttle, steer };
  for (let n = 0; n < seconds * hz; n++) stepCar(c, 1 / hz, input, fx);
  return c;
}

test("草地起步轻油门更快，直线全油门时只有驱动轮空转，低速就能刨草", () => {
  fx.clearEffects();
  const car = () => applyCarConfig(start(22, 0), AI_CONFIGS[0]);
  const full = launch(car(), 0.25, 1);
  assert.ok(full.speed < 0.5 && full.wheelSlip.rl > 10);
  assert.equal(full.wheelSlip.fl, 0);
  assert.equal(full.wheelSlip.fr, 0);
  assert.equal(full.wheelSlip.rr, full.wheelSlip.rl);
  assert.equal(fx.ruts.length, 2);
  assert.ok(fx.ruts.every(s => s.b.x < origin.x - 1 && s.a.x < s.b.x));
  launch(full, 2.75, 1);
  assert.equal(full.angle, 0);
  assert.equal(full.slipAngle, 0);
  assert.ok(fx.ruts.some(s => s.heat > 0.9));
  assert.ok(fx.ruts.length < 200 && !fx.skids.length);
  fx.clearEffects();
  const light = launch(car(), 3, 0.2);
  assert.equal(drivenSpeed(light), light.speed);
  assert.ok(drivenSpeed(full) > full.speed * 5);
  assert.ok(full.x > origin.x && light.x - origin.x > (full.x - origin.x) * 1.5);
  assert.ok(fx.ruts.every(s => s.heat < 0.4));
  for (const hz of [30, 60]) {
    const other = launch(car(), 3, 1, 0, hz);
    assert.ok(Math.abs(other.x - full.x) < 1e-6);
    assert.ok(Math.abs(drivenSpeed(other) - drivenSpeed(full)) < 1e-6);
  }
});

test("空转时打方向才甩尾，减小油门后轮速逐步跟回车速", () => {
  const full = launch(start(22, 0), 1.5, 1, 0.65);
  const light = launch(start(22, 0), 1.5, 0.2, 0.65);
  assert.ok(full.slipAngle > light.slipAngle + 0.025);
  const spin = full.wheelSlip.rl;
  launch(full, 0.25, 0.2);
  assert.ok(full.wheelSlip.rl < spin && full.wheelSlip.rl > 0);
  launch(full, 1.5, 0.2);
  assert.equal(drivenSpeed(full), full.speed);
  const c = launch(start(22, 0), 1, 1);
  launch(c, 1, 0);
  assert.equal(c.speed, 0);
  assert.equal(drivenSpeed(c), 0);
  launch(c, 1, 1);
  stepLongitudinal(c, 1 / 120, { ...coast, brake: 1 }, 2);
  assert.equal(drivenSpeed(c), c.speed);
});

test("单侧车轮和前后轴按接地点传力，回到铺装路面不残留空转", () => {
  const split = launch(start(19.5, 0), 0.25, 1);
  assert.ok(split.wheelSlip.rl > 0 && split.wheelSlip.rr === 0);
  assert.ok(split.angle > 0);
  const front = launch(start(19.5, 0, 90), 0.25, 1);
  assert.equal(front.grassFraction, 0.5);
  assert.equal(drivenSpeed(front), front.speed);
  assert.ok(front.speed > split.speed);
  const awd = launch(applyCarConfig(start(22, 0), AI_CONFIGS[5]), 0.5, 1);
  assert.ok(Object.values(awd.wheelSlip).every(v => v > 0));
  showRemoteSpin(split, split.wheelPos, 12);
  assert.deepEqual(split.wheelSlip, { fl: 0, fr: 0, rl: 12, rr: 0 });
  stepLongitudinal(split, 1 / 120, { ...coast, up: true }, 0);
  assert.equal(split.wheelSlip, null);
});

test("直线冲草保留惯性，重刹距离明显长于铺装路面", () => {
  function stop(surface) {
    const c = start(0);
    let distance = 0;
    for (let n = 0; n < 3000 && c.speed > 0; n++) {
      stepLongitudinal(c, 1 / 120, { ...coast, brake: 2 }, surface);
      if (!n) assert.ok(c.speed > 79.7);
      distance += c.speed / 120;
    }
    assert.equal(c.speed, 0);
    return distance;
  }
  assert.ok(stop(2) > 2 * stop(0));
});

test("草地大舵时车头偏转，行进方向仍接近入草方向", () => {
  const dirt = start(22), road = start(0);
  for (const c of [dirt, road]) {
    for (let n = 0; n < 72; n++) stepCar(c, 1 / 120, { ...coast, steer: -1 }, fx);
  }
  assert.equal(dirt.grassFraction, 1);
  assert.ok(Math.abs(dirt.slipAngle) > 0.05);
  assert.ok(Math.abs(dirt.angle - dirt.slipAngle) < Math.abs(road.angle - road.slipAngle) / 3);
  assert.ok(dirt.speed > 70);
});

test("单侧压草只有草地轮翻土，橡胶胎印消失后草皮损毁仍在，重开清空", () => {
  fx.clearEffects();
  const c = start(19.5);
  for (let n = 0; n < 8; n++) stepCar(c, 1 / 120, coast, fx);
  assert.equal(c.grassFraction, 0.5);
  assert.equal(fx.ruts.length, 14);
  assert.ok(fx.ruts.every(s => s.a.y > origin.y + 19.55 && s.b.y > origin.y + 19.55));
  assert.ok(c.angle > 0);
  fx.updateEffects(140);
  assert.equal(fx.ruts.length, 14);
  fx.clearEffects();
  assert.equal(fx.ruts.length, 0);
});

test("高速侧撞能绊翻被撞车辆，同速度平行轻擦不会翻车", () => {
  const a = start(0), b = start(3.7, 90, -90);
  const h = carContact(a, b);
  applyCarContact(a, b, h);
  assert.ok(a.crash.omega > 0);
  assert.ok(a.crash.vy < 0 && a.crash.vx > 0);
  assert.equal(b.crash.omega, 0);
  const c = start(0, 95), d = start(1.96, 94);
  c.slideV = 1;
  applyCarContact(c, d, carContact(c, d));
  assert.equal(c.crash, null);
  assert.equal(d.crash, null);
});

test("斜撞先滑行再翻滚，触地不穿模，自动扶正后可驾驶，30/60/120 Hz 一致", () => {
  // 琼海直线赛道不设护栏，撞墙翻滚改在有围墙的红牛环上验证。
  switchTrack("redbullring");
  const origin = pts[280];
  const hitWall = degrees => Object.assign(createCar(), {
    x: origin.x, y: origin.y, nearIdx: 280, speed: 100, angle: degrees * Math.PI / 180,
  });
  function run(hz, degrees) {
    fx.clearEffects();
    const c = hitWall(degrees);
    let maxRoll = 0, maxLift = 0, maxSpin = 0;
    for (let n = 0; n < hz * 14; n++) {
      stepCar(c, 1 / hz, coast, fx);
      const state = c.crash;
      if (!state) continue;
      const { roll, h, spin } = state;
      maxRoll = Math.max(maxRoll, Math.abs(roll));
      maxLift = Math.max(maxLift, h);
      maxSpin = Math.max(maxSpin, Math.abs(spin));
      if (!canRollOnWheels(c)) {
        assert.equal(c.wheelPos, null);
        assert.ok(h + 1e-6 >= Math.abs(Math.sin(roll)) + rollPivot(c) * (Math.abs(Math.cos(roll)) - 1));
      }
      assert.ok(Math.abs(c.y - origin.y) < 26);
    }
    assert.equal(c.crash, null);
    const before = c.speed;
    for (let n = 0; n < hz / 3; n++) stepCar(c, 1 / hz, { ...coast, up: true }, fx);
    assert.ok(c.speed > before);
    return { maxRoll, maxLift, maxSpin, angle: c.angle };
  }
  const base = run(120, 45);
  assert.ok(base.maxSpin > 2 && base.maxLift > 1 && base.maxRoll > Math.PI * 2);
  for (const hz of [30, 60]) {
    const r = run(hz, 45);
    assert.ok(Math.abs(r.maxLift - base.maxLift) < 0.02);
    assert.ok(Math.abs(r.angle - base.angle) < 1e-6);
  }
  assert.equal(run(60, 90).maxRoll, 0);
  switchTrack("dragstrip");
});

test("远端翻滚跨越 ±π 连续，位置和碰撞预测沿惯性方向", () => {
  const state = { vx: 0, vy: 30, h: 1 };
  const buf = [
    { x: 1, y: 0, t: 100, a: 0, v: 30, crash: { ...state, roll: 3 } },
    { x: 1, y: 1.5, t: 150, a: 0, v: 30, crash: { ...state, roll: -3 } },
  ];
  assert.ok(Math.abs(sampleRemote(buf, 125).crash.roll - Math.PI) < 1e-6);
  for (const pose of [sampleRemote(buf, 200), predictContact(buf, 200)]) {
    assert.equal(pose.x, 1);
    assert.equal(pose.y, 3);
  }
});
