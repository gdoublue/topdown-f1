// node --test scripts/training-check.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { AI_CONFIGS } from "../src/game/carConfigs.js";
import { createCar } from "../src/car/physics.js";
import { sample, astraPlan } from "../src/game/astraLine.js";
import { trainingCue } from "../src/game/training.js";
import { initCarRaceState, updateCarLap } from "../src/game/race.js";
import { N, switchTrack, LAP_LENGTH, roadAt } from "../src/track/geometry.js";
import { TRACKS } from "../src/track/tracks.js";
import { createTrainingLine } from "../src/render3d/trainingLine.js";

function trainee(config = AI_CONFIGS[0]) {
  return Object.assign(createCar(0), { training: true, perf: config.perf });
}

test("各赛道各车型的箭头沿 Astra 走线跨圈，贴合路面高度和横坡", () => {
  const { mesh, update } = createTrainingLine();
  for (const track of TRACKS) {
    switchTrack(track.id);
    for (const config of AI_CONFIGS) {
      const car = trainee(config);
      car.trackS = track.linear ? 0 : LAP_LENGTH - 15;
      update(car, 1 / 60);
      assert.ok(mesh.visible && mesh.count > 20);
      const plan = astraPlan(car);
      const step = LAP_LENGTH / Math.round(LAP_LENGTH / 6);
      for (let i = 0; i < mesh.count; i++) {
        const s = (Math.floor(car.trackS / step) + 30 - i) * step;
        const p = sample(plan, s), road = roadAt(s);
        const [x, y, z] = mesh.instanceMatrix.array.subarray(16 * i + 12, 16 * i + 15);
        assert.ok(Math.hypot(x - p.x, z - p.y, y - road.y - road.bank * p.lat) < .002);
        assert.ok(p.limit > 0 && Number.isFinite(p.limit));
      }
    }
  }
});

test("入弯预警、超速全红、减速恢复，离开教学隐藏箭头", () => {
  switchTrack("shanghai");
  const car = trainee();
  const { mesh, update } = createTrainingLine();
  const cue = mesh.geometry.getAttribute("cue");
  car.trackS = 670;
  const { limit } = trainingCue(car);
  for (const [speed, state, color] of [[limit - 3, "lift", 1], [limit + 1, "brake", 2], [0, "follow", 0]]) {
    car.speed = speed;
    assert.equal(trainingCue(car).state, state);
    update(car, 1 / 60);
    assert.equal(cue.getY(mesh.count - 1), color);
    if (state !== "lift") {
      for (let i = 0; i < mesh.count; i++) assert.equal(cue.getY(i), color);
    }
  }
  car.training = false;
  update(car, 1 / 60);
  assert.equal(mesh.visible, false);
});

test("座舱让出近处路面，切回追尾视角恢复箭头，保留超速提示", () => {
  switchTrack("dragstrip");
  const car = trainee();
  car.trackS = 0;
  car.speed = astraPlan(car).top + 1;
  const { mesh, update } = createTrainingLine();
  const cue = mesh.geometry.getAttribute("cue");
  const step = LAP_LENGTH / Math.round(LAP_LENGTH / 6);
  assert.equal(mesh.geometry.index.count, 6); // 只绘制箭头平面
  for (const blend of [0, .5, 1, 0]) {
    update(car, .016, blend);
    assert.equal(mesh.material.uniforms.cockpit.value, blend);
    const last = mesh.count - 1;
    const distance = mesh.instanceMatrix.array[16 * last + 12] - sample(astraPlan(car), 0).x;
    assert.ok(Math.abs(distance - step * (blend === 1 ? 2 : 1)) < .01);
    assert.equal(cue.getY(last), 2);
    if (blend === 1) {
      assert.ok(cue.getX(last) < cue.getX(last - 1));
      assert.ok(cue.getX(last - 1) < .8);
    }
  }
});

test("教学持续计圈，普通比赛照常结算，直线教学不越过终点", () => {
  switchTrack("monza");
  const race = { state: "racing" };
  const car = trainee();
  initCarRaceState(car, 0);
  const cross = () => {
    Object.assign(car, { idx: N - 1, nearIdx: 1, half: true });
    return updateCarLap(car, car.lap * 90000, race);
  };
  for (let i = 0; i < 6; i++) assert.equal(cross(), "lap");
  assert.equal(car.best, 90000);
  car.training = false;
  assert.equal(cross(), "finish");

  switchTrack("dragstrip");
  const sprint = trainee();
  const { mesh, update } = createTrainingLine();
  sprint.trackS = LAP_LENGTH - 16;
  update(sprint, .01);
  assert.equal(mesh.count, 2);
  sprint.trackS = LAP_LENGTH;
  assert.equal(updateCarLap(sprint, 90000, race), "finish");
  update(sprint, .01);
  assert.equal(mesh.visible, false);
});
