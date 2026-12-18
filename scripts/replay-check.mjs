import test from "node:test";
import assert from "node:assert/strict";
import { createRecorder } from "../src/replay/recorder.js";
import { CHUNK, HZ, STRIDE, selectReplay } from "../src/replay/timeline.js";
import { encodeReplay, decodeReplay } from "../src/replay/format.js";
import { makeSampler } from "../src/replay/playback.js";
import { Room } from "../server/core/room.js";
import { GRID_CAPACITY } from "../src/config.js";
import { createPrixGrid, botConfig } from "../src/game/startingGrid.js";
import { AI_CONFIGS } from "../src/game/ai.js";
import { rankCars } from "../src/game/hud.js";
import { createTrackside } from "../src/replay/trackside.js";
import {
  CAMERA_MODES, SPECTATOR_CAMERAS, TRACKSIDE_MODE, currentCameraMode, setCameraModeById,
} from "../src/render3d/cameraModes.js";
import { TRACKS } from "../src/track/tracks.js";
import { switchTrack, currentTrackId, LAP_LENGTH, isLinear } from "../src/track/geometry.js";
import {
  init3DCamera, update3DCamera, setLookLeft, resetLookDirection, getFirstPersonBlend,
} from "../src/render3d/camera3d.js";
import { PerspectiveCamera, Vector3 } from "three";

const car = (isPlayer, id = "apex-hunter") => ({
  id, isPlayer, number: isPlayer ? "16" : "1", nickname: isPlayer ? "一号" : "对手",
  x: 0, y: isPlayer ? 10 : 13, speed: 30, raceDist: 0, angle: 0, lap: 1,
  sessionId: "should-never-be-saved", driver: () => { throw Error("unused"); },
});

test("30、60、144 Hz 物理步长均落到同一条 60 Hz 时间轴，跨块可直接定位", () => {
  for (const fps of [30, 60, 144]) {
    const c = car(true), r = createRecorder([c], "shanghai", 3);
    for (let i = 0; i <= fps * 10; i++) {
      c.x = c.raceDist = 30 * i / fps;
      r.sample(1 / fps);
    }
    const data = r.finish();
    assert.equal(data.meta.frames, 601);
    assert.equal(data.blocks.length, 3);
    assert.equal(data.blocks[0].length, CHUNK * STRIDE);
    const out = [{}], sample = makeSampler(data);
    for (const f of [600, 299.5, 301, 0, 5.5]) {
      sample(out, f);
      assert.ok(Math.abs(out[0].x - f * .5) < .011);
    }
    assert.equal(c.x, 300);
  }
});

test("跨越 ±π 走短弧，翻滚、离场和灯光输入可恢复，文件不带会话或算法", async () => {
  const c = car(true), r = createRecorder([c], "spa", 2);
  c.angle = 3.13;
  c.inUp = true;
  c.inSteer = .5;
  c.inBrake = 2;
  c.crash = { vx: 0, vy: 30, roll: -2, h: 1.25 };
  r.sample(0);
  c.angle = -3.13;
  r.sample(1 / 30);
  c.crash = null;
  c.retired = true;
  r.sample(1 / 60);
  for (const zip of [true, false]) {
    const encoded = await encodeReplay(r.finish(), zip);
    assert.ok(!new TextDecoder().decode(encoded).includes(c.sessionId));
    const data = await decodeReplay(encoded.buffer);
    const sample = makeSampler(data), out = [{}];
    sample(out, 1);
    const q = out[0];
    assert.ok(Math.abs(q.angle) > 3.14);
    assert.ok(Math.abs(q.inSteer - .5) < .01);
    assert.ok(q.inUp && q.braking && q.inBrake === 2);
    assert.equal(q.crash.h, 1.25);
    assert.equal(q.crash.roll, -2);
    assert.ok(Math.abs(q.crash.vy - c.speed) < .01);
    sample(out, 3);
    assert.ok(q.ghostHidden && !q.crash);
    await assert.rejects(decodeReplay(encoded.slice(0, -1).buffer));
    encoded[encoded.length - 1] ^= 1;
    await assert.rejects(decodeReplay(encoded.buffer));
  }
});

function passes(change = () => {}) {
  const cars = [car(false, "vector-pursuit"), car(true)];
  change(cars, -1);
  const r = createRecorder(cars, "monza", 1);
  for (let i = 0; i <= 65 * HZ; i++) {
    const t = i / HZ, [other, me] = cars;
    me.x = me.raceDist = t * 30;
    const nearest = t < 17 ? 14 : t < 30 ? 21 : 51;
    other.x = other.raceDist = me.x - Math.max(-10, Math.min(10, (t - nearest) * 6));
    change(cars, i);
    r.sample(1 / HZ);
  }
  return r.finish();
}

test("只标记本车超车，忽略套圈、退赛、失联、进站、反向、远处和短时位置抖动", () => {
  const data = passes();
  assert.deepEqual(data.meta.events.map(e => e.frame), [14, 21, 51].map(t => t * HZ));
  assert.ok(data.meta.events.every(e => e.other === 0));
  for (const fn of [
    ([c]) => c.raceDist -= 5400,
    ([c]) => c.retired = true,
    ([c]) => c.netAge = 500,
    ([, c]) => c.pit = {},
    ([c]) => c.angle = 3.14,
    ([c]) => c.y = 35,
    ([, c]) => c.isPlayer = false,
    ([c, me], i) => { c.x = c.raceDist = me.x + (i % HZ < 55 ? 3 : -3); },
  ]) assert.equal(passes(fn).meta.events.length, 0);
});

test("高光精确保留前后 10 秒，合并重叠，跳切不插值，不改变原始比赛", async () => {
  const data = passes();
  const single = selectReplay(data, "1");
  assert.equal(single.meta.frames, 20 * HZ + 1);
  assert.deepEqual(single.meta.events, [{ frame: 10 * HZ, original: 21 * HZ, other: 0 }]);
  const montage = selectReplay(data, "passes");
  assert.equal(montage.meta.frames, 47 * HZ + 2);
  assert.deepEqual(montage.meta.cuts, [27 * HZ + 1]);
  const bytes = await encodeReplay(montage);
  const back = await decodeReplay(bytes.buffer);
  const output = [{}, {}], sample = makeSampler(back);
  for (const [frame, seconds] of [[0, 4], [27 * HZ + .9, 31], [27 * HZ + 1, 41], [back.meta.frames - 1, 61]]) {
    sample(output, frame);
    assert.equal(output[1].x, seconds * 30);
  }
  assert.equal(selectReplay(data, "full"), data);
  assert.equal(data.meta.frames, 65 * HZ + 1);
  assert.deepEqual(data.meta.cuts, []);
  data.meta.events = [{ frame: HZ, other: 0 }, { frame: 64 * HZ, other: 0 }];
  assert.equal(selectReplay(data, "0").meta.frames, 11 * HZ + 1);
  assert.equal(selectReplay(data, "1").meta.frames, 11 * HZ + 1);
});

test("大奖赛 10 车和满发车表均可保存、导入，冲线时保留最后不足一帧的姿态", async () => {
  for (const [id, count] of [["apex-hunter", 10], ["trail-rig", GRID_CAPACITY]]) {
    const { aiSlots, playerPos } = createPrixGrid(id);
    const grid = [];
    aiSlots.forEach((bot, i) => {
      const mine = i === playerPos;
      if (!mine && !bot) return;
      const cfg = mine ? AI_CONFIGS.find(c => c.id === id) : botConfig(aiSlots, i);
      grid.push({ ...car(mine), ...cfg, nickname: "", x: -12 - i * 8 });
    });
    assert.equal(grid.length, count);
    const player = grid.findIndex(c => c.isPlayer);
    grid[player].number = "38";
    const rec = createRecorder(grid, "shanghai", 1);
    rec.sample(0);
    for (let i = 0; i < 150; i++) rec.sample(1 / 30);
    grid[player].finished = true;
    grid[player].x = 17.25;
    rec.sample(1 / 144, true);
    const file = await encodeReplay(rec.finish());
    const data = await decodeReplay(file.buffer);
    assert.equal(data.meta.frames, 302);
    assert.equal(data.meta.player, player);
    assert.equal(data.meta.cars[player].number, "38");
    assert.equal(data.meta.cars[player].name, grid[player].team);
    assert.deepEqual(data.meta.cars.map(c => c.id), grid.map(c => c.id));
    const out = grid.map(() => ({}));
    makeSampler(data)(out, data.meta.frames - 1);
    assert.equal(out[player].x, 17.25);
    assert.ok(out[player].finished);
  }
  const tooMany = Array.from({ length: GRID_CAPACITY + 1 }, () => car(false));
  const rec = createRecorder(tooMany, "shanghai", 1);
  rec.sample(0);
  rec.sample(1 / HZ);
  await assert.rejects(encodeReplay(rec.finish()));
});

test("计时塔按播放时刻恢复名次和最快圈，反向跳转不泄露完赛成绩，同帧冲线按用时排序", async () => {
  const cars = [car(true), car(false), car(false)], rec = createRecorder(cars, "shanghai", 2);
  for (let frame = 0; frame <= 600; frame++) {
    cars[0].raceDist = frame;
    cars[1].raceDist = frame / 2 + 100;
    cars[2].raceDist = frame + 10;
    if (frame === 250) Object.assign(cars[2], { retired: true, finished: true, total: 9999999 });
    if (frame === 300) Object.assign(cars[0], { best: 5000, lap: 2 });
    if (frame === 596) {
      Object.assign(cars[0], { finished: true, total: 9933, best: 4933 });
      Object.assign(cars[1], { finished: true, total: 9929, best: 4929 });
    }
    rec.sample(1 / HZ);
  }
  const data = await decodeReplay((await encodeReplay(rec.finish())).buffer);
  const sample = makeSampler(data), out = [{}, {}, {}];
  const order = frame => {
    sample(out, frame);
    return rankCars(out).map(row => row.originalIdx);
  };
  assert.deepEqual(order(600), [1, 0, 2]);
  assert.equal(out[0].best, 4933);
  assert.equal(out[1].total, 9929);
  assert.deepEqual(order(301), [0, 1, 2]);
  assert.equal(out[0].best, 5000);
  assert.equal(out[1].total, null);
  assert.ok(out[2].retired);
  assert.deepEqual(order(0), [1, 2, 0]);
  assert.equal(out[0].best, null);
  assert.ok(!out[2].retired);
  data.meta.cars[1].bests = [[300, 5000], [210, 5020]];
  await assert.rejects(encodeReplay(data));
});

test("旧 GPR2 依首次冲线排序，新高光段首继承被剪掉的最快圈", async () => {
  const data = passes(([other, me], frame) => {
    if (frame === 90) me.best = 1550;
    if (frame === 320) me.best = 1480;
    if (frame === 33 * HZ) me.best = 1420;
    if (frame === 37 * HZ) me.best = 1410;
    if (frame === 56 * HZ) me.finished = true;
    if (frame === 62 * HZ) other.finished = true;
  });
  const montage = selectReplay(data, "passes");
  const out = [{}, {}], sample = makeSampler(await decodeReplay((await encodeReplay(montage)).buffer));
  const cut = montage.meta.cuts[0];
  for (const [f, expected] of [[cut, 1410], [cut - .1, 1480], [0, 1550]]) {
    sample(out, f);
    assert.equal(out[1].best, expected);
  }
  for (const record of data.meta.cars) delete record.bests;
  const legacy = makeSampler(await decodeReplay((await encodeReplay(data, false)).buffer));
  legacy(out, data.meta.frames - 1);
  assert.equal(rankCars(out)[0].originalIdx, 1);
  assert.equal(out[1].finishFrame, 56 * HZ);
  legacy(out, 3);
  assert.equal(out[1].finishFrame, null);
  assert.equal(out[1].best, null);
});

test("观赛和回放共用场边入口，驾驶视角与上一次跟车选择保持独立", () => {
  const saved = currentCameraMode();
  try {
    assert.deepEqual(SPECTATOR_CAMERAS, [...CAMERA_MODES, TRACKSIDE_MODE]);
    assert.equal(SPECTATOR_CAMERAS.filter(m => m.id === "trackside").length, 1);
    for (const mode of CAMERA_MODES) {
      setCameraModeById(mode.id);
      setCameraModeById(TRACKSIDE_MODE.id);
      assert.equal(currentCameraMode(), mode);
    }
  } finally {
    setCameraModeById(saved.id);
  }
});

test("七条赛道的固定机位不随车移动、转头、变焦或自动切换，拖回同一机位仍是原构图", () => {
  const saved = currentTrackId;
  try {
    for (const track of TRACKS) {
      switchTrack(track.id);
      const stations = createTrackside();
      assert.ok(stations.length >= 10);
      assert.equal(stations[0].s, 0);
      assert.ok(stations.every((s, i) => s.s <= LAP_LENGTH && (!i || s.s > stations[i - 1].s)));
      if (isLinear) assert.equal(stations.at(-1).s, LAP_LENGTH);
      const cam = new PerspectiveCamera(60, 1.8, .08, 8000);
      init3DCamera(cam);
      const snapshot = () => [...cam.position, ...cam.quaternion, cam.fov, cam.near, ...cam.projectionMatrix.elements];
      for (const aspect of [1.8, .46]) {
        cam.aspect = aspect;
        cam.updateProjectionMatrix();
        for (const station of stations) {
          update3DCamera(null, 0, 0, null, station);
          cam.updateMatrixWorld();
          const base = snapshot();
          assert.ok(base.every(Number.isFinite));
          assert.ok(cam.fov > 5 && cam.fov < 120);
          const { x, y, roadY } = station.target;
          assert.equal(station.listener.x, cam.position.x);
          assert.equal(station.listener.y, cam.position.z);
          assert.equal(station.listener.angle, Math.atan2(y - cam.position.z, x - cam.position.x));
          const projected = new Vector3(x, roadY + .7, y).project(cam);
          assert.ok(Math.hypot(projected.x, projected.y) < 1e-6 && Math.abs(projected.z) < 1);
          setLookLeft(true);
          for (const s of [0, LAP_LENGTH - 1, 42, .4 * LAP_LENGTH]) {
            update3DCamera({ x: x + s, y: y - s, trackS: s, angle: s, speed: 120 }, 1, .05, null, station);
            assert.deepEqual(snapshot(), base);
          }
          resetLookDirection(true);
          const other = station === stations[0] ? stations[1] : stations[0];
          update3DCamera(null, 0, 0, null, other);
          assert.notDeepEqual(snapshot(), base);
          update3DCamera(null, 0, 0, null, station);
          assert.deepEqual(snapshot(), base);
          assert.equal(getFirstPersonBlend(), 0);
          // 水平转台只改变朝向，所有赛道和横竖屏使用同一套收音方向。
          const axis = cam.getWorldDirection(new Vector3());
          for (const delta of [-Math.PI / 2, Math.PI / 2, Math.PI]) {
            station.listener.angle = station.homeAngle + delta;
            update3DCamera(null, 0, 0, null, station);
            const aim = cam.getWorldDirection(new Vector3());
            assert.deepEqual(cam.position.toArray(), base.slice(0, 3));
            assert.equal(cam.fov, base[7]);
            assert.ok(Math.abs(aim.y - axis.y) < 1e-9);
            assert.ok(Math.cos(Math.atan2(aim.z, aim.x) - station.listener.angle) > .999999);
          }
          station.listener.angle = station.homeAngle;
          update3DCamera(null, 0, 0, null, station);
          assert.deepEqual(snapshot(), base);
        }
      }
    }
  } finally {
    resetLookDirection(true);
    switchTrack(saved);
  }
});

test("观看回放期间保留原车位，其他玩家照常开赛，不将回放中的成员自动拉入", () => {
  const host = { id: "host" }, room = new Room(host);
  room.addMember(host);
  room.setMember("host", { carId: "apex-hunter" });
  room.addMember({ id: "watching" });
  room.setMember("watching", { carId: "vector-pursuit", replaying: true });
  assert.equal(room.racerCount(), 2);
  assert.equal(room.canAutoStart(), false);
  assert.deepEqual(room.starters().map(m => m.session.id), ["host"]);
  room.addMember({ id: "ready" });
  room.setMember("ready", { carId: "vector-pursuit", ready: true });
  assert.equal(room.canAutoStart(), true);
  room.setMember("watching", { replaying: false });
  assert.equal(room.canAutoStart(), false);
  assert.equal(room.starters().length, 3);
});
