// node --test scripts/astra-grass-check.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createCar, nearestIndex, stepCar } from "../src/car/physics.js";
import { maxWheelSlip } from "../src/car/grassTraction.js";
import { AI_CONFIGS, applyCarConfig, createAIInput, driveAI } from "../src/game/ai.js";
import { astraDriverV2 } from "../src/game/astraDriverV2.js";
import { switchTrack, pts, pitLane } from "../src/track/geometry.js";
import { pitLocal } from "../src/track/pitLane.js";

const fx = {
  addSkid() {}, addDust() {},
  addContact() { assert.fail("回场时撞墙"); },
};

// 体育场主直道中段，避开维修区。车道半宽 7.5 米，护栏距中心 15.5 米。
function setup(offset, speed = 0, angle = 0) {
  switchTrack("stadiumring");
  const car = applyCarConfig(createCar(), AI_CONFIGS[0]);
  car.x = pts[0].x + 438;
  car.y = pts[0].y + offset;
  const near = nearestIndex(car.x, car.y);
  Object.assign(car, { speed, angle, nearIdx: near.i, trackS: near.s, driver: astraDriverV2 });
  return car;
}

function run(car, hz, seconds) {
  const out = createAIInput();
  let lastGrass = 0;
  for (let i = 0; i < seconds * hz; i++) {
    driveAI(car, out, 1 / hz, [car]);
    if (!i || car.grassFraction) {
      lastGrass = (i + 1) / hz;
      assert.ok(out.throttle >= 0 && out.throttle < 0.4);
      assert.ok(!out.up || out.brakeAnalog === 0);
      assert.ok(Math.abs(out.steer) <= 1);
    }
    stepCar(car, 1 / hz, out, fx);
    assert.ok(maxWheelSlip(car) < 0.01, "接管后后轮仍在空转");
    assert.ok(!car.crash);
  }
  assert.equal(car.grassFraction, 0);
  assert.ok(car.speed > 10 && Math.cos(car.angle) > 0.9);
  return lastGrass;
}

test("全草地静止起步，轻油门脱困，四轮回到路面后交还控制", () => {
  for (const hz of [30, 60, 120]) {
    assert.ok(run(setup(12), hz, 6) < 4.5);
  }
});

test("接管重油门造成的后轮空转，先收油再恢复牵引", () => {
  const car = setup(-11);
  for (let i = 0; i < 18; i++) {
    stepCar(car, 1 / 60, { up: true, brake: 0, steer: -0.3 }, fx);
  }
  assert.ok(maxWheelSlip(car) > 10);
  assert.ok(run(car, 60, 6) < 4.5);
});

test("单侧压草叠加碰撞侧偏与残余横摆，能在车头回正后继续加速", () => {
  const car = setup(-8, 25);
  Object.assign(car, { contactYaw: 0.25, slipAngle: 0.11, axleSlipRef: 0, throttlePress: 1 });
  assert.ok(run(car, 60, 3) < 1);
});

test("高速斜向冲入草地，在护栏前转回", () => {
  const car = setup(10, 55, 0.06);
  car.throttlePress = 1;
  assert.ok(run(car, 60, 4) < 2.5);
});

test("静止时车头朝向护栏，先倒出打方向的空间", () => {
  const car = setup(-11, 0, -1.5);
  const out = createAIInput();
  driveAI(car, out, 1 / 60, [car]);
  assert.equal(out.brake, 2);
  run(car, 60, 8);
});

test("上海站草边脱困，前轮退回铺装缓冲区后保持倒车直到可以转向", () => {
  switchTrack("shanghai");
  // teams 随机发车 seed=2 的两处被困位置，车头朝外且仅一轮压草。
  for (const [id, x, y, angle] of [
    ["classic-baseline", 533.45, 203.669, -3.03],
    ["AiMotor", 960.06, 919.436, 16.503],
  ]) {
    const car = applyCarConfig(createCar(), AI_CONFIGS.find(c => c.id === id));
    const near = nearestIndex(x, y);
    Object.assign(car, { x, y, angle, nearIdx: near.i, trackS: near.s, driver: astraDriverV2 });
    const out = createAIInput();
    for (let i = 0; i < 300; i++) {
      driveAI(car, out, 1 / 60, [car]);
      if (i === 0) assert.equal(out.brake, 2, id);
      stepCar(car, 1 / 60, out, fx);
      if (i === 30) assert.ok(!car.grassFraction && car.speed < -1, id);
    }
    assert.equal(car.grassFraction, 0, id);
    assert.ok(car.trackS > near.s + 20 && car.speed > 15, id);
  }
});

test("上海站碰撞后落在维修楼背面的草地，绕开建筑重新驶上主路", () => {
  switchTrack("shanghai");
  // teams 随机发车 seed=17，分别从打转结束和车头已经抵墙时接管。
  for (const [x, y, angle, speed] of [[883.712, 889.593, 8.301, 3.739], [878.047, 906.215, 8.061, 0]]) {
    const car = applyCarConfig(createCar(), AI_CONFIGS.find(c => c.id === "mercedes-w15"));
    const near = nearestIndex(x, y);
    Object.assign(car, { x, y, angle, speed, nearIdx: near.i, trackS: near.s, driver: astraDriverV2 });
    const out = createAIInput();
    for (let i = 0; i < 30 * 60; i++) {
      driveAI(car, out, 1 / 60, [car]);
      stepCar(car, 1 / 60, out, fx);
      assert.equal(maxWheelSlip(car), 0);
      if (car.speed > 25 && !car.pit && !car.surf) break;
    }
    assert.ok(car.speed > 25 && !car.grassFraction && !car.pit);
    assert.ok(pitLocal(pitLane, car.x, car.y).v < pitLane.wall);
  }
});
