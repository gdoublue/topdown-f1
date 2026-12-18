// node --test scripts/astra-v2-check.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CAR_LENGTH, createCar, resolveCarCollisions, stepCar } from "../src/car/physics.js";
import { updateSlipstreams } from "../src/car/slipstream.js";
import { PHYS } from "../src/config.js";
import { AI_CONFIGS, applyCarConfig, createAIInput, driveAI } from "../src/game/ai.js";
import { astraDriver } from "../src/game/astraDriver.js";
import { astraDriverV2 } from "../src/game/astraDriverV2.js";
import { astraPlan, sample } from "../src/game/astraLine.js";
import { drainDriverViolations } from "../src/game/driverSandbox.js";
import { botConfig, defaultBot, validBot } from "../src/game/startingGrid.js";
import { switchTrack } from "../src/track/geometry.js";
import { BUILTIN_DRIVERS, compileAutopilotSource, getSelectedAlgorithm } from "../src/ui/autopilot.js";
import { compileSandbox, loadAlgo, runSolo } from "./lib/algo-harness.mjs";

const fx = {
  addSkid() {}, addDust() {},
  addContact() { assert.fail("超车发生碰撞"); },
};

function straight(offset = 3, gap = 20) {
  switchTrack("dragstrip");
  const car = applyCarConfig(createCar(), AI_CONFIGS[0]);
  car.driver = astraDriverV2;
  car.speed = car.perf.maxSpeed[0];
  car.throttlePress = 1;
  const lead = { ...car, x: car.x + gap + CAR_LENGTH, trackS: car.trackS + gap + CAR_LENGTH, y: car.y + offset };
  return { car, lead, cars: [car, lead], out: createAIInput() };
}

test("玩家与电脑可选 astraDriverV2，保留原版和默认车手", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const menu = html.match(/<select id="autopilotAlgoSelect"[^>]*>([\s\S]*?)<\/select>/)[1];
  assert.equal(getSelectedAlgorithm(), "zenithDriver");
  assert.equal(defaultBot(0).driverId, "zenithDriver");
  for (const [driverId, fn] of Object.entries({ astraDriver, astraDriverV2 })) {
    assert.ok(menu.includes(`value="${driverId}"`));
    assert.equal(loadAlgo(driverId).fn, fn);
    assert.equal(compileAutopilotSource(`const driver = ${driverId};`), fn);
    const bot = { carId: "mercedes-w15", driverId };
    assert.ok(validBot(bot));
    assert.equal(botConfig([bot], 0).driver, fn);
  }
});

test("玩家编辑器和模拟台架运行 V2 模板时输出与内置入口一致", () => {
  switchTrack("dragstrip");
  const cfg = botConfig([{ carId: "mercedes-w15", driverId: "astraDriverV2" }], 0);
  const { template } = BUILTIN_DRIVERS.astraDriverV2;
  function run(driver) {
    const car = applyCarConfig(createCar(), cfg);
    car.driver = driver;
    car.speed = 60;
    car.slipstream = 0.1;
    const lead = { ...car, x: car.x + 22, trackS: car.trackS + 22, speed: 52 };
    const out = createAIInput();
    driveAI(car, out, 1 / 60, [car, lead]);
    return out;
  }
  const expected = run(astraDriverV2);
  assert.deepEqual(run(compileAutopilotSource(template)), expected);
  assert.deepEqual(run(compileSandbox(template)), expected);
});

test("同款车已达极速，从尾流带外主动跟吸、抽头并整车超越", () => {
  for (const hz of [30, 60, 120]) {
    const { car, lead, cars, out } = straight(hz === 30 ? -3 : 3);
    const dt = 1 / hz;
    let peak = 0, tow = 0;
    for (let i = 0; i < 23 * hz; i++) {
      updateSlipstreams(cars, dt);
      if (!i) assert.equal(car.slipstream, 0);
      driveAI(car, out, dt, cars);
      stepCar(car, dt, out, fx);
      stepCar(lead, dt, { up: true, throttle: 1, brake: 0, steer: 0 }, fx);
      resolveCarCollisions(cars, fx);
      peak = Math.max(peak, car.speed);
      tow = Math.max(tow, car.slipstream);
      assert.equal(car.grassFraction, 0);
      assert.equal(out.brakeAnalog, 0);
    }
    assert.ok(tow > 0.15 && peak > lead.speed + 3);
    assert.equal(car.slipstream, 0);
    assert.ok(car.trackS > lead.trackS + CAR_LENGTH && car.speed < peak, hz + " Hz");
  }
  assert.deepEqual(drainDriverViolations(), []);
});

test("虚影、进站车和低附着路面上的车不作为尾流目标", () => {
  for (const flags of [{ ghostHidden: true }, { netAge: 121 }, { pit: true }, { surf: 2 }, { finished: true }]) {
    const { car, lead, cars, out } = straight();
    Object.assign(lead, flags);
    driveAI(car, out, 1 / 60, cars);
    assert.ok(Math.abs(out.steer) < 1e-6);
  }
});

test("追上慢车时一侧被占，向空侧抽头并保留车宽", () => {
  const { car, lead, cars, out } = straight(0, 19);
  car.speed = 72;
  lead.speed = 54;
  const side = { ...car, y: car.y - 2.8 };
  cars.push(side);
  const dt = 1 / 60;
  for (let i = 0; i < 135; i++) {
    updateSlipstreams(cars, dt);
    driveAI(car, out, dt, cars);
    stepCar(car, dt, out, fx);
    stepCar(lead, dt, { up: true, throttle: 0.2, steer: 0, brake: 0 }, fx);
    stepCar(side, dt, { up: true, throttle: 1, steer: 0, brake: 0 }, fx);
    resolveCarCollisions(cars, fx);
    assert.equal(car.grassFraction, 0);
  }
  assert.ok(car.trackS > lead.trackS + CAR_LENGTH);
});

test("尾流中前车突然急刹，下一物理步立即制动", () => {
  const { car, lead, cars, out } = straight(0, 6);
  car.slipstream = 0.16;
  driveAI(car, out, 1 / 60, cars);
  assert.equal(out.throttle, 1);
  Object.assign(lead, { speed: 62, braking: true, inBrake: 2, accel: -39 });
  driveAI(car, out, 1 / 60, cars);
  assert.equal(out.throttle, 0);
  assert.equal(out.brakeAnalog, 1);
});

test("重刹区根据实时尾流提前减速，直道极速和最慢弯心的限速不变", () => {
  switchTrack("monza");
  const car = applyCarConfig(createCar(), AI_CONFIGS[0]);
  const plan = astraPlan(car, true);
  assert.equal(Math.max(...plan.wakeV2), plan.top ** 2);
  assert.equal(Math.min(...plan.wakeV2), Math.min(...plan.v2));
  let reduction = 0;
  for (let s = 0; s < plan.line.n * plan.line.ds; s += 3) {
    const clean = sample(plan, s);
    const tow = sample(plan, s, {}, PHYS.maxSlipstream);
    assert.ok(tow.limit <= clean.limit + 1e-6);
    const partial = sample(plan, s, {}, PHYS.maxSlipstream / 2);
    assert.ok(partial.limit >= tow.limit - 1e-6 && partial.limit <= clean.limit + 1e-6);
    if (clean.accel < -10) reduction = Math.max(reduction, clean.limit - tow.limit);
  }
  assert.ok(reduction > 2);
});

test("五款方程式赛车单跑，换赛道和步长后能完赛且四轮均不压草", () => {
  const algo = loadAlgo("astraDriverV2");
  for (const [trackId, carId, hz] of [
    ["shanghai", "apex-hunter", 30], ["monza", "vector-pursuit", 60],
    ["silverstone", "classic-baseline", 120], ["spa", "mercedes-w15", 60],
    ["redbullring", "AiMotor", 30],
  ]) {
    let grass = 0;
    const r = runSolo({ algo, trackId, carId, laps: 1, dt: 1 / hz,
      onStep({ car }) { if (car.grassFraction > 0) grass++; },
    });
    assert.ok(r.finished && !r.errors && !r.violations, trackId + " " + r.firstError);
    assert.equal(grass, 0, trackId);
  }
});
