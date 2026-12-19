// node --test scripts/braking-check.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { brakeDecel, meanBrakeDecel } from "../src/car/braking.js";
import { createCar, stepCar } from "../src/car/physics.js";
import { updateSlipstreams } from "../src/car/slipstream.js";
import { AI_CONFIGS } from "../src/game/ai.js";
import { BrakePlan } from "../src/game/brakePlan.js";
import { switchTrack } from "../src/track/geometry.js";
import { compileSandbox, loadAlgo, runSolo } from "./lib/algo-harness.mjs";

const fx = { addSkid() {}, addDust() {}, addContact() { assert.fail("制动过程中发生碰撞"); } };
const heavy = { manual: true, brake: 2 };
const ferrari = AI_CONFIGS.find(c => c.model === "SF-24").perf;

function straight(perf, kmh) {
  const car = createCar();
  car.perf = perf;
  car.speed = kmh / 3.6;
  car.throttlePress = 1;
  return car;
}

function stop(perf, kmh, hz = 120, input = heavy) {
  const car = straight(perf, kmh);
  const start = car.x;
  let ticks = 0, half = 0;
  while (car.speed > 0 && ticks < 10 * hz) {
    stepCar(car, 1 / hz, input, fx);
    ticks++;
    if (!half && car.speed <= kmh / 7.2) half = ticks / hz;
  }
  assert.equal(car.speed, 0);
  assert.equal(car.brakeLock, 0);
  assert.equal(car.surf, 0);
  return { time: ticks / hz, distance: car.x - start, half };
}

test("制动上限按车速插值并保留调校倍率，尾流只削弱气动部分", () => {
  for (const [i, g] of [1.6, 1.7, 2.0, 2.6, 3.3, 4.0, 4.8, 5.5].entries()) {
    const v = i * 50 / 3.6;
    assert.ok(Math.abs(brakeDecel({}, v) / 9.81 - g) < 1e-9);
    assert.ok(Math.abs(brakeDecel(ferrari, v, 0.18) / 9.81 - (1.6 + 0.82 * (g - 1.6)) * ferrari.brakeMult) < 1e-9);
  }
  assert.ok(Math.abs(brakeDecel({}, 175 / 3.6) / 9.81 - 2.95) < 1e-9);
  assert.equal(brakeDecel({}, 110), brakeDecel({}, 350 / 3.6));
});

test("方程式 200 到 0 后半程用时更长，键盘与触屏全刹在各帧率下一致", () => {
  switchTrack("dragstrip");
  for (const { perf, model } of AI_CONFIGS.filter(c => !c.perf.chassis)) {
    const r = stop(perf, 200);
    assert.ok(r.time > 2.5 && r.time <= 3, model);
    assert.ok(r.distance > 60 && r.distance < 75, model);
    assert.ok(r.time - r.half > r.half * 1.4, model);
    for (const hz of [30, 60, 120]) {
      const touch = stop(perf, 200, hz, { ...heavy, steer: 0, brakeAnalog: 1 });
      assert.ok(Math.abs(touch.time - r.time) < 1 / hz);
      assert.ok(Math.abs(touch.distance - r.distance) < 0.01);
    }
  }
  assert.ok(stop(ferrari, 200, 60, { manual: true, brake: 1 }).distance > 130);
});

test("持续低速重刹使前轮抱死，松到轻刹恢复转向，高速或线性踩踏不会直接抱死", () => {
  switchTrack("dragstrip");
  const locked = straight(ferrari, 97.2), trail = straight(ferrari, 97.2), fast = straight(ferrari, 300);
  for (let i = 0; i < 54; i++) {
    stepCar(locked, 1 / 120, { ...heavy, steer: 0.9 }, fx);
    stepCar(trail, 1 / 120, { ...heavy, steer: 0.9, brakeAnalog: 0.93 }, fx);
    stepCar(fast, 1 / 120, heavy, fx);
  }
  assert.equal(fast.brakeLock, 0);
  assert.equal(trail.brakeLock, 0);
  assert.ok(locked.brakeLock > 0.8 && locked.lockShake > 0);
  assert.ok(locked.wSkid.fl > locked.wSkid.rl && locked.wSkid.fr > locked.wSkid.rr);
  const lockedYaw = locked.yawRate;
  assert.ok(lockedYaw < trail.yawRate * 0.8);
  for (let i = 0; i < 18; i++) stepCar(locked, 1 / 120, { manual: true, brake: 1, steer: 0.9 }, fx);
  assert.ok(locked.brakeLock < 0.05 && locked.yawRate > lockedYaw * 1.5);
});

test("两车同步重刹，尾流中的后车需要更长距离，AI 也会提前刹车", () => {
  switchTrack("dragstrip");
  const lead = straight(ferrari, 300), follower = straight(ferrari, 300);
  lead.x += 25;
  lead.trackS += 25;
  const cars = [lead, follower];
  updateSlipstreams(cars, 3);
  const clean = new BrakePlan(ferrari, lead.speed, lead.slipstream, 100);
  const wake = new BrakePlan(ferrari, follower.speed, follower.slipstream, 100);
  clean.consider(25, 130);
  wake.consider(25, 130);
  assert.ok(wake.demand > clean.demand && wake.normal < clean.normal);
  const start = lead.x;
  for (let i = 0; i < 600 && follower.speed > 0; i++) {
    updateSlipstreams(cars, 1 / 120);
    for (const car of cars) if (car.speed > 0) stepCar(car, 1 / 120, heavy, fx);
  }
  assert.equal(follower.speed, 0);
  assert.equal(lead.speed, 0);
  assert.ok(follower.x - lead.x + 25 > 4);
  assert.ok(Math.abs(clean.stopDistance - (lead.x - start)) < 5);
});

test("非方程式底盘的 100 到 0 制动距离", () => {
  switchTrack("dragstrip");
  const expected = { roadEV: 30.74, sportEV: 29.39, truck: 14.82, kart: 15.82 };
  for (const { perf } of AI_CONFIGS.filter(c => c.perf.chassis)) {
    assert.ok(Math.abs(stop(perf, 100).distance - expected[perf.chassis]) < 0.1);
  }
});

test("玩家自动驾驶可查询瞬时制动和区间制动能力", () => {
  const driver = compileSandbox(`function driver(c, out) {
    out.now = brakeDecel(c.perf, c.speed, c.slipstream);
    out.mean = meanBrakeDecel(c.perf, c.speed, 25, c.slipstream);
  }`);
  const out = {};
  driver({ perf: ferrari, speed: 90, slipstream: 0.15 }, out);
  assert.equal(out.now, brakeDecel(ferrari, 90, 0.15));
  assert.equal(out.mean, meanBrakeDecel(ferrari, 90, 25, 0.15));
  assert.ok(out.now > out.mean);
});

test("上海非均匀采样弯和蒙扎高速带刹弯可正常完赛", () => {
  for (const [name, trackId, carId] of [
    ["geminiDriver", "shanghai", "apex-hunter"],
    ["zenithDriver", "monza", "classic-baseline"],
    ["superDriver", "spa", "mercedes-w15"],
  ]) {
    const r = runSolo({ algo: loadAlgo(name), trackId, carId, dt: 1 / 60, laps: 1 });
    assert.ok(r.finished && !r.errors && !r.violations, trackId + " " + r.firstError);
    assert.equal(r.grassPct, 0, trackId);
  }
});
