// node --test scripts/slipstream-check.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { CAR_LENGTH, createCar, resolveCarCollisions, stepCar, stepLongitudinal } from "../src/car/physics.js";
import { updateSlipstreams } from "../src/car/slipstream.js";
import { AI_CONFIGS, applyCarConfig, createAIInput, driveAI, rosterForPlayer, secondSeatConfig } from "../src/game/ai.js";
import { switchTrack, LAP_LENGTH } from "../src/track/geometry.js";
import { BUILTIN_DRIVERS } from "../src/ui/autopilot.js";
import { compileSandbox } from "./lib/algo-harness.mjs";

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
      // 板车较快触及电子限速，在加速段比较尾流收益。
      const seconds = cfg.perf.chassis === "kart" ? 1 : 4;
      for (let i = 0; i < seconds * hz; i++) {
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

test("方程式在平路按减阻强度达到稳定极速，电车和越野车仍受限速约束", () => {
  function terminal(perf, slipstream, hz) {
    const car = { perf, speed: perf.maxSpeed[0] * 0.8, throttlePress: 1, slipstream };
    for (let i = 0; i < 40 * hz; i++) stepLongitudinal(car, 1 / hz, throttle, 0);
    assert.ok(Math.abs(car.accel) < 0.001);
    return car.speed * 3.6;
  }
  const ferrari = AI_CONFIGS.find(c => c.id === "apex-hunter").perf;
  for (const hz of [30, 60, 120]) {
    const medium = terminal(ferrari, 0.09, hz), strong = terminal(ferrari, 0.18, hz);
    assert.ok(medium >= 368 && medium <= 372, medium);
    assert.ok(strong >= 375 && strong <= 380, strong);
  }
  for (const { perf, shortName } of AI_CONFIGS) {
    const top = perf.maxSpeed[0] * 3.6;
    if (perf.powerKW != null) {
      assert.equal(terminal(perf, 0.18, 60), top, shortName);
    } else {
      assert.ok(Math.abs(terminal(perf, 0, 60) - top) < 0.01, shortName);
      assert.ok(terminal(perf, 0.18, 60) > top + 15, shortName);
    }
  }
});

test("同款车在标称极速仍能追近，抽头后靠速度差完成超车并逐步回落", () => {
  switchTrack("dragstrip");
  const cfg = AI_CONFIGS.find(c => c.id === "apex-hunter");
  const make = () => Object.assign(applyCarConfig(createCar(), cfg), { speed: 100, throttlePress: 1 });
  const lead = make(), car = make(), dt = 1 / 60;
  lead.x += 20 + CAR_LENGTH;
  lead.trackS += 20 + CAR_LENGTH;
  const cars = [car, lead];
  const effects = { ...fx, addContact: () => assert.fail("抽头超车发生碰撞") };
  function tick(steer = 0) {
    updateSlipstreams(cars, dt);
    stepCar(car, dt, { ...throttle, manual: true, steer }, fx);
    stepCar(lead, dt, throttle, fx);
    resolveCarCollisions(cars, effects);
  }
  for (let i = 0; i < 7 * 60; i++) tick();
  assert.equal(lead.speed, 100);
  assert.ok(car.speed > 102 && lead.x - car.x > CAR_LENGTH);
  // 连续打舵半秒，再反打半秒。全程由物理积分推进两车的位置和速度。
  for (let i = 0; i < 60; i++) tick(i < 30 ? 0.27 : -0.27);
  assert.equal(car.slipstream, 0);
  assert.ok(car.speed > 102 && car.x < lead.x);
  const exit = car.speed;
  for (let i = 0; i < 12 * 60; i++) tick();
  assert.ok(car.x > lead.x + CAR_LENGTH);
  assert.ok(car.speed > 100 && car.speed < exit - 1);
  for (let i = 0; i < 1800; i++) tick();
  assert.ok(Math.abs(car.speed - 100) < 0.01);
});

test("直道超过标称极速时所有内置车手继续给油，抽头后也不主动刹回", () => {
  switchTrack("dragstrip");
  for (const [id, { fn }] of Object.entries(BUILTIN_DRIVERS)) {
    const car = applyCarConfig(createCar(), AI_CONFIGS[0]), out = createAIInput();
    car.driver = fn;
    car.speed = car.perf.maxSpeed[0] + 3;
    car.throttlePress = 1;
    for (const reduction of [0.16, 0]) {
      car.slipstream = reduction;
      driveAI(car, out, 1 / 60, [car]);
      assert.ok(out.up && !out.brake && !out.brakeAnalog, id);
    }
  }
});

test("调校后平衡点随标称极速变化，脚本预测和实际油门、减阻响应一致", () => {
  const predict = compileSandbox(`function driver(car, out) {
    out.a = driveAccel(car.perf, car.speed, car.slipstream, car.throttlePress);
  }`);
  const perf = { maxSpeed: [110, 90, 33.6] };
  function accel(speed, slipstream, throttlePress = 1) {
    const car = { speed, perf, slipstream, throttlePress }, out = {};
    predict(car, out);
    stepLongitudinal(car, 1 / 60, { ...throttle, throttle: throttlePress }, 0);
    assert.ok(Math.abs(car.accel - out.a) < 1e-8);
    return car.accel;
  }
  assert.ok(accel(100, 0) > 0);
  assert.ok(Math.abs(accel(110, 0)) < 1e-8);
  assert.ok(accel(110, 0.18, 0.5) < 0);
  assert.ok(accel(112, 0.18) > 0);
  assert.ok(accel(112, 0) < 0 && accel(112, 0) > -1);
});

test("松油减阻，尾流只削弱方程式制动，路肩限速而入草保留惯性", () => {
  for (const { perf } of AI_CONFIGS) {
    function step(slipstream, input, surf = 0, speed = 50) {
      const car = { perf, speed, slipstream };
      stepLongitudinal(car, 1 / 60, input, surf);
      return car.speed;
    }
    const coast = { up: false, brake: 0 };
    assert.ok(step(0, coast) < step(0.18, coast) && step(0.18, coast) < 50);
    for (const input of [{ ...throttle, brake: 2 }, { ...throttle, brakeAnalog: 0.3 }]) {
      if (perf.chassis) assert.equal(step(0.18, input), step(0, input));
      else assert.ok(step(0, input) < step(0.18, input) && step(0.18, input) < 50);
    }
    for (const surf of [1, 2, 3]) {
      assert.equal(step(0.18, throttle, surf), step(0, throttle, surf));
    }
    assert.equal(step(0.18, throttle, 1, perf.maxSpeed[1] + 1), perf.maxSpeed[1]);
    const entry = Math.min(80, perf.maxSpeed[0]);
    assert.ok(Math.abs(step(0.18, throttle, 2, entry) - entry) < 0.35);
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
