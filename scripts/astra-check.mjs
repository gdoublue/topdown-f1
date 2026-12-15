// node --test scripts/astra-check.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { AI_CONFIGS, applyCarConfig, createAIInput, driveAI } from "../src/game/ai.js";
import { createCar, stepCar, getCarDistance } from "../src/car/physics.js";
import { astraDriver } from "../src/game/astraDriver.js";
import { drainDriverViolations } from "../src/game/driverSandbox.js";
import { switchTrack, LAP_LENGTH } from "../src/track/geometry.js";
import { BUILTIN_DRIVERS } from "../src/ui/autopilot.js";
import { compileSandbox, loadAlgo, runSolo } from "./lib/algo-harness.mjs";

const dt = 1 / 60;
const fx = { addSkid() {}, addDust() {} };

// 体育场起点在一段水平直道上，自车在起点前 12 米。
function setup(distance, speed) {
  switchTrack("stadiumring");
  const car = applyCarConfig(createCar(), AI_CONFIGS[0]);
  car.driver = astraDriver;
  car.speed = 62;
  const lead = applyCarConfig(createCar(), AI_CONFIGS[1]);
  lead.speed = speed;
  lead.x += distance;
  lead.trackS = (car.trackS + distance) % LAP_LENGTH;
  return { car, lead, out: createAIInput() };
}

test("内置入口和导出的自定义模板在只读沙箱中输出一致", () => {
  const { car, lead, out } = setup(25, 42);
  assert.equal(loadAlgo("astraDriver").fn, astraDriver);
  driveAI(car, out, dt, [car, lead]);
  const second = { ...car, driver: compileSandbox(BUILTIN_DRIVERS.astraDriver.template) };
  const custom = createAIInput();
  driveAI(second, custom, dt, [second, lead]);
  assert.deepEqual(custom, out);
  assert.deepEqual(drainDriverViolations(), []);
});

test("跨起终点追上慢车，完成超车且车身不重叠", () => {
  const { car, lead, out } = setup(25, 42);
  assert.ok(lead.trackS < car.trackS);
  for (let i = 0; i < 150; i++) {
    driveAI(car, out, dt, [car, lead]);
    stepCar(car, dt, out, fx);
    stepCar(lead, dt, { steer: 0, brake: 0, up: true, throttle: 0.1 }, fx);
    const gap = getCarDistance(car, lead);
    assert.ok(gap.gapFrontRear >= 0 || gap.gapLateral >= 0);
    assert.equal(car.surf, 0);
  }
  assert.ok(car.trackS > lead.trackS);
});

test("并排车占住一侧时从空侧超越直线慢车", () => {
  switchTrack("dragstrip");
  const car = applyCarConfig(createCar(), AI_CONFIGS[0]);
  car.driver = astraDriver;
  car.speed = 60;
  const lead = { ...car, x: car.x + 23, trackS: car.trackS + 23, speed: 44 };
  const side = { ...car, y: car.y + 2.8 };
  const out = createAIInput();
  for (let i = 0; i < 140; i++) {
    driveAI(car, out, dt, [car, lead, side]);
    stepCar(car, dt, out, fx);
    for (const o of [lead, side]) {
      stepCar(o, dt, { steer: 0, brake: 0, up: true, throttle: o === lead ? 0.05 : 1 }, fx);
      const gap = getCarDistance(car, o);
      assert.ok(gap.gapFrontRear >= 0 || gap.gapLateral >= 0);
    }
  }
  assert.ok(car.trackS > lead.trackS);
});

test("前车突然封路时立即刹车，完赛车不参与避让，切换算法清空踏板", () => {
  const { car, lead, out } = setup(10, 20);
  const ghostRun = { ...car };
  driveAI(car, out, dt, [car, lead]);
  assert.equal(out.up, false);
  assert.ok(out.brakeAnalog > 0.9);
  lead.finished = true;
  const clear = createAIInput();
  driveAI(ghostRun, clear, dt, [ghostRun, lead]);
  assert.equal(clear.throttle, 1);
  assert.equal(clear.brakeAnalog, 0);

  car.driver = (_car, input) => { input.up = true; input.brake = 0; input.steer = 0; };
  driveAI(car, out, dt, [car]);
  stepCar(car, dt, out, fx);
  assert.ok(car.speed > 62, "切换算法后旧的模拟踏板仍在生效");
});

test("逆向接管后能重新沿赛道前进", () => {
  const { car, out } = setup(25, 42);
  car.speed = 0;
  car.angle += Math.PI;
  for (let i = 0; i < 480; i++) {
    driveAI(car, out, dt, [car]);
    stepCar(car, dt, out, fx);
  }
  assert.ok(car.trackS < 100 && car.speed > 20 && Math.cos(car.angle) > 0.95);
  assert.equal(car.surf, 0);
});

test("换赛道和步长后能正常完赛，直线冲刺不回绕", () => {
  const algo = loadAlgo("astraDriver");
  for (const [trackId, carId, hz] of [
    ["shanghai", "apex-hunter", 60], ["dragstrip", "vector-pursuit", 30],
    ["monza", "mercedes-w15", 120], ["redbullring", "classic-baseline", 30],
    ["spa", "AiMotor", 60],
  ]) {
    const r = runSolo({ algo, trackId, carId, laps: 1, dt: 1 / hz });
    assert.ok(r.finished && !r.errors && !r.violations, trackId + " " + r.firstError);
    assert.equal(r.grassPct, 0, trackId);
  }
});
