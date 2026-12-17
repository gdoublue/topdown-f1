// node --test scripts/slipstream-check.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { CAR_LENGTH, createCar, resolveCarCollisions, stepCar, stepLongitudinal } from "../src/car/physics.js";
import { updateSlipstreams } from "../src/car/slipstream.js";
import { AI_CONFIGS, applyCarConfig, createAIInput, driveAI, rosterForPlayer, secondSeatConfig } from "../src/game/ai.js";
import { switchTrack, LAP_LENGTH } from "../src/track/geometry.js";

const throttle = { up: true, brake: 0, steer: 0 };
const fx = { addDust() {}, addSkid() {} };
const pose = (x, y = 0) => ({ x, y, angle: 0, speed: 70, trackS: x, surf: 0 });

test("只奖励高速同向的后车，随车距、横向偏移和航向差衰减", () => {
  switchTrack("dragstrip");
  const sample = (lead, overrides) => {
    const car = { ...pose(0), ...overrides };
    updateSlipstreams([car, lead], 1);
    return car.slipstream;
  };
  const close = sample(pose(15));
  assert.ok(close > 0.15 && close <= 0.18);
  for (const weaker of [sample(pose(45)), sample(pose(15, 1)),
    sample(pose(15), { angle: 0.2 }), sample(pose(15), { speed: 40 }),
    sample(pose(CAR_LENGTH + 0.5))]) {
    assert.ok(weaker > 0 && weaker < close);
  }
  for (const other of [pose(-15), pose(0, 2.8), pose(15, 3), pose(80),
    pose(CAR_LENGTH - 0.1), { ...pose(15), trackS: 500 }]) {
    assert.equal(sample(other), 0);
  }
  for (const invalid of [{ speed: 25 }, { speed: -10 }, { speed: 0 }, { angle: Math.PI },
    { angle: Math.PI / 2 }, { finished: true }, { retired: true }, { ghostHidden: true },
    { netAge: 121 }, { pit: { limit: 80 } }, { surf: 1 }, { surf: 2 }, { surf: 3 }]) {
    assert.equal(sample({ ...pose(15), ...invalid }), 0);
    assert.equal(sample(pose(15), invalid), 0);
  }
});

test("跨起终点线有效，多车只取最强尾流，驶出和落单不残留", () => {
  switchTrack("stadiumring");
  const car = { ...pose(-12), trackS: LAP_LENGTH - 12 }, lead = pose(8), far = pose(23);
  const solo = { ...car }, reversed = { ...car };
  updateSlipstreams([car, lead, far], 1 / 60);
  updateSlipstreams([lead, solo], 1 / 60);
  updateSlipstreams([far, lead, reversed], 1 / 60);
  assert.ok(car.slipstream > 0 && car.slipstream < 0.02);
  assert.equal(car.slipstream, solo.slipstream);
  assert.equal(car.slipstream, reversed.slipstream);
  assert.equal(far.slipstream, 0);
  car.y += 3;
  updateSlipstreams([car, lead], 1 / 60);
  updateSlipstreams([solo], 1 / 60);
  assert.equal(car.slipstream, 0);
  assert.equal(solo.slipstream, 0);
});

test("不同动力模型跟车后加速更快，前车不受影响，30 / 60 / 120 Hz 接近", () => {
  switchTrack("dragstrip");
  for (const cfg of AI_CONFIGS) {
    const gains = [];
    for (const hz of [30, 60, 120]) {
      const start = Math.min(70, cfg.perf.maxSpeed[0] * 0.7);
      const make = () => Object.assign(applyCarConfig(createCar(), cfg), { speed: start, throttlePress: 1 });
      const lead = make(), tail = make(), reference = make();
      lead.x += 20;
      lead.trackS += 20;
      const cars = [lead, tail];
      for (let i = 0; i < 4 * hz; i++) {
        updateSlipstreams(cars, 1 / hz);
        for (const car of cars) stepCar(car, 1 / hz, throttle, fx);
        stepCar(reference, 1 / hz, throttle, fx);
      }
      assert.equal(lead.speed, reference.speed);
      assert.ok(lead.x - tail.x > CAR_LENGTH);
      assert.ok(tail.x > reference.x);
      gains.push((tail.speed - reference.speed) * 3.6);
    }
    assert.ok(Math.min(...gains) > 1, cfg.shortName);
    assert.ok(Math.max(...gains) - Math.min(...gains) < 0.1, cfg.shortName);
  }
});

test("松油减阻但仍减速，制动、路面限制和车型极速保持不变", () => {
  for (const { perf } of AI_CONFIGS) {
    function step(slipstream, input, surf = 0, speed = 50) {
      const car = { perf, speed, slipstream };
      stepLongitudinal(car, 1 / 60, input, surf);
      return car.speed;
    }
    const coast = { up: false, brake: 0 };
    assert.ok(step(0, coast) < step(0.18, coast) && step(0.18, coast) < 50);
    for (const input of [{ ...throttle, brake: 2 }, { ...throttle, brakeAnalog: 0.3 }]) {
      assert.equal(step(0.18, input), step(0, input));
    }
    for (const surf of [1, 2, 3]) {
      assert.equal(step(0.18, throttle, surf), step(0, throttle, surf));
    }
    assert.equal(step(0.18, throttle, 0, perf.maxSpeed[0]), perf.maxSpeed[0]);
  }
});

test("琼海并排发车，混合车型和同队双车加速时不挤到中线连撞", () => {
  switchTrack("dragstrip");
  const teams = rosterForPlayer(AI_CONFIGS, "smooth-cruiser").flatMap(cfg => [cfg, secondSeatConfig(cfg)]);
  const effects = { ...fx, addContact: () => assert.fail("直线发车产生碰撞") };
  for (const grid of [AI_CONFIGS, teams]) {
    const cars = grid.map((cfg, i) => applyCarConfig(createCar(i), cfg));
    const inputs = cars.map(createAIInput);
    const dt = 1 / 60;
    for (let frame = 0; frame < 600; frame++) {
      updateSlipstreams(cars, dt);
      for (const [i, car] of cars.entries()) {
        driveAI(car, inputs[i], dt, cars);
        stepCar(car, dt, inputs[i], effects);
        assert.equal(car.surf, 0, car.shortName);
      }
      resolveCarCollisions(cars, effects);
    }
  }
});
