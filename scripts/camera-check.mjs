// node --test scripts/camera-check.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { resetCamera, updateCamera, setZoomScale } from "../src/game/camera.js";
import {
  CAMERA_MODES, init3DCamera, update3DCamera, setCameraModeById, cycleCameraMode,
  getCamera3DId, getFirstPersonBlend, setLookRight, setLookLeft, resetLookDirection,
} from "../src/render3d/camera3d.js";
import { aimMirror, mirrorMounts, createRearMirrors } from "../src/render3d/mirrors.js";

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
  setCameraModeById("far");
  for (let i = 0; i < 100; i++) {
    const cur = frame();
    const forward = car.speed * dt + cur.offset.x - prev.offset.x;
    assert.ok(forward > 0);
    if (i >= 42) assert.ok(Math.abs(forward - car.speed * dt) < 0.1);
    prev = cur;
  }
  assert.ok(Math.abs(prev.fov - 54) < 0.002);
});

const exterior = CAMERA_MODES.filter(m => m.id !== "first");

test("四个车外机位双向切换全程保持赛车在画面内，弯道跨过 ±π 也不翻转", () => {
  for (const a of exterior) {
    for (const b of exterior) {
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

test("五机位顺序与 VIEW 一致，第一人称与四个车外机位往返，近裁剪面复原", () => {
  drive();
  for (const id of ["close", "first", "far", "top", "chase"]) {
    cycleCameraMode();
    assert.equal(getCamera3DId(), id);
  }
  for (const { id } of exterior) {
    const { car, camera, frame } = drive(id);
    setCameraModeById("first");
    let prev = 0;
    for (let i = 0; i < 90; i++) {
      const old = camera.quaternion.clone();
      frame();
      assert.ok(old.angleTo(camera.quaternion) < 0.19, id);
      const w = getFirstPersonBlend();
      assert.ok(w >= prev && w - prev < 0.16);
      prev = w;
    }
    assert.ok(Math.abs(camera.near - 0.08) < 0.0001);
    const lead = new THREE.Vector3(car.x + 13, car.roadY + 0.55, car.y).project(camera);
    assert.ok(Math.abs(lead.x) < 0.001 && Math.abs(lead.y) < 0.2 && lead.z < 1);
    const before = frame();
    setZoomScale(2);
    for (let i = 0; i < 90; i++) frame();
    assert.ok(camera.fov < before.fov && frame().offset.distanceTo(before.offset) < 0.001);
    setCameraModeById(id);
    for (let i = 0; i < 90; i++) frame();
    assert.ok(Math.abs(camera.near - 0.3) < 0.0001);
    assert.ok(getFirstPersonBlend() < 0.001);
  }
});

test("横坡上眼点锁在悬挂车身，左右侧看只转头，松开回正不滞后", () => {
  const { car, camera } = drive("first");
  const root = new THREE.Group(), body = new THREE.Group();
  root.add(body);
  body.position.y = -0.006;
  body.rotation.set(0.023, 0, -0.012);
  const forward = new THREE.Vector3(), eye = new THREE.Vector3();
  for (let i = 0; i < 200; i++) {
    car.angle = 3.05 + i * 0.012;
    car.x += car.speed * dt * Math.cos(car.angle);
    car.y += car.speed * dt * Math.sin(car.angle);
    root.position.set(car.x, car.roadY, car.y);
    root.rotation.set(0.12, -car.angle, -0.04, "YXZ");
    setLookLeft(i < 60);
    setLookRight(i >= 60 && i < 120);
    update3DCamera(car, dt, dt, body);
    const inverse = body.matrixWorld.clone().invert();
    eye.copy(camera.position).applyMatrix4(inverse);
    assert.ok(eye.distanceTo(new THREE.Vector3(0.36, 0.812, 0)) < 1e-5);
    camera.getWorldDirection(forward).transformDirection(inverse);
    if (i === 59) assert.ok(forward.z < -0.96);
    if (i === 119) assert.ok(forward.z > 0.96);
  }
  assert.ok(forward.x > 0.99 && Math.abs(forward.z) < 1e-5);
});

test("后视镜按眼点反射到同侧后方，车头偏航和横坡不改变相对视野", () => {
  const body = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.15, 2.6, 0.04, "YXZ"));
  body.setPosition(305, 40, 619);
  const camera = new THREE.PerspectiveCamera();
  const eye = new THREE.Vector3(0.36, 0.812, 0).applyMatrix4(body);
  for (const { side, pose } of mirrorMounts) {
    aimMirror(camera, body.clone().multiply(pose), eye);
    const axis = camera.getWorldDirection(new THREE.Vector3()).transformDirection(body.clone().invert());
    assert.ok(axis.x < -0.93 && axis.z * side > 0.18 && Math.abs(axis.y) < 0.08);
  }
});

test("双镜只给当前焦点车生成画面，切车后解绑，渲染失败也会恢复主画面和阴影状态", () => {
  const { camera } = drive("first");
  const scene = new THREE.Scene();
  const cars = [new THREE.Group(), new THREE.Group()];
  for (const car of cars) {
    car.userData.chassis = new THREE.Group();
    car.add(car.userData.chassis);
    car.position.copy(camera.position).sub(new THREE.Vector3(0.36, 0.812, 0));
    scene.add(car);
  }
  const mirrors = createRearMirrors();
  const viewport = new THREE.Vector4(0, 0, 1280, 720);
  const scissor = new THREE.Vector4(10, 5, 640, 360);
  let crop = false;
  const maps = new Set();
  const renderer = {
    shadowMap: { enabled: true, autoUpdate: true, needsUpdate: false },
    getViewport: v => v.copy(viewport),
    setViewport: (...args) => args[0].isVector4 ? viewport.copy(args[0]) : viewport.set(...args),
    getScissor: v => v.copy(scissor),
    setScissor: (...args) => args[0].isVector4 ? scissor.copy(args[0]) : scissor.set(...args),
    getScissorTest: () => crop,
    setScissorTest: v => { crop = v; },
    render() {
      assert.equal(cars.filter(car => car.visible).length, 1);
      assert.ok(crop && !this.shadowMap.autoUpdate);
    },
    copyFramebufferToTexture: map => maps.add(map),
  };
  mirrors.render(renderer, scene, camera, cars[0]);
  assert.equal(maps.size, 2);
  mirrors.render(renderer, scene, camera, cars[1]);
  assert.equal(cars[0].userData.chassis.children.length, 0);
  assert.equal(maps.size, 2);
  mirrors.hide();
  assert.equal(cars[1].userData.chassis.children.length, 0);
  renderer.render = () => { throw new Error("test"); };
  assert.throws(() => mirrors.render(renderer, scene, camera, cars[0]), /test/);
  assert.ok(cars.every(car => car.visible) && !crop && renderer.shadowMap.autoUpdate);
  assert.deepEqual(viewport.toArray(), [0, 0, 1280, 720]);
  assert.deepEqual(scissor.toArray(), [10, 5, 640, 360]);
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
