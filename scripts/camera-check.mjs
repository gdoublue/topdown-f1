// node --test scripts/camera-check.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { resetCamera, updateCamera, setZoomScale } from "../src/game/camera.js";
import { updateRoadProfile } from "../src/car/physics.js";
import * as track from "../src/track/geometry.js";
import { prepareGroundSampler, sampleGroundMeshY } from "../src/render3d/track/props.js";
import {
  CAMERA_MODES, init3DCamera, update3DCamera, setCameraModeById, cycleCameraMode,
  getCamera3DId, getFirstPersonBlend, getAudioView3D, setLookRight, setLookLeft, resetLookDirection,
} from "../src/render3d/camera3d.js";
import { aimMirror, mirrorMounts, createRearMirrors } from "../src/render3d/mirrors.js";
import { F1_EYE, HALO_FRONT, HALO_REAR, haloSections } from "../src/render3d/car/formulaCockpit.js";
import { roadCockpitFor } from "../src/render3d/car/roadCockpit.js";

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

test("跟车声场在进出座舱时连续过渡，Q/E 侧看时跟随镜头向左或向右旋转", () => {
  const { frame } = drive("chase");
  assert.equal(getAudioView3D().cabin, 0);
  setCameraModeById("first");
  for (let i = 0; i < 15; i++) frame();
  assert.ok(getAudioView3D().cabin > .1 && getAudioView3D().cabin < .95);
  setLookLeft(true);
  for (let i = 0; i < 75; i++) frame();
  assert.ok(getAudioView3D().cabin > .99 && getAudioView3D().angle < -.4);
  setLookLeft(false);
  setLookRight(true);
  for (let i = 0; i < 60; i++) frame();
  assert.ok(getAudioView3D().angle > .4);
  resetLookDirection(true);
  setCameraModeById("chase");
  for (let i = 0; i < 80; i++) frame();
  assert.ok(getAudioView3D().cabin < .01 && Math.abs(getAudioView3D().angle) < .01);
});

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

test("斯帕整圈的近景与车手视角跟随修整后的路面，不被原始山坡抬高", t => {
  const previous = track.currentTrackId;
  t.after(() => {
    track.switchTrack(previous);
    prepareGroundSampler();
    setZoomScale(1);
  });
  track.switchTrack("spa");
  prepareGroundSampler();
  const { height, dist } = CAMERA_MODES.find(mode => mode.id === "close");
  const eye = new THREE.Vector3(), body = new THREE.Group();
  for (const [mode, zoom, back] of [["close", 1, dist], ["close", 0.4, dist * 1.25], ["first", 1, 0]]) {
    const { camera, car } = drive(mode);
    setZoomScale(zoom);
    for (let i = 0; i < track.N; i++) {
      const tangent = track.tan[i];
      Object.assign(car, track.pts[i], {
        angle: Math.atan2(tangent.y, tangent.x), trackS: track.cumDist[i],
      });
      updateRoadProfile(car);
      body.position.set(car.x, car.roadY, car.y);
      body.rotation.set(-Math.atan(car.roadRoll), -car.angle, Math.atan(car.roadPitch), "YXZ");
      update3DCamera(car, dt, dt, body);
      const pos = camera.position;
      const label = mode + " @" + car.trackS.toFixed(1) + "m";
      if (mode === "first") {
        eye.set(...F1_EYE).applyMatrix4(body.matrixWorld);
        assert.ok(pos.distanceTo(eye) < 1e-5, label);
      } else {
        assert.ok(Math.abs(pos.y - (car.roadY + height - back * car.roadPitch)) < 1e-5, label);
        assert.ok(pos.y >= sampleGroundMeshY(pos.x, pos.z) + 1.2 - 1e-5, label);
      }
    }
  }
});

for (const livery of ["f1", "su7ultra", "yangwang"]) test(livery + " 横坡上 Q/E 斜看同侧镜片，眼点不移，松开回正", () => {
  const { car, camera } = drive("first");
  car.livery = livery;
  const cabin = roadCockpitFor(livery);
  const anchor = new THREE.Vector3(...(cabin?.eye ?? F1_EYE));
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
    assert.ok(eye.distanceTo(anchor) < 1e-5);
    camera.getWorldDirection(forward).transformDirection(inverse);
    if (i === 59 || i === 119) {
      const k = i === 59 ? 0 : 1;
      const target = cabin ? new THREE.Vector3(...cabin.mirrors[k].center)
        : new THREE.Vector3().setFromMatrixPosition(mirrorMounts[k].pose);
      const sight = target.clone().sub(eye).normalize();
      assert.ok(forward.x > 0.4 && forward.y < -0.055);
      assert.ok(forward.angleTo(sight) < 0.105);
      camera.updateMatrixWorld();
      const screen = target.applyMatrix4(body.matrixWorld).project(camera);
      assert.ok(Math.abs(screen.x) < 0.15 && Math.abs(screen.y) < 0.05 && screen.z < 1);
    }
  }
  assert.ok(forward.x > 0.99 && Math.abs(forward.z) < 1e-5);
});

test("Halo 后安装面高出前销轴 35 mm，驾驶位保留完整 Y 形支柱和前方视野", () => {
  const { camera, car } = drive("first");
  const { arch, stay } = haloSections();
  assert.ok(Math.abs(HALO_REAR[1] - HALO_FRONT[1] - 0.035) < 1e-6);
  const bounds = new THREE.Box3().setFromPoints(arch.flat().map(p => new THREE.Vector3(...p)));
  assert.ok(bounds.max.y < 0.95 && bounds.max.y > 0.89);
  assert.ok(bounds.max.z - bounds.min.z < 0.59);
  const project = ([x, y, z]) => new THREE.Vector3(car.x + x, car.roadY + y, car.y + z).project(camera);
  // 16:9 默认视野下，上环前缘在画面上方 1/6 内，地平线附近支柱宽度小于画面 2.2%。
  const crown = arch[arch.length >> 1].map(project);
  const low = Math.min(...crown.map(p => p.y));
  assert.ok(low > 2 / 3 && low < 1);
  const center = stay.filter(r => Math.abs(r[0][1] - F1_EYE[1]) < 0.04).flat().map(project);
  const halfWidth = Math.max(...center.map(p => Math.abs(p.x)));
  assert.ok(halfWidth > 0.01 && halfWidth < 0.022);
});

test("后视镜按眼点反射到同侧后方，车头偏航和横坡不改变相对视野", () => {
  const body = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.15, 2.6, 0.04, "YXZ"));
  body.setPosition(305, 40, 619);
  const camera = new THREE.PerspectiveCamera();
  const eye = new THREE.Vector3(...F1_EYE).applyMatrix4(body);
  for (const { side, pose } of mirrorMounts) {
    aimMirror(camera, body.clone().multiply(pose), eye);
    const axis = camera.getWorldDirection(new THREE.Vector3()).transformDirection(body.clone().invert());
    assert.ok(axis.x < -0.93 && axis.z * side > 0.18 && Math.abs(axis.y) < 0.08);
  }
});

test("双镜首次分帧刷新，保留焦点车点光源，切车或渲染异常时还原可见性和阴影", () => {
  const { camera } = drive("first");
  const scene = new THREE.Scene();
  const cars = [new THREE.Group(), new THREE.Group()];
  for (const car of cars) {
    car.userData.chassis = new THREE.Group();
    car.add(car.userData.chassis);
    const body = new THREE.Mesh();
    const lamp = new THREE.PointLight();
    const hidden = new THREE.Mesh();
    hidden.visible = false;
    car.userData.chassis.add(body, lamp, hidden);
    car.position.copy(camera.position).sub(new THREE.Vector3(...F1_EYE));
    scene.add(car);
  }
  const mirrors = createRearMirrors();
  const viewport = new THREE.Vector4(0, 0, 1280, 720);
  const scissor = new THREE.Vector4(10, 5, 640, 360);
  let crop = false;
  const maps = new Set();
  let focus = cars[0], passes = 0;
  const renderer = {
    shadowMap: { enabled: true, autoUpdate: true, needsUpdate: false },
    getViewport: v => v.copy(viewport),
    setViewport: (...args) => args[0].isVector4 ? viewport.copy(args[0]) : viewport.set(...args),
    getScissor: v => v.copy(scissor),
    setScissor: (...args) => args[0].isVector4 ? scissor.copy(args[0]) : scissor.set(...args),
    getScissorTest: () => crop,
    setScissorTest: v => { crop = v; },
    render() {
      passes++;
      for (const car of cars) {
        const [body, lamp, hidden] = car.userData.chassis.children;
        assert.equal(body.visible, car !== focus);
        assert.ok(car.visible && car.userData.chassis.visible && lamp.visible);
        assert.equal(hidden.visible, false);
      }
      assert.ok(crop && !this.shadowMap.autoUpdate);
    },
    copyFramebufferToTexture: map => maps.add(map),
  };
  mirrors.render(renderer, scene, camera, cars[0]);
  assert.equal(passes, 1);
  assert.equal(maps.size, 1);
  mirrors.render(renderer, scene, camera, cars[0]);
  assert.equal(passes, 2);
  assert.equal(maps.size, 2);
  focus = cars[1];
  mirrors.render(renderer, scene, camera, cars[1]);
  assert.equal(passes, 3);
  assert.equal(cars[0].userData.chassis.children.length, 3);
  const pair = cars[1].userData.chassis.children.at(-1);
  for (const face of pair.children) {
    const size = new THREE.Box3().setFromObject(face, true).getSize(new THREE.Vector3());
    assert.ok(size.z >= 0.2 - 1e-6 && size.z <= 0.202);
    assert.ok(size.y >= 0.05 - 1e-6 && size.y <= 0.052);
  }
  assert.equal(pair.children.filter(face => face.visible).length, 1);
  mirrors.render(renderer, scene, camera, cars[1]);
  assert.equal(pair.children.filter(face => face.visible).length, 2);
  assert.equal(maps.size, 2);
  mirrors.hide();
  assert.equal(pair.parent, null);
  renderer.render = () => { throw new Error("test"); };
  assert.throws(() => mirrors.render(renderer, scene, camera, cars[0]), /test/);
  for (const car of cars) {
    const [body, lamp, hidden] = car.userData.chassis.children;
    assert.ok(car.visible && body.visible && lamp.visible && !hidden.visible);
  }
  assert.ok(!crop && renderer.shadowMap.autoUpdate);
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
