// node --test scripts/axle-grip-check.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { applyCarConfig, AI_CONFIGS } from "../src/game/ai.js";
import { createCar, stepCar, resolveCarCollisions } from "../src/car/physics.js";
import { carContact, applyCarContact, footprint } from "../src/car/contact.js";
import { chassisFor } from "../src/car/handling.js";
import { planarVelocity } from "../src/car/crash.js";
import { pts, switchTrack } from "../src/track/geometry.js";

// 宽直道上做定输入转弯，避免测试结果混入路肩、草地或护墙。
switchTrack("dragstrip");
const fx = { addSkid() {}, addDust() {}, addContact() {} };
const rad = Math.PI / 180;

function drive(car, input, ticks, hz = 120) {
  for (let n = 0; n < ticks; n++) stepCar(car, 1 / hz, input, fx);
}

function entry({ steer = 0.96, speed = 250 / 3.6, model = 0, brake = 0.25 } = {}) {
  const car = applyCarConfig(createCar(), AI_CONFIGS[model]);
  const input = { manual: true, steer, brake: brake ? 1 : 0, brakeAnalog: brake, up: false };
  car.speed = speed + 2.55;
  drive(car, input, 18);
  car.speed = speed;
  return { car, input, start: car.angle };
}

// 在所选轴心处相交 1 cm。补偿接触点的转动和侧滑，确保两次法向闭合速度完全相同。
function clip(car, axle, closing = 3, side = 1) {
  const body = chassisFor(car);
  const x = 2 * (axle === "front" ? body.frontX : body.rearX);
  const y = side * (2 * footprint(car).width - 0.01);
  const cos = Math.cos(car.angle), sin = Math.sin(car.angle);
  const yaw = car.yawRate + car.contactYaw;
  const other = {
    x: car.x + cos * x - sin * y, y: car.y + sin * x + cos * y,
    angle: car.angle, perf: car.perf,
    speed: car.speed * Math.cos(car.slipAngle) - yaw * y / 2,
    slideV: car.slideV - car.speed * Math.sin(car.slipAngle) + yaw * x / 2 - side * closing,
  };
  const hit = carContact(car, other);
  assert.ok(hit && !hit.rear && Math.abs(hit.closing - closing) < 1e-6);
  resolveCarCollisions([car, other], fx);
}

test("250 km/h 带刹入弯，前轴受擦推头，后轴受擦甩尾，左右转对称", () => {
  for (const side of [-1, 1]) {
    const [base, front, rear] = Array.from({ length: 3 }, () => entry({ steer: 0.96 * side }));
    clip(front.car, "front", 3, side);
    clip(rear.car, "rear", 3, side);
    for (const { car, input } of [base, front, rear]) drive(car, input, 1);
    assert.ok(front.car.frontSlide > front.car.rearSlide && front.car.wSkid.fl > front.car.wSkid.rl);
    assert.ok(rear.car.rearSlide > rear.car.frontSlide && rear.car.wSkid.rl > rear.car.wSkid.fl);
    for (const { car, input } of [base, front, rear]) {
      drive(car, input, 35);
      assert.ok(!car.crash && !car.surf && !car.grassFraction);
      assert.equal(car.slideV, 0);
    }
    const turn = ({ car, start }) => side * (car.angle - start);
    assert.ok(turn(front) < turn(base) - 1 * rad && turn(rear) > turn(base) + 3 * rad);
    assert.ok(side * (base.car.slipAngle - front.car.slipAngle) > 0.2 * rad);
    assert.ok(side * (rear.car.slipAngle - base.car.slipAngle) > 4 * rad);
    assert.ok(front.car.gLat < base.car.gLat && rear.car.gLat < base.car.gLat);
    assert.ok(rear.car.speed < base.car.speed);
  }
});

test("相同冲量直线留有抓地余量，入弯后反打和回正可以救车", () => {
  const straight = entry({ steer: 0 });
  clip(straight.car, "rear");
  drive(straight.car, straight.input, 60);
  assert.equal(straight.car.axleSlipRef, null);
  assert.ok(Math.abs(straight.car.slipAngle) < rad);

  const attempt = steer => {
    const { car, input } = entry();
    clip(car, "rear", 7);
    assert.equal(car.crash, null);
    drive(car, input, 18);
    const corrected = { ...input, brake: 0, brakeAnalog: 0, steer };
    drive(car, corrected, 30);
    drive(car, { ...corrected, steer: 0 }, 72);
    return car;
  };
  const caught = attempt(-0.8);
  assert.ok(!caught.crash && Math.abs(caught.slipAngle) < rad);
  assert.equal(caught.axleSlipRef, null);
  assert.equal(caught.frontSlide + caught.rearSlide, 0);
  assert.ok(attempt(0).slipAngle > 10 * rad);
});

test("持续带刹打方向时后轴可逐渐失控，打转继承速度方向且不会凭空翻车", () => {
  const { car, input } = entry();
  clip(car, "rear", 7);
  assert.equal(car.crash, null);
  let before;
  for (let i = 0; i < 100 && !car.crash; i++) {
    before = planarVelocity(car);
    drive(car, input, 1);
  }
  assert.ok(car.crash?.spin > 0 && !car.crash.roll && !car.crash.omega && !car.crash.h);
  assert.ok(Math.hypot(before.vx - car.crash.vx, before.vy - car.crash.vy) < 1);
  assert.equal(car.axleSlipRef, null);
  assert.equal(car.frontSlide + car.rearSlide, 0);
});

test("低速、轻擦和无闭合重叠保留缓冲，连续撞击不重置侧偏参考", () => {
  for (const [speed, closing] of [[8, 3], [70, 0.4], [70, 0]]) {
    const { car, input } = entry({ speed });
    clip(car, "rear", closing);
    assert.equal(car.axleSlipRef, null);
    drive(car, input, 60);
    assert.ok(!car.crash && Math.abs(car.slipAngle) < 5 * rad);
  }
  const { car, input } = entry();
  clip(car, "rear");
  drive(car, input, 12);
  const ref = car.axleSlipRef;
  assert.ok(Math.abs(ref - car.slipAngle) > rad);
  clip(car, "rear");
  assert.equal(car.axleSlipRef, ref);
});

test("重刹前移轴荷，相同后部撞击下后轴更早滑动", () => {
  const firstStep = brake => {
    const { car, input } = entry({ brake });
    clip(car, "rear");
    drive(car, input, 1);
    return car;
  };
  const coast = firstStep(0), braking = firstStep(0.8);
  assert.ok(braking.rearSlide > coast.rearSlide && braking.frontSlide < coast.frontSlide);
});

test("草地受撞比铺装路面恢复慢，滑行后能重新抓地", () => {
  const coast = { manual: true, steer: 0, brake: 0, up: false };
  function run(offset) {
    const car = applyCarConfig(createCar(), AI_CONFIGS[0]);
    Object.assign(car, { x: pts[300].x, y: pts[300].y + offset, nearIdx: 300, angle: 0, speed: 60 });
    drive(car, coast, 1);
    assert.equal(car.grassFraction, offset ? 1 : 0);
    clip(car, "rear");
    drive(car, coast, 60);
    return car;
  }
  const road = run(0), grass = run(22);
  assert.equal(road.axleSlipRef, null);
  assert.ok(grass.axleSlipRef != null && Math.abs(grass.slipAngle) > 3 * rad);
  drive(grass, coast, 600);
  assert.ok(!grass.crash && grass.axleSlipRef == null && Math.abs(grass.slipAngle) < rad);
});

test("正中追尾没有横摆，偏置追尾给前车转矩但不顶加速，联机只改本车", () => {
  for (const y of [-1.4, 0, 1.4]) {
    const car = Object.assign(createCar(), { x: 100, y: 80, angle: 0, speed: 65 });
    const other = { x: car.x - 5.59, y: car.y + y, angle: 0, speed: 70 };
    const before = { ...other };
    applyCarContact(car, other, carContact(car, other), true);
    assert.deepEqual(other, before);
    assert.equal(car.speed, 65);
    if (y) assert.ok(car.contactYaw * y < 0 && car.axleSlipRef != null);
    else assert.ok(!car.contactYaw && car.axleSlipRef == null);
  }
});

test("不同底盘与玩家、AI 在 30 / 60 / 120 Hz 下的受撞轨迹一致", () => {
  for (const model of [0, 5, 6, 7]) {
    function run(hz, manual) {
      const { car, input } = entry({ model, speed: 45 });
      clip(car, "rear", 4);
      drive(car, { ...input, manual }, hz / 5, hz);
      assert.ok(car.axleSlipRef != null && !car.crash);
      return [car.x, car.y, car.speed, car.angle, car.slipAngle, car.contactYaw, car.gLat];
    }
    const ref = run(120, true);
    for (const hz of [30, 60]) {
      for (const manual of [false, true]) {
        const result = run(hz, manual);
        assert.ok(result.every((n, i) => Math.abs(n - ref[i]) < 1e-6));
      }
    }
  }
});
