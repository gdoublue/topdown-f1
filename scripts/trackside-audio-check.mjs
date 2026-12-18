import test from "node:test";
import assert from "node:assert/strict";
import { FORMULA, SPORT_EV } from "../src/car/handling.js";
import { createPassHistory, createTracksideMixer, createTrafficMixer, followMic, measurePass } from "../src/game/tracksideAudio.js";

const station = { position: { x: 0, y: .55, z: 0 }, listener: { x: 0, y: 0, angle: 0 }, s: 800 };
const vehicle = (x, y) => ({ x, y, angle: Math.PI / 2, speed: 85, inUp: true, isRemote: true });

test("跟车收音按屏幕左右定位，同速并排和前后跟随不变调", () => {
  for (const angle of [0, Math.PI / 2, -2.97, 3.14]) {
    const focus = { ...vehicle(200, 100), angle };
    const mic = followMic(focus);
    const ca = Math.cos(angle), sa = Math.sin(angle);
    function rival(ahead, right, speed = focus.speed) {
      return { ...focus, speed, x: focus.x + ahead * ca - right * sa, y: focus.y + ahead * sa + right * ca };
    }
    const left = measurePass(rival(0, -3), mic);
    const right = measurePass(rival(0, 3), mic);
    assert.ok(left.pan < -.88 && right.pan > .88);
    assert.equal(left.doppler, 1);
    assert.equal(measurePass(rival(-24, 3), mic).doppler, 1);
    assert.equal(measurePass(rival(18, 0), mic).doppler, 1);
    const before = measurePass(rival(-11, 3, 102), mic);
    const after = measurePass(rival(11, 3, 102), mic);
    assert.ok(before.doppler > 1.05 && after.doppler < .97);
    assert.ok(before.pan > .45 && after.pan > .45 && before.level < right.level);
    assert.ok(before.delay > after.delay);
    assert.ok(measurePass(rival(12, 3, 60), mic).doppler > 1);
    assert.equal(measurePass(rival(74, 0), mic).level, 0);
    followMic(focus, { angle: angle + Math.PI / 2 }, mic);
    assert.ok(Math.abs(measurePass(rival(0, 3), mic).pan) < 1e-8);
    assert.ok(measurePass(rival(5, 0), mic).pan < -.85);
  }
});

test("进入座舱时旁车高频逐渐衰减，封闭车厢隔音更强，转速保持一致", () => {
  const focus = vehicle(0, 0), rival = vehicle(3, 0);
  const heard = cabin => measurePass(rival, followMic(focus, { cabin }));
  const outside = heard(0), midway = heard(.5), inside = heard(1);
  focus.perf = { chassis: "sportEV" };
  const closed = heard(1);
  assert.ok(outside.cutoff > midway.cutoff && midway.cutoff > inside.cutoff && inside.cutoff > closed.cutoff);
  assert.ok(outside.level > inside.level && inside.level > closed.level);
  assert.equal(outside.doppler, closed.doppler);
});

test("场边听到来车升调、离车降调，最近点横向经过时还原原音高", () => {
  const before = measurePass(vehicle(12, -85), station);
  const crossing = measurePass(vehicle(12, 0), station);
  const after = measurePass(vehicle(12, 85), station);
  assert.ok(before.doppler > 1.29 && after.doppler < .81);
  assert.equal(crossing.doppler, 1);
  assert.ok(before.pan < -.65 && after.pan > .65 && crossing.pan === 0);
  assert.ok(before.tail < .01 && after.tail > .99);
  assert.ok(crossing.level > 4 * before.level && crossing.cutoff > before.cutoff);
  assert.equal(measurePass(vehicle(0, 321), station).level, 0);
});

test("麦克风随机位朝向改变声像，打转取实际速度，空转不改变多普勒频移", () => {
  const car = vehicle(10, 50);
  const front = measurePass(car, station);
  const reverse = measurePass(car, { ...station, listener: { angle: Math.PI } });
  assert.ok(Math.abs(front.pan + reverse.pan) < 1e-6);
  assert.equal(front.doppler, reverse.doppler);
  car.speed = 0;
  car.wheelSlip = { fl: 0, fr: 0, rl: 20, rr: 20 };
  assert.equal(measurePass(car, station).doppler, 1);
  car.crash = { vx: 0, vy: -45, h: 1 };
  assert.ok(measurePass(car, station).doppler > 1);
});

test("转动云台立即改变当前声像，远处油门声仍保留传播延迟", () => {
  const field = { ...station, listener: { ...station.listener } };
  const sample = createPassHistory(field, FORMULA);
  const car = vehicle(0, 150);
  const first = sample(car, 0);
  const pitch = first.doppler;
  assert.ok(first.pan > .6);
  field.listener.angle = Math.PI;
  car.inUp = false;
  const rotated = sample(car, 1 / 60);
  assert.ok(rotated.pan < -.6);
  assert.equal(rotated.doppler, pitch);
  assert.equal(rotated.load, 1);
});

test("油门变化按声波到达时刻生效，长时间高帧率运行不覆盖未播放状态", () => {
  for (const hz of [30, 60, 144, 240]) {
    const sample = createPassHistory(station, FORMULA);
    const car = { ...vehicle(274.4, 0), speed: 0 };
    for (let i = 0; i < 10 * hz; i++) {
      const t = i / hz;
      car.inUp = t % 2 < 1;
      const s = sample(car, t);
      if (t < 1 || (t - .8) % 1 < .07 || (t - .8) % 1 > .95) continue;
      assert.equal(s.load, Number((t - .8) % 2 < 1), String(hz) + " Hz at " + t);
    }
    const fresh = createPassHistory(station, SPORT_EV);
    assert.equal(fresh(car, 0).load, 0);
  }
});

// 只模拟节点生命周期，检查车群交错时不会按渲染帧反复创建循环声源。
function audioFixture(focus) {
  const param = { setTargetAtTime() {}, setValueAtTime() {} };
  const sources = [];
  function node() {
    return { gain: param, frequency: param, Q: param, pan: param, playbackRate: param,
      delayTime: param, connect(next) { return next; }, start() { sources.push(this); },
      stop() { assert.ok(!this.stopped); this.stopped = true; } };
  }
  const ctx = { currentTime: 0, createGain: node, createBiquadFilter: node, createStereoPanner: node,
    createDelay: node, createBufferSource: node, createOscillator: node };
  const sample = { duration: 1 };
  const samples = { noise: sample, exhaust: sample, mechanical: sample };
  const mixer = focus ? createTrafficMixer(ctx, node(), samples, focus)
    : createTracksideMixer(ctx, node(), samples, station);
  return { sources, mixer };
}

test("跟车排除自身、退赛和隐藏车辆，最多四辆对手，切视角复用声源", () => {
  const focus = vehicle(0, 0);
  const { mixer, sources } = audioFixture(focus);
  const ignored = [focus, { ...vehicle(1, 0), retired: true }, { ...vehicle(-1, 0), ghostHidden: true }, vehicle(0, 72)];
  assert.equal(mixer.update(ignored, 1 / 60), 0);
  assert.equal(sources.length, 0);
  const pack = [vehicle(0, 22), vehicle(0, 21), vehicle(3, 0), vehicle(-3, 0), vehicle(0, -7)];
  const cars = [...ignored, ...pack];
  const original = cars.slice();
  assert.equal(mixer.update(cars, 1 / 60), 1);
  assert.equal(mixer.size, 4);
  const n = sources.length;
  for (let i = 0; i < 120; i++) {
    pack[0].y = i % 2 ? 20 : 22;
    mixer.update(cars, 1 / 60, { angle: i / 120, cabin: i / 120 });
  }
  assert.deepEqual(cars, original);
  assert.equal(sources.length, n);
  assert.equal(mixer.listener.angle, 119 / 120);
  pack[0].y = 4;
  mixer.update(cars, 1 / 60);
  assert.equal(mixer.size, 4);
  assert.ok(sources.length > n && sources.some(s => s.stopped));
  focus.x = 110;
  assert.equal(mixer.update(cars, 1 / 60), 0);
  assert.equal(mixer.size, 0);
  mixer.stop();
  assert.ok(sources.every(s => s.stopped));
});

test("车群最多六个独立声源，排序不影响原阵容，离场或暂停时关闭全部循环", () => {
  const { mixer, sources } = audioFixture();
  const cars = Array.from({ length: 12 }, (_, i) => vehicle(15, i * 15));
  const original = cars.slice();
  mixer.update(cars, 1 / 60);
  assert.equal(mixer.size, 6);
  assert.deepEqual(cars, original);
  const active = sources.length;
  for (let i = 0; i < 100; i++) {
    cars[0].y = i % 2 ? 6 : 20;
    mixer.update(cars, 1 / 60);
  }
  assert.equal(sources.length, active);
  cars[0].ghostHidden = true;
  cars[1].retired = true;
  mixer.update(cars.slice(0, 3), 1 / 60);
  assert.equal(mixer.size, 1);
  mixer.update([vehicle(500, 0)], 1 / 60);
  assert.equal(mixer.size, 0);
  mixer.update(cars, 1 / 60);
  mixer.stop();
  assert.ok(sources.every(s => s.stopped));
});
