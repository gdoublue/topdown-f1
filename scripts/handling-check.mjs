// node --test scripts/handling-check.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { applyCarConfig, AI_CONFIGS } from "../src/game/ai.js";
import { createCar, stepCar, stepLongitudinal } from "../src/car/physics.js";
import { brakeLoad, chassisFor, FORMULA, ROAD_EV, SPORT_EV, TRUCK, wheelContacts, wheelYaw, yawLimit } from "../src/car/handling.js";
import { switchTrack, hw, nor, pts, kerbFlag } from "../src/track/geometry.js";
import { KERB_WIDTH, RUNOFF, surfaceAt } from "../src/track/surface.js";

switchTrack("shanghai");
const fx = { addSkid() {}, addDust() {} };
const makeCar = (index = 0) => applyCarConfig(createCar(), AI_CONFIGS[index]);

function tap(fps, speed, right = true, analog = false) {
  const c = makeCar();
  const start = c.angle;
  c.speed = speed;
  let peak = 0;
  for (let i = 0; i < fps * 0.6; i++) {
    const pressed = i < fps * 0.1;
    const steer = analog && pressed ? (right ? 0.5 : -0.5) : undefined;
    stepCar(c, 1 / fps, { manual: true, up: false, brake: 0,
      right: pressed && right, left: pressed && !right, steer }, fx);
    peak = Math.max(peak, Math.abs(c.yawRate));
  }
  assert.ok(Math.abs(c.yawRate) < 0.001);
  return { angle: (c.angle - start) * 180 / Math.PI, peak };
}

test("键盘与触控轻点 100 ms，30 / 60 / 120 Hz 轨迹一致并能回正", () => {
  for (const analog of [false, true]) {
    for (const v of [5, 25, 80]) {
      const ref = tap(120, v, true, analog);
      assert.ok(ref.angle > 0 && ref.angle < 9);
      for (const fps of [30, 60]) {
        const result = tap(fps, v, true, analog);
        assert.ok(Math.abs(result.angle - ref.angle) < 0.01);
        assert.ok(Math.abs(result.peak - ref.peak) < 0.01);
      }
    }
  }
  assert.ok(tap(60, 80).angle < tap(60, 25).angle);
  assert.ok(tap(60, 25, true, true).angle < tap(60, 25).angle);
});

test("底盘尺寸、低速转弯半径、轮角和高速抓地一致", () => {
  assert.equal(chassisFor(makeCar(5)), ROAD_EV);
  assert.equal(chassisFor(makeCar(6)), SPORT_EV);
  assert.equal(chassisFor(makeCar(7)), TRUCK);
  for (const index of [0, 5, 6, 7]) {
    const c = makeCar(index);
    const { fl, rl } = wheelContacts(c);
    const dx = (fl.x - rl.x) * Math.cos(c.angle) + (fl.y - rl.y) * Math.sin(c.angle);
    assert.ok(Math.abs(dx - chassisFor(c).wheelbase) < 1e-6);
  }
  const car = makeCar();
  car.livery = "offroad";
  assert.equal(chassisFor(car), FORMULA);
  const { latGrip, maxOmega } = car.perf;
  assert.equal(yawLimit(car, 0, latGrip, maxOmega), 0);
  assert.ok(yawLimit(car, 5, latGrip, maxOmega) < 0.9);
  assert.ok(Math.abs(yawLimit(car, 80, latGrip, maxOmega) * 80 - latGrip) < 1e-6);
  const z = FORMULA.frontZ;
  assert.ok(Math.abs(wheelYaw(car, 0.4, z)) > Math.abs(wheelYaw(car, 0.4, -z)));
  assert.equal(wheelYaw(car, 0.4, z), -wheelYaw(car, -0.4, -z));
  assert.ok(tap(60, -5).angle < 0);
  assert.ok(tap(60, 5, false).angle < 0);
});

test("重刹停稳后延迟倒车，轻刹和重刹均优先于油门", () => {
  const c = makeCar();
  c.speed = 8;
  const input = { manual: true, up: true, brake: 2 };
  // 倒车延迟从真正停稳起算，与各车制动能力无关。
  for (let i = 0; i < 120 && c.speed > 0; i++) stepLongitudinal(c, 1 / 120, input, 0);
  assert.equal(c.speed, 0);
  assert.equal(c.throttlePress, 0);
  for (let i = 0; i < 36; i++) stepLongitudinal(c, 1 / 120, input, 0);
  assert.equal(c.speed, 0);
  for (let i = 0; i < 4; i++) stepLongitudinal(c, 1 / 120, input, 0);
  assert.ok(c.speed < 0);
  for (let i = 0; i < 24; i++) stepLongitudinal(c, 1 / 120, { ...input, brake: 1 }, 0);
  assert.equal(c.speed, 0);
  assert.equal(c.throttlePress, 0);
});

test("上海赛道的路肩、铺装缓冲区和草地使用不同的路面响应", () => {
  const at = (i, beyond, sign = 1) => {
    const d = hw[i] + beyond;
    return surfaceAt({ i, d }, pts[i].x + sign * d * nor[i].x, pts[i].y + sign * d * nor[i].y);
  };
  const bend = kerbFlag.indexOf(1);
  assert.equal(at(bend, -0.1), 0);
  assert.equal(at(bend, KERB_WIDTH - 0.01), 1);
  assert.equal(at(bend, KERB_WIDTH + 0.01), RUNOFF);
  assert.equal(at(0, 4, -1), RUNOFF);
  assert.equal(at(0, 7, 1), 0); // 起终点右侧现为维修通道
  assert.equal(at(0, 16, -1), 2);
  function coast(surface) {
    const c = makeCar();
    c.speed = 50;
    stepLongitudinal(c, 1 / 60, { brake: 0, up: false }, surface);
    return c.speed;
  }
  assert.ok(coast(0) > coast(RUNOFF) && coast(RUNOFF) > coast(2));
});

test("刹车灯和声音区分轻刹、停稳、倒车、远端档位", () => {
  assert.equal(brakeLoad({ speed: 50, inBrake: 1, brakePress: 0.28 }), 0.28);
  assert.equal(brakeLoad({ speed: 0, inBrake: 2, brakePress: 1 }), 1);
  assert.equal(brakeLoad({ speed: -1, inBrake: 2, brakePress: 1 }), 0);
  assert.equal(brakeLoad({ speed: 50, inBrake: 1 }), 0.45);
});
