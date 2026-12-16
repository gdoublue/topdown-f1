// node --test scripts/camera-check.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { resetCamera, updateCamera, setZoomScale } from "../src/game/camera.js";
import {
  CAMERA_MODES, init3DCamera, update3DCamera, setCameraModeById, cycleCameraMode,
  getCamera3DId, setLookRight, setLookLeft, resetLookDirection,
} from "../src/render3d/camera3d.js";

const dt = 1 / 60;

function drive(mode = "chase") {
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.3, 8000);
  const car = { x: 3000, y: 780, roadY: 60, speed: 300 / 3.6, angle: 0 };
  setZoomScale(1);
  resetCamera(car);
  init3DCamera(camera);
  setCameraModeById(mode);

  function frame(viewDt = dt, simDt = viewDt) {
    car.x += Math.cos(car.angle) * car.speed * simDt;
    car.y += Math.sin(car.angle) * car.speed * simDt;
    updateCamera(car, simDt);
    update3DCamera(car, simDt, viewDt);
    camera.updateMatrixWorld();
    const pivot = new THREE.Vector3(car.x, car.roadY + 0.6, car.y);
    const offset = camera.position.clone().sub(pivot);
    return { offset, screen: pivot.project(camera), fov: camera.fov };
  }
  for (let i = 0; i < 120; i++) frame();
  return { camera, car, frame };
}

test("300 km/h 追尾切近景无首帧前窜，切远景后不重新积累世界坐标滞后", () => {
  const { frame, car } = drive();
  const start = frame();
  cycleCameraMode();
  assert.equal(getCamera3DId(), "close");
  let prev = frame();
  assert.ok(prev.offset.distanceTo(start.offset) < 0.05);
  for (let i = 0; i < 100; i++) prev = frame();
  cycleCameraMode();
  for (let i = 0; i < 100; i++) {
    const cur = frame();
    const forward = car.speed * dt + cur.offset.x - prev.offset.x;
    assert.ok(forward > 0);
    if (i >= 42) assert.ok(Math.abs(forward - car.speed * dt) < 0.1);
    prev = cur;
  }
  assert.ok(Math.abs(prev.fov - 54) < 0.002);
});

test("四机位双向切换全程保持赛车在画面内，弯道跨过 ±π 也不翻转", () => {
  for (const a of CAMERA_MODES) {
    for (const b of CAMERA_MODES) {
      if (a === b) continue;
      const { camera, car, frame } = drive(a.id);
      car.angle = Math.PI - 0.12;
      car.gLat = 3.6;
      car.yawRate = 0.42;
      car.slipAngle = 0.03;
      for (let i = 0; i < 90; i++) frame();
      setCameraModeById(b.id);
      let prev = frame();
      for (let i = 0; i < 85; i++) {
        car.angle += car.yawRate * dt;
        if (car.angle > Math.PI) car.angle -= 2 * Math.PI;
        const before = camera.quaternion.clone();
        const cur = frame();
        const label = a.id + " → " + b.id;
        assert.ok(Math.abs(cur.screen.x) < 0.4 && Math.abs(cur.screen.y) < 0.45, label);
        assert.ok(cur.screen.z > 0 && cur.screen.z < 1, label);
        assert.ok(cur.screen.distanceTo(prev.screen) < 0.04, label);
        assert.ok(before.angleTo(camera.quaternion) < 0.11, label);
        prev = cur;
      }
    }
  }
});

test("过渡中改目标沿用当前速度，连续切换后落在最后选定的机位", () => {
  const { frame } = drive("far");
  cycleCameraMode();
  for (let i = 0; i < 9; i++) frame();
  const a = frame().offset, b = frame().offset;
  cycleCameraMode();
  const c = frame().offset;
  const delta = c.sub(b).sub(b.clone().sub(a));
  assert.ok(delta.length() < 0.7);
  cycleCameraMode();
  assert.equal(getCamera3DId(), "close");
  for (let i = 0; i < 100; i++) frame();
  assert.ok(Math.abs(frame().offset.x + 7.6) < 0.001);
});

test("切换进度只看屏幕时间，30/60/120 帧和 8 倍速的相对机位一致", () => {
  function sample(fps, rate) {
    const { frame } = drive("close");
    setCameraModeById("top");
    let pose;
    for (let i = 0; i < fps / 5; i++) pose = frame(1 / fps, rate / fps);
    return pose;
  }
  const normal = sample(60, 1);
  for (const pose of [sample(30, 1), sample(120, 1), sample(60, 8)]) {
    assert.ok(normal.offset.distanceTo(pose.offset) < 1e-6);
    assert.ok(Math.abs(normal.fov - pose.fov) < 0.002);
  }
});

test("高速侧看、反向和松开回正时仍跟车，近景缩放无突跳，跨场复位不飞越赛道", () => {
  const { car, frame } = drive("close");
  const start = frame();
  setZoomScale(3);
  assert.ok(frame().offset.distanceTo(start.offset) < 0.03);
  setLookLeft(true);
  for (let i = 0; i < 90; i++) {
    if (i === 23) { setLookLeft(false); setLookRight(true); }
    if (i === 50) resetLookDirection();
    const { screen } = frame();
    assert.ok(Math.abs(screen.x) < 0.05 && Math.abs(screen.y) < 0.45);
  }
  assert.ok(Math.abs(frame().offset.z) < 0.01);
  setCameraModeById("top");
  frame();
  car.x += 1000;
  assert.ok(Math.abs(frame().offset.x) < 0.01);
});
