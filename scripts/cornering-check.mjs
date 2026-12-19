// node --test scripts/cornering-check.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createCar, stepCar } from "../src/car/physics.js";
import { driveAccel } from "../src/car/powertrain.js";
import { applyCarConfig, AI_CONFIGS } from "../src/game/ai.js";
import { pts, switchTrack } from "../src/track/geometry.js";

// 在宽直道上以已踩稳的油门开始转向，隔离油门建压、路肩和碰撞的影响。
switchTrack("dragstrip");
function turn({ model = 0, kmh = 350, steer = 1, throttle = 1, tow = 0, keyboard = false,
  manual = true, hz = 120, seconds = 0.8 } = {}) {
  const car = applyCarConfig(createCar(), AI_CONFIGS[model]);
  Object.assign(car, {
    x: pts[300].x, y: pts[300].y, nearIdx: 300, angle: 0,
    speed: kmh / 3.6, throttlePress: throttle, slipstream: tow,
  });
  let marks = 0;
  const fx = { addSkid() { marks++; }, addDust() {}, addContact() { assert.fail("撞墙"); } };
  const input = { manual, up: throttle > 0, throttle, brake: 0,
    ...(keyboard ? { left: steer < 0, right: steer > 0 } : { steer }) };
  for (let n = 0; n < Math.round(seconds * hz); n++) {
    const before = car.speed;
    stepCar(car, 1 / hz, input, fx);
    assert.ok(!car.surf && !car.grassFraction && !car.crash);
    assert.ok(!car.braking && !car.brakeLock);
    if (hz === 120) assert.ok(Math.abs(car.accel - (car.speed - before) * hz) < 1e-7);
  }
  return { car, marks };
}

test("350 km/h 全油门，缓弯保持加速，极限转向留印并减速", () => {
  const straight = turn({ steer: 0 }), gentle = turn({ steer: 0.5 });
  const hard = turn({ keyboard: true }), lock = turn();
  assert.equal(straight.marks + gentle.marks, 0);
  assert.ok(gentle.car.speed > 350 / 3.6 && straight.car.speed - gentle.car.speed < 0.1);
  for (const { car, marks } of [hard, lock]) {
    assert.ok(marks > 0 && car.speed < 347 / 3.6);
    assert.ok(car.accel < -2 && car.gLon < 0 && car.throttlePress === 1);
  }
});

test("轻微胎印可以伴随加速，继续加大方向才耗尽驱动力余量", () => {
  const fast = turn({ kmh: 300, steer: 0.9 });
  const limit = turn({ kmh: 300 });
  assert.ok(fast.marks > 0 && fast.car.accel > 0);
  assert.ok(fast.car.accel < driveAccel(fast.car.perf, fast.car.speed));
  assert.ok(limit.car.speed < 300 / 3.6 && limit.car.accel < 0);
});

test("回正后恢复加速，松油和尾流仍分别影响弯中净加速度", () => {
  const { car } = turn({ seconds: 0.45 });
  assert.ok(car.accel < 0);
  const exit = car.speed;
  const fx = { addSkid() {}, addDust() {} };
  for (let i = 0; i < 36; i++) stepCar(car, 1 / 120, { manual: true, steer: 0, brake: 0, up: true }, fx);
  assert.ok(car.speed > exit && car.accel > 0);
  assert.ok(Math.abs(car.accel - driveAccel(car.perf, car.speed)) < 0.02);
  const full = turn().car, lift = turn({ throttle: 0 }).car, tow = turn({ tow: 0.16 }).car;
  assert.ok(lift.speed < full.speed && full.speed < tow.speed && tow.speed < 350 / 3.6);
});

test("满舵左右对称，键盘和模拟输入各自跨帧率一致，AI 同样受抓地约束", () => {
  for (const keyboard of [true, false]) {
    const ref = turn({ keyboard }).car;
    for (const hz of [30, 60, 120]) {
      const left = turn({ keyboard, hz, steer: -1 }).car;
      assert.ok(Math.abs(ref.speed - left.speed) < 1e-7);
      assert.ok(Math.abs(ref.angle + left.angle) < 1e-7);
    }
  }
  const player = turn().car;
  for (const hz of [30, 60, 120]) {
    const ai = turn({ manual: false, hz }).car;
    assert.ok(ai.accel < 0 && Math.abs(ai.speed - player.speed) < 0.4);
  }
});

test("各底盘在各自直线极速下持续满舵均损失速度", () => {
  for (const [model, cfg] of AI_CONFIGS.entries()) {
    const vmax = cfg.perf.maxSpeed[0];
    const { car, marks } = turn({ model, kmh: vmax * 3.6, seconds: 0.65 });
    assert.ok(marks > 0 && car.speed < vmax - 0.4 && car.speed > vmax * 0.85, cfg.id);
  }
});
